import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Icon, type IconName } from "./Icon";

type Tone = "neutral" | "warning" | "destructive";

const tones: Record<Tone, { box: string; icon: string; name: IconName }> = {
  neutral: { box: "bg-paper-2", icon: "text-ink-2", name: "info" },
  warning: { box: "bg-warning-soft", icon: "text-warning", name: "warning" },
  destructive: { box: "bg-destructive-soft", icon: "text-destructive", name: "alert" },
};

/** Icon plus one or two sentences on a soft background, with at most one inline action. */
export function Callout({
  tone = "neutral",
  icon,
  action,
  children,
  className,
}: {
  tone?: Tone;
  icon?: IconName;
  /** One inline action, placed after the text (a link-style Button or TLink). */
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const t = tones[tone];
  return (
    <div className={cn("flex items-start gap-2.5 rounded px-3.5 py-3 text-small text-foreground", t.box, className)}>
      <Icon name={icon ?? t.name} size={20} className={t.icon} />
      <p className="min-w-0">
        {children}
        {action ? <> {action}</> : null}
      </p>
    </div>
  );
}
