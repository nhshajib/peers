import type { LiveStatus, SlotEvent } from "./realtime";

/**
 * Dev and local-backend stand-in for Supabase Realtime (the local backend has no
 * realtime server). Loaded only when `import.meta.env.DEV` or the `localdev` mode is on,
 * so it never ships in production. Tests and the Playwright walk drive it through
 * `window.__pfRealtime`:
 *   __pfRealtime.channels()              -> subscribed channel names
 *   __pfRealtime.emit(payload, channel?) -> deliver a `slot` event (to every channel if none given)
 *   __pfRealtime.setStatus("paused")     -> simulate a dropped connection
 */

type Sub = { name: string; onEvent: (e: SlotEvent) => void; onStatus: (s: LiveStatus) => void };
const subs = new Set<Sub>();

export type DevRealtime = {
  channels: () => string[];
  emit: (payload: SlotEvent, channel?: string) => number;
  setStatus: (s: LiveStatus) => void;
};

function install() {
  const w = window as Window & { __pfRealtime?: DevRealtime };
  if (w.__pfRealtime) return;
  w.__pfRealtime = {
    channels: () => [...subs].map((s) => s.name),
    emit: (payload, channel) => {
      let n = 0;
      for (const s of subs) {
        if (!channel || s.name === channel) {
          s.onEvent(payload);
          n += 1;
        }
      }
      return n;
    },
    setStatus: (st) => subs.forEach((s) => s.onStatus(st)),
  };
}

export function connectDev(name: string, onEvent: (e: SlotEvent) => void, onStatus: (s: LiveStatus) => void) {
  install();
  const sub: Sub = { name, onEvent, onStatus };
  subs.add(sub);
  const t = setTimeout(() => onStatus("live"), 0);
  return () => {
    clearTimeout(t);
    subs.delete(sub);
  };
}
