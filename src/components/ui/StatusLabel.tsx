import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Icon, type IconName } from "./Icon";

export type StatusTone = "neutral" | "success" | "warning" | "primary" | "destructive" | "muted" | "quiet";

const toneClass: Record<StatusTone, string> = {
  neutral: "text-foreground",
  success: "text-success",
  warning: "text-warning",
  primary: "text-primary",
  destructive: "text-destructive",
  muted: "text-muted-foreground",
  /** ink-2: a deadline that no longer needs the student (everything is done). */
  quiet: "text-ink-2",
};

const defaultIcon: Record<StatusTone, IconName> = {
  neutral: "info",
  success: "check-circle",
  warning: "warning",
  primary: "clock",
  destructive: "alert",
  muted: "info",
  quiet: "clock",
};

/** State said in words: 14 px, weight 500, icon plus words in the semantic color. */
export function StatusLabel({
  tone = "neutral",
  icon,
  children,
  className,
}: {
  tone?: StatusTone;
  icon?: IconName;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-small font-medium", toneClass[tone], className)}>
      <Icon name={icon ?? defaultIcon[tone]} size={16} />
      <span className="min-w-0">{children}</span>
    </span>
  );
}
