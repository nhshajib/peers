import { forwardRef, type SelectHTMLAttributes } from "react";
import { cn } from "@/lib/utils";
import { describedBy, useField } from "./Field";
import { Icon } from "./Icon";
import { inputClass } from "./Input";

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean };

/** Native select in the input frame: 44 px, 16 px text, chevron on the right. Inside a Field it picks up id, hint and error. */
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { className, invalid, id, children, "aria-describedby": own, ...rest },
  ref,
) {
  const field = useField();
  const isInvalid = invalid ?? field?.invalid ?? false;
  return (
    <div className={cn("relative", className)}>
      <select
        ref={ref}
        id={id ?? field?.id}
        aria-invalid={isInvalid || undefined}
        aria-describedby={describedBy(field, own)}
        className={cn(inputClass, "h-11 cursor-pointer appearance-none pr-10")}
        {...rest}
      >
        {children}
      </select>
      <Icon name="chevron-down" size={18} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-2" />
    </div>
  );
});
