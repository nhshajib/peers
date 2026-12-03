import { createContext, useContext, useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Icon } from "./Icon";

type FieldCtx = { id: string; hintId?: string; errorId?: string; invalid: boolean };
const FieldContext = createContext<FieldCtx | null>(null);

/** Read by Input, Textarea and PinInput to wire `id`, `aria-describedby` and `aria-invalid`. */
export function useField() {
  return useContext(FieldContext);
}

type FieldProps = {
  label: ReactNode;
  hint?: ReactNode;
  /** A sentence that says what to do. Shown with an alert icon, `role="alert"`. */
  error?: ReactNode;
  /** Use your own id for the control (otherwise one is generated). */
  id?: string;
  className?: string;
  children: ReactNode;
};

/** Label above, hint below the label, error after the control (DESIGN-SYSTEM.md "Inputs"). */
export function Field({ label, hint, error, id, className, children }: FieldProps) {
  const auto = useId();
  const controlId = id ?? `f${auto}`;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  return (
    <FieldContext.Provider value={{ id: controlId, hintId, errorId, invalid: Boolean(error) }}>
      <div className={cn("min-w-0", className)}>
        <label htmlFor={controlId} className="mb-1.5 block text-small font-semibold">
          {label}
        </label>
        {hint ? (
          <p id={hintId} className="mb-2 text-small text-muted-foreground">
            {hint}
          </p>
        ) : null}
        {children}
        {error ? <FieldError id={errorId}>{error}</FieldError> : null}
      </div>
    </FieldContext.Provider>
  );
}

/** Blocking error line: icon plus sentence, announced immediately. */
export function FieldError({ id, children, className }: { id?: string; children: ReactNode; className?: string }) {
  return (
    <p id={id} role="alert" className={cn("mt-2 flex items-start gap-2 text-small text-destructive", className)}>
      <Icon name="alert" size={20} />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

/** Joins the field's hint and error ids with any the caller passes. */
export function describedBy(field: FieldCtx | null, own?: string) {
  const ids = [own, field?.hintId, field?.errorId].filter(Boolean).join(" ");
  return ids || undefined;
}
