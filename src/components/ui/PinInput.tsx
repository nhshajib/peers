import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
} from "react";
import { cn } from "@/lib/utils";
import { describedBy, useField } from "./Field";
import { Icon } from "./Icon";
import { animate } from "@/lib/motion";

const LENGTH = 4;
const digitsOnly = (s: string) => s.replace(/\D/g, "").slice(0, LENGTH);

type PinInputProps = {
  /**
   * `current` signs in with an existing PIN (`autocomplete="current-password"`).
   * `new` is the claim step where the student picks a PIN (`autocomplete="one-time-code"`,
   * so password managers do not offer a long generated password).
   */
  mode: "current" | "new";
  name?: string;
  id?: string;
  /** Called on every change with digits only. Clear your error here: the error stays until the next keystroke. */
  onChange?: (value: string) => void;
  /** Called once all four digits are in. */
  onComplete?: (value: string) => void;
  /** Overrides the Field's invalid state. When it turns on, the typed digits are cleared. */
  invalid?: boolean;
  disabled?: boolean;
  /** Signed in: the cells turn green with a tick before the page moves on. */
  success?: boolean;
  autoFocus?: boolean;
  className?: string;
};

/**
 * One real input laid over four visual cells (DESIGN-SYSTEM.md "PIN"). The cells are
 * `aria-hidden`; screen readers, autofill and paste all talk to the single input.
 */
export const PinInput = forwardRef<HTMLInputElement, PinInputProps>(function PinInput(
  { mode, name = "pin", id, onChange, onComplete, invalid, disabled, success = false, autoFocus, className },
  ref,
) {
  const field = useField();
  const inputRef = useRef<HTMLInputElement>(null);
  const cellsRef = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => inputRef.current as HTMLInputElement);

  const isInvalid = invalid ?? field?.invalid ?? false;
  const [value, setValue] = useState("");
  const [reveal, setReveal] = useState(false);
  const [focused, setFocused] = useState(false);

  // A new error clears what was typed (adjusting state during render, not in an effect).
  const [prevInvalid, setPrevInvalid] = useState(isInvalid);
  if (prevInvalid !== isInvalid) {
    setPrevInvalid(isInvalid);
    if (isInvalid) setValue("");
  }

  // Wrong PIN: a short shake of the cells (skipped with reduced motion; the error text stays).
  useEffect(() => {
    if (isInvalid) animate(cellsRef.current, [{ transform: "translateX(0)" }, { transform: "translateX(-6px)" }, { transform: "translateX(6px)" }, { transform: "translateX(-4px)" }, { transform: "translateX(3px)" }, { transform: "translateX(0)" }], 360);
  }, [isInvalid]);

  const inputId = id ?? field?.id;

  const commit = (next: string) => {
    if (next === value) return;
    setValue(next);
    onChange?.(next);
    if (next.length === LENGTH) onComplete?.(next);
  };

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => commit(digitsOnly(e.target.value));

  // Paste "12 34" or "PIN: 1234" still works: keep the digits, replace the selection.
  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "");
    if (!pasted) return;
    e.preventDefault();
    const el = e.currentTarget;
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    commit(digitsOnly(value.slice(0, start) + pasted + value.slice(end)));
  };

  const toEnd = () => {
    const el = inputRef.current;
    if (el) requestAnimationFrame(() => el.setSelectionRange(el.value.length, el.value.length));
  };

  const active = Math.min(value.length, LENGTH - 1);

  return (
    // Phone: Show sits at the right edge. Wider screens: right after the cells, the icon
    // 16 px from the last cell (8 px gap plus the button's 8 px padding).
    <div className={cn("mt-3 flex flex-wrap items-center justify-between gap-3 sm:justify-start sm:gap-2", className)}>
      <div className="relative h-[60px] w-[254px]">
        <input
          ref={inputRef}
          id={inputId}
          name={name}
          type={reveal ? "text" : "password"}
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={LENGTH}
          autoComplete={mode === "current" ? "current-password" : "one-time-code"}
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          autoFocus={autoFocus}
          disabled={disabled}
          value={value}
          onChange={handleChange}
          onPaste={handlePaste}
          onFocus={() => {
            setFocused(true);
            toEnd();
          }}
          onClick={toEnd}
          onBlur={() => setFocused(false)}
          aria-invalid={isInvalid || undefined}
          aria-describedby={describedBy(field)}
          className="absolute inset-0 z-[1] h-full w-full border-0 bg-transparent p-0 text-[16px] tracking-[40px] text-transparent caret-transparent outline-none selection:bg-transparent focus-visible:outline-none disabled:cursor-not-allowed"
        />
        <div ref={cellsRef} className="grid h-full grid-cols-[repeat(4,56px)] gap-2.5" aria-hidden="true" data-testid="pin-cells">
          {Array.from({ length: LENGTH }, (_, i) => {
            const ch = value[i];
            const isActive = focused && i === active;
            return (
              <span
                key={i}
                data-filled={ch ? "" : undefined}
                className={cn(
                  "grid h-[60px] place-items-center rounded border border-input bg-card mono text-[28px] font-semibold leading-none",
                  "transition-[border-color] duration-1 ease-out",
                  isInvalid && "border-destructive",
                  isActive && "border-2 border-ring",
                  disabled && !success && "bg-muted",
                  success && "border-success bg-success-soft text-success",
                )}
              >
                {success ? (
                  <Icon name="check" size={22} className="pf-pop" style={{ animationDelay: `${i * 60}ms` }} />
                ) : ch ? (
                  <span key={ch + i} className="pf-pop">{reveal ? ch : "•"}</span>
                ) : isActive ? <span className="pf-caret block h-7 w-0.5 bg-foreground" /> : null}
              </span>
            );
          })}
        </div>
      </div>
      <button
        type="button"
        aria-pressed={reveal}
        aria-controls={inputId}
        disabled={disabled}
        onClick={() => {
          setReveal((r) => !r);
          inputRef.current?.focus();
        }}
        className="-mr-2 inline-flex h-11 items-center sm:mr-0 gap-1.5 rounded px-2 text-small font-medium text-foreground transition-[background-color] duration-1 ease-out hover:bg-accent"
      >
        <Icon name={reveal ? "eye-off" : "eye"} size={16} />
        {reveal ? "Hide" : "Show"}
        <span className="sr-only"> PIN</span>
      </button>
    </div>
  );
});
