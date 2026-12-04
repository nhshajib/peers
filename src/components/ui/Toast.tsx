import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Icon } from "./Icon";

/**
 * Toast with undo (DESIGN-SYSTEM.md "Toast with undo"). A tiny external store, so
 * `toast()` can be called from anywhere (event handlers, mutation callbacks).
 * Ink fill, 5 s, pauses while hovered or focused, rises 12 px in 200 ms, fades out in 140 ms.
 */

export type ToastOptions = {
  /** Past tense plus the count: "Released Monday's feedback to 4 presenters." */
  message: ReactNode;
  /** When set, an Undo button calls it and closes the toast. */
  undo?: () => void;
  undoLabel?: string;
  /** Milliseconds; 5000 by default (DESIGN.md "Toast"), 8000 when there is an Undo. */
  duration?: number;
};

type ToastItem = ToastOptions & { id: number; leaving: boolean };

const MAX_VISIBLE = 3;
const EXIT_MS = 140;
let items: ToastItem[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function set(next: ToastItem[]) {
  items = next;
  emit();
}

export function toast(options: ToastOptions): number {
  const id = nextId++;
  set([...items, { ...options, id, leaving: false }].slice(-MAX_VISIBLE));
  return id;
}

/** Starts the 140 ms fade, then removes the toast. */
export function dismissToast(id: number) {
  if (!items.some((t) => t.id === id && !t.leaving)) return;
  set(items.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
  setTimeout(() => set(items.filter((t) => t.id !== id)), EXIT_MS);
}

/** Test helper: drop everything without animation. */
export function clearToasts() {
  set([]);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const snapshot = () => items;

/** The ink toast surface. Exported for the dev gallery; apps use `toast()`. */
export function ToastCard({
  message,
  undoLabel = "Undo",
  onUndo,
  className,
}: {
  message: ReactNode;
  undoLabel?: string;
  onUndo?: () => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-lg bg-foreground py-2.5 pl-3.5 pr-2.5 text-small text-background shadow-overlay",
        className,
      )}
    >
      <Icon name="check" size={18} />
      <span className="min-w-0 flex-1">{message}</span>
      {onUndo ? (
        <button
          type="button"
          onClick={onUndo}
          className="ml-auto h-8 flex-none rounded-sm border border-background/40 bg-transparent px-2.5 text-small font-semibold text-background transition-[background-color] duration-1 ease-out hover:bg-background/10 focus-visible:outline-background"
        >
          {undoLabel}
        </button>
      ) : null}
    </div>
  );
}

function ToastRow({ item }: { item: ToastItem }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;
  // An Undo needs time to reach: 8 s with one, 5 s without.
  const remaining = useRef(item.duration ?? (item.undo ? 8000 : 5000));

  useEffect(() => {
    if (paused || item.leaving) return;
    const started = Date.now();
    const t = setTimeout(() => dismissToast(item.id), remaining.current);
    return () => {
      clearTimeout(t);
      remaining.current = Math.max(0, remaining.current - (Date.now() - started));
    };
  }, [paused, item.leaving, item.id]);

  return (
    <div
      className={cn("pointer-events-auto", item.leaving ? "pf-toast-out" : "pf-toast-in")}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
    >
      <ToastCard
        message={item.message}
        undoLabel={item.undoLabel}
        onUndo={
          item.undo
            ? () => {
                item.undo?.();
                dismissToast(item.id);
              }
            : undefined
        }
      />
    </div>
  );
}

/**
 * Renders children and the toast viewport. Bottom right on desktop; on phones full
 * width minus gutters, above the tab bar (set `--pf-bottom-bar` on an ancestor).
 */
export function ToastProvider({ children }: { children?: ReactNode }) {
  const list = useSyncExternalStore(subscribe, snapshot, snapshot);
  return (
    <>
      {children}
      <section
        aria-label="Notifications"
        className="pointer-events-none fixed inset-x-4 z-50 sm:left-auto sm:right-10 sm:w-[420px]"
        style={{ bottom: "calc(var(--pf-bottom-bar, 0px) + env(safe-area-inset-bottom) + 16px)" }}
      >
        <div role="status" aria-live="polite" className="flex flex-col gap-2">
          {list.map((t) => (
            <ToastRow key={t.id} item={t} />
          ))}
        </div>
      </section>
    </>
  );
}
