import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button } from "./Button";
import { StateLayout } from "./EmptyState";
import { Icon } from "./Icon";

type ErrorStateProps = {
  /** What failed and what to do: "Couldn't load today's presenters. Check your connection and try again." */
  children: ReactNode;
  /** May return a promise; the button shows "Trying again…" until it settles. */
  onRetry?: () => unknown;
  retryLabel?: string;
  className?: string;
};

/** Icon plus a sentence naming what failed, and a way out. Same layout as EmptyState. */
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
    <StateLayout
      role="alert"
      icon="alert"
      iconClassName="text-destructive"
      textClassName="text-foreground"
      className={cn("py-4", className)}
      action={
        onRetry ? (
          <Button onClick={retry} loading={retrying} loadingLabel="Trying again…">
            <Icon name="refresh" size={16} />
            {retryLabel}
          </Button>
        ) : null
      }
    >
      {children}
    </StateLayout>
  );
}
