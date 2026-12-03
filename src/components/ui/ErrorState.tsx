import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button } from "./Button";
import { Icon } from "./Icon";

type ErrorStateProps = {
  /** What failed and what to do: "Couldn't load today's presenters. Check your connection and try again." */
  children: ReactNode;
  /** May return a promise; the button shows "Trying again…" until it settles. */
  onRetry?: () => unknown;
  retryLabel?: string;
  className?: string;
};

/** Icon plus a sentence naming what failed, and a way out. */
export function ErrorState({ children, onRetry, retryLabel = "Try again", className }: ErrorStateProps) {
  const [retrying, setRetrying] = useState(false);
  const retry = async () => {
    if (!onRetry) return;
    setRetrying(true);
    try {
      await onRetry();
    } finally {
      setRetrying(false);
    }
  };
  return (
    <div role="alert" className={cn("flex items-start gap-2.5 py-4", className)}>
      <Icon name="alert" size={20} className="text-destructive" />
      <div className="min-w-0">
        <p className="text-small text-foreground">{children}</p>
        {onRetry ? (
          <Button className="mt-3" onClick={retry} loading={retrying} loadingLabel="Trying again…">
            <Icon name="refresh" size={16} />
            {retryLabel}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
