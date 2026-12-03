import { Component, type ErrorInfo, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { ErrorState } from "@/components/ui/ErrorState";

type Props = { children: ReactNode; resetKey: string };
type State = { error: Error | null };

class Boundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Page error", error, info.componentStack);
  }

  // Leaving the page clears the error without remounting the outlet (blueprint rule 7).
  componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    const chunk = /Loading chunk|dynamically imported module/i.test(this.state.error.message);
    return (
      <div className="px-5 py-6 lg:px-0">
        <ErrorState onRetry={() => window.location.reload()} retryLabel="Reload">
          {chunk
            ? "A newer version of the site is available. Reload to continue."
            : "This page hit an error. Reload to try again, or pick another tab."}
        </ErrorState>
      </div>
    );
  }
}

/** Catches a page's error inside the shell, so the bars and navigation keep working. */
export function RouteErrorBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return <Boundary resetKey={pathname}>{children}</Boundary>;
}

/** Suspense fallback inside a shell: keeps the chrome, announces loading, draws nothing. */
export function PageFallback() {
  return (
    <div aria-busy="true" className="min-h-[50vh]">
      <span role="status" className="sr-only">
        Loading page
      </span>
    </div>
  );
}
