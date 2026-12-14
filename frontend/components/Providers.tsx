"use client";

import { useState, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * App-wide React Query provider.
 *
 * The API is private and token-authenticated (the token lives in
 * localStorage), so every query runs client-side. Cache defaults are tuned
 * for a trip planner: content changes only through explicit edits, so a
 * modest staleTime avoids refetch storms on navigation, and
 * refetchOnWindowFocus is off (the app never refetched on focus before).
 */
export default function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            gcTime: 5 * 60_000,
            refetchOnWindowFocus: false,
            retry: 1,
          },
        },
      })
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}