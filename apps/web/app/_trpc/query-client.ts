"use client";

import { shouldRetryQuery } from "@calcom/trpc/react/shouldRetryQuery";
import { QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient({
  // staleTime mirrors packages/trpc/react/trpc.ts, the client used by the Pages Router
  defaultOptions: {
    queries: {
      /**
       * 1s should be enough to just keep identical query waterfalls low
       * @example if one page components uses a query that is also used further down the tree
       */
      staleTime: 1000,
      retry: shouldRetryQuery,
    },
  },
});
