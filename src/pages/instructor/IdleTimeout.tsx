import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/Dialog";

/** 25 minutes without input, then a 60 second warning (the old site's InstructorSessionTimeout). */
export const IDLE_MS = 25 * 60 * 1000;
export const WARNING_S = 60;

const EVENTS = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"] as const;
const STORE = "pf.instructor.lastActive";

function readLast(): number {
  try {
    const v = Number(localStorage.getItem(STORE));
    return Number.isFinite(v) && v > 0 ? v : Date.now();
  } catch {
    return Date.now();
  }
}

/**
 * Signs an instructor out after a long idle period, so a laptop left open in a classroom does
 * not keep the roster and grades on screen. Activity in any tab counts (shared through
 * localStorage), and the warning dialog lets the instructor stay with one click.
 */
export function IdleTimeout({ onTimeout, idleMs = IDLE_MS, warningS = WARNING_S }: { onTimeout: () => void; idleMs?: number; warningS?: number }) {
  const [left, setLeft] = useState<number | null>(null);
  const lastWrite = useRef(0);
  const fired = useRef(false);

  useEffect(() => {
    const touch = () => {
      const now = Date.now();
      if (now - lastWrite.current < 5000) return;
      lastWrite.current = now;
      try {
        localStorage.setItem(STORE, String(now));
      } catch {
        /* private mode: this tab still tracks itself through lastWrite */
      }
    };
    touch();
    EVENTS.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const tick = window.setInterval(() => {
      const last = Math.max(readLast(), lastWrite.current);
      const idle = Date.now() - last;
      if (idle >= idleMs + warningS * 1000) {
        if (!fired.current) {
          fired.current = true;
          onTimeout();
        }
      } else if (idle >= idleMs) {
        setLeft(Math.ceil((idleMs + warningS * 1000 - idle) / 1000));
      } else {
        setLeft(null);
      }
    }, 1000);
    return () => {
      EVENTS.forEach((e) => window.removeEventListener(e, touch));
      window.clearInterval(tick);
    };
  }, [idleMs, warningS, onTimeout]);

  const stay = () => {
    const now = Date.now();
    lastWrite.current = now;
    try {
      localStorage.setItem(STORE, String(now));
    } catch {
      /* ignore */
    }
    setLeft(null);
  };

  return (
    <Dialog open={left !== null} onOpenChange={(o) => !o && stay()}>
      {left !== null ? (
        <DialogContent role="alertdialog">
          <DialogTitle>Still there?</DialogTitle>
          <DialogDescription>
            You have been away for a while. To keep student records private, you will be signed out in{" "}
            <span className="tnum font-semibold">{left}</span> {left === 1 ? "second" : "seconds"}.
          </DialogDescription>
          <DialogFooter>
            <Button variant="secondary" onClick={onTimeout}>
              Sign out now
            </Button>
            <Button variant="primary" onClick={stay}>
              Stay signed in
            </Button>
          </DialogFooter>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
