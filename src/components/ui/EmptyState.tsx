import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Icon, type IconName } from "./Icon";

type StateLayoutProps = {
  icon: IconName;
  iconClassName?: string;
  title?: ReactNode;
  headingLevel?: 2 | 3;
  children: ReactNode;
  action?: ReactNode;
  role?: "alert" | "status";
  textClassName?: string;
  className?: string;
};

/**
 * The one layout for empty and error states (DESIGN.md section 4): a 20 px icon column,
 * then the text, with the action aligned to the text, not the icon.
 */
export function StateLayout({ icon, iconClassName, title, headingLevel = 2, children, action, role, textClassName, className }: StateLayoutProps) {
  const H = headingLevel === 2 ? "h2" : "h3";
  return (
    <div role={role} className={cn("flex items-start gap-3", className)}>
      <Icon name={icon} size={20} className={cn("mt-0.5 flex-none", iconClassName)} />
      <div className="min-w-0 flex-1">
        {title ? <H className="text-h3">{title}</H> : null}
        <div className={cn("text-small text-ink-2", title ? "mt-1" : "pt-0.5", textClassName)}>{children}</div>
        {action ? <div className="mt-3">{action}</div> : null}
      </div>
    </div>
  );
}

type EmptyStateProps = {
  title?: ReactNode;
  /** Say why it is empty and what to do, in the screen's voice. */
  children: ReactNode;
  action?: ReactNode;
  /** `section` sits in the page flow; `row` sits inside a table frame. */
  variant?: "section" | "row";
  icon?: IconName;
  headingLevel?: 2 | 3;
  className?: string;
};

export function EmptyState({ title, children, action, variant = "section", icon = "info", headingLevel = 2, className }: EmptyStateProps) {
  return (
    <StateLayout
      icon={icon}
      iconClassName="text-muted-foreground"
      title={title}
      headingLevel={headingLevel}
      action={action}
      className={cn(variant === "section" ? "py-4" : "px-4 py-6", className)}
    >
      {children}
    </StateLayout>
  );
}
