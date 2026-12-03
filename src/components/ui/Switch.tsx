import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type SwitchProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onChange" | "aria-label"> & {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  /** Name it for the row: "Active: Ethan Cole". */
  "aria-label": string;
};

/** 36 x 20 track (the one pill shape) inside a 44 x 36 hit area. Thumb moves with transform, 200 ms. */
export const Switch = forwardRef<HTMLButtonElement, SwitchProps>(function Switch(
  { checked, onCheckedChange, className, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn("group inline-grid h-9 w-11 flex-none place-items-center rounded disabled:cursor-not-allowed", className)}
      {...rest}
    >
      <span
        aria-hidden="true"
        className={cn(
          "relative block h-5 w-9 rounded-full border transition-[background-color,border-color] duration-1 ease-out",
          checked ? "border-foreground bg-foreground" : "border-input bg-card",
          disabled && "opacity-50",
        )}
      >
        <span
          className={cn(
            "absolute left-0.5 top-0.5 block h-3.5 w-3.5 rounded-full transition-transform duration-2 ease-out",
            checked ? "translate-x-4 bg-background" : "translate-x-0 bg-ink-2",
          )}
        />
      </span>
    </button>
  );
});
