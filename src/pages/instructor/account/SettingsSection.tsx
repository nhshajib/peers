import { forwardRef, type ReactNode, type SelectHTMLAttributes } from "react";
import { describedBy, useField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { inputClass } from "@/components/ui/Input";
import { cn } from "@/lib/utils";

/**
 * One settings group: serif h2 and a short explanation on the left from 1024 px, the controls on
 * the right; stacked on a phone. Groups are separated by a hairline, never boxed.
 */
export function SettingsSection({
  id,
  title,
  intro,
  children,
  className,
  stacked = false,
}: {
  /** Heading above the content at every width: for tables that need the full page width. */
  stacked?: boolean;
  id: string;
  title: ReactNode;
  intro?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-labelledby={`${id}-h`}
      className={cn("grid gap-4 border-t border-border py-8", !stacked && "lg:grid-cols-[248px_minmax(0,1fr)] lg:gap-10", className)}
    >
      <div className="min-w-0">
        <h2 id={`${id}-h`} className="font-display text-h2">
          {title}
        </h2>
        {intro ? <div className={cn("mt-1.5 text-small text-ink-2", stacked && "max-w-[65ch]")}>{intro}</div> : null}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/** Native select styled like Input (44 px, 16 px text), with the kit's chevron. Picks up a Field's id and error. */
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select(
  { className, children, ...rest },
  ref,
) {
  const field = useField();
  return (
    <div className="relative">
      <select
        ref={ref}
        id={rest.id ?? field?.id}
        aria-invalid={field?.invalid || undefined}
        aria-describedby={describedBy(field, rest["aria-describedby"])}
        className={cn(inputClass, "h-11 appearance-none pr-10", className)}
        {...rest}
      >
        {children}
      </select>
      <Icon name="chevron-down" size={20} className="pointer-events-none absolute right-3 top-3 text-ink-2" />
    </div>
  );
});
