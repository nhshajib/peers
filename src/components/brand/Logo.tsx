import { cn } from "@/lib/utils";

/** The mark from the favicon (a P drawn as one stroke on an ink tile) plus the wordmark. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" width="24" height="24" aria-hidden="true" focusable="false" className={cn("block flex-none", className)}>
      <rect width="32" height="32" rx="7" fill="hsl(var(--foreground))" />
      <path d="M10 24V9h6.5a5 5 0 0 1 0 10H13" stroke="hsl(var(--background))" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)} translate="no">
      <LogoMark />
      <span className="text-[17px] font-semibold leading-none tracking-[-0.01em]">PeerFeedback</span>
    </span>
  );
}
