import { forwardRef, type SelectHTMLAttributes } from "react";
import { cn } from "@/lib/utils";
import { describedBy, useField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { inputClass } from "@/components/ui/Input";
import { formatDate, formatTime } from "@/lib/format";
import { toast } from "@/components/ui/Toast";

/** Native select in the Input style (44 px, card fill, chevron). Picks up id, hint and error from Field. */
export const NativeSelect = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }>(
  function NativeSelect({ className, invalid, id, children, "aria-describedby": own, ...rest }, ref) {
    const field = useField();
    const isInvalid = invalid ?? field?.invalid ?? false;
    return (
      <div className={cn("relative min-w-0", className)}>
        <select
          ref={ref}
          id={id ?? field?.id}
          aria-invalid={isInvalid || undefined}
          aria-describedby={describedBy(field, own)}
          className={cn(inputClass, "h-11 cursor-pointer appearance-none truncate pr-10")}
          {...rest}
        >
          {children}
        </select>
        <Icon name="chevron-down" size={18} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-2" />
      </div>
    );
  },
);

/** Copy a code and confirm in a toast; falls back to a message when the clipboard is blocked. */
export async function copyCode(code: string) {
  try {
    await navigator.clipboard.writeText(code);
    toast({ message: `Copied ${code}.` });
  } catch {
    toast({ message: `Copy is blocked in this browser. The code is ${code}.` });
  }
}

export type CodeState = "active" | "off" | "expired";

export function codeState(c: { active: boolean; expires_at: string }, now: number): CodeState {
  if (c.active) return "active";
  return Date.parse(c.expires_at) <= now ? "expired" : "off";
}

/** "Works until midnight tonight", "Works until midnight on Tue, Dec 8". */
export function codeUntil(c: { valid_on: string; expires_at: string }, today: string | null): string {
  const t = formatTime(c.expires_at).replace(/\s/g, " ");
  const at = t === "12:00 AM" ? "midnight" : t;
  return c.valid_on === today ? `Works until ${at} tonight` : `Works on ${formatDate(c.valid_on)} until ${at}`;
}

/** Spoken code: "H L Q G L 6", so a screen reader spells it. */
export const spell = (code: string) => code.split("").join(" ");
