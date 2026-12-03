import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "@/lib/api/http";

/** Retry only what can succeed on a second try: offline blips, timeouts, overload. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError) return error.transient && failureCount < 2;
  return failureCount < 1;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 10 * 60_000,
      retry: shouldRetry,
      retryDelay: (n) => Math.min(400 * 2 ** n, 3_000),
      refetchOnWindowFocus: true,
    },
    mutations: { retry: false },
  },
});
