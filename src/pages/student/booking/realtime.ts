import { useEffect, useRef, useState } from "react";
import type { Slot, SlotsResult } from "@/lib/api/student";

/**
 * Live seat changes. DB triggers broadcast every slot change on the public channel
 * `section:<section_id>:<speech_type_id>`, event `slot`, payload `{slot_id, status, date}`
 * (no PII). Students have no JWT, so this is broadcast, not postgres_changes.
 *
 * The Supabase client is imported lazily here, so it lands in its own chunk, loaded only
 * by the booking page. Dev and local builds (no realtime server) use an in-page emitter
 * instead (`devRealtime.ts`, `window.__pfRealtime`), which tests and the browser walk drive.
 */

export type LiveStatus = "connecting" | "live" | "paused";
export type SlotEvent = { slot_id: string; status: Slot["status"]; date: string };
type Off = () => void;

const STATUSES = new Set(["available", "locked", "booked"]);

export function isSlotEvent(p: unknown): p is SlotEvent {
  const o = p as Record<string, unknown> | null;
  return !!o && typeof o.slot_id === "string" && typeof o.status === "string" && STATUSES.has(o.status) && typeof o.date === "string";
}

export const slotChannel = (sectionId: string, speechTypeId: string) => `section:${sectionId}:${speechTypeId}`;

// One socket for the page, shared by every channel (the booking page opens one at a time).
let clientPromise: Promise<{ channel: (n: string, o?: object) => RealtimeChannelLike; removeChannel: (c: RealtimeChannelLike) => unknown }> | null = null;

type RealtimeChannelLike = {
  on: (type: "broadcast", filter: { event: string }, cb: (m: { payload: unknown }) => void) => RealtimeChannelLike;
  subscribe: (cb: (status: string) => void) => unknown;
};

/** Production transport: Supabase Realtime broadcast. Exported for unit tests. */
export async function connectSupabase(
  name: string,
  onEvent: (e: SlotEvent) => void,
  onStatus: (s: LiveStatus) => void,
  env: { url?: string; key?: string } = { url: import.meta.env.VITE_SUPABASE_URL, key: import.meta.env.VITE_SUPABASE_ANON_KEY },
): Promise<Off> {
  if (!env.url || !env.key) {
    onStatus("paused");
    return () => undefined;
  }
  const { url, key } = env as { url: string; key: string };
  clientPromise ??= import("@supabase/supabase-js").then(({ RealtimeClient }) => {
    const rt = new RealtimeClient(`${url.replace(/^http/, "ws").replace(/\/+$/, "")}/realtime/v1`, { params: { apikey: key } });
    return {
      channel: (n: string, o?: object) => rt.channel(n, o as never) as unknown as RealtimeChannelLike,
      removeChannel: (c: RealtimeChannelLike) => rt.removeChannel(c as never),
    };
  });
  let client: Awaited<typeof clientPromise>;
  try {
    client = await clientPromise;
  } catch {
    clientPromise = null;
    onStatus("paused");
    return () => undefined;
  }
  const ch = client.channel(name, { config: { broadcast: { self: false } } });
  ch.on("broadcast", { event: "slot" }, (m) => {
    if (isSlotEvent(m?.payload)) onEvent(m.payload);
  });
  ch.subscribe((status) => {
    if (status === "SUBSCRIBED") onStatus("live");
    else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") onStatus("paused");
  });
  return () => {
    void client.removeChannel(ch);
  };
}

async function connect(name: string, onEvent: (e: SlotEvent) => void, onStatus: (s: LiveStatus) => void): Promise<Off> {
  if (import.meta.env.DEV || import.meta.env.MODE === "localdev") {
    const { connectDev } = await import("./devRealtime");
    return connectDev(name, onEvent, onStatus);
  }
  return connectSupabase(name, onEvent, onStatus);
}

/**
 * Subscribes while `channel` is set; unsubscribes on change and on leave. Events go to
 * `onEvent` (latest closure, no resubscribe). `onLive` runs every time the channel becomes
 * live (the first subscribe and every reconnect): broadcasts sent before that moment were
 * missed, so the caller refetches. It gets `first` (the first live of this subscription)
 * and `since` (when this subscription started, ms epoch), so a first load that landed
 * after `since` need not be fetched again. Returns the connection status, so the page can fall
 * back to polling and say "Live updates paused".
 */
export type LiveInfo = { first: boolean; since: number };

export function useSlotRealtime(channel: string | null, onEvent: (e: SlotEvent) => void, onLive?: (info: LiveInfo) => void): LiveStatus {
  const [status, setStatus] = useState<LiveStatus>("connecting");
  const cb = useRef(onEvent);
  cb.current = onEvent;
  const liveCb = useRef(onLive);
  liveCb.current = onLive;
  useEffect(() => {
    if (!channel) return;
    let cancelled = false;
    let off: Off = () => undefined;
    let first = true;
    const since = Date.now();
    setStatus("connecting");
    // A connection that never answers counts as paused after 8 s (polling takes over).
    const timer = setTimeout(() => !cancelled && setStatus((s) => (s === "connecting" ? "paused" : s)), 8000);
    connect(
      channel,
      (e) => !cancelled && cb.current(e),
      (s) => {
        if (cancelled) return;
        setStatus(s);
        if (s === "live") {
          liveCb.current?.({ first, since });
          first = false;
        }
      },
    )
      .then((o) => {
        if (cancelled) o();
        else off = o;
      })
      .catch(() => !cancelled && setStatus("paused"));
    return () => {
      cancelled = true;
      clearTimeout(timer);
      off();
    };
  }, [channel]);
  return status;
}

/**
 * Applies one event to the cached `get_slots` result. Returns null when the slot is not
 * in the cache (a new slot): the caller refetches. "Mine" flags survive only while the
 * status still allows them (an expired hold or a cancelled booking clears them).
 */
export function applySlotEvent(old: SlotsResult | undefined, e: SlotEvent): SlotsResult | null | undefined {
  if (!old) return old;
  const s = old.slots.find((x) => x.id === e.slot_id);
  if (!s) return null;
  if (s.status === e.status) return old;
  return {
    ...old,
    slots: old.slots.map((x) =>
      x.id !== e.slot_id
        ? x
        : {
            ...x,
            status: e.status,
            held_by_me: e.status === "locked" ? x.held_by_me : false,
            lock_expires_at: e.status === "locked" ? x.lock_expires_at : null,
            booked_by_me: e.status === "booked" ? x.booked_by_me : false,
          },
    ),
  };
}
