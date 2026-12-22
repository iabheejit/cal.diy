const MAX_QUERY_RETRIES = 3;

// Wrong input or missing access fails the same way again, and retrying a rate-limited query keeps the
// page loading instead of telling the visitor to wait.
const NON_RETRYABLE_CODES: readonly unknown[] = [
  "BAD_REQUEST",
  "FORBIDDEN",
  "UNAUTHORIZED",
  "TOO_MANY_REQUESTS",
];

/**
 * Retry rule shared by both query clients: the Pages Router one in trpc.ts and the App Router one in
 * apps/web/app/_trpc/query-client.ts.
 */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  const { data } = (error ?? {}) as { data?: { code?: unknown } | null };
  if (NON_RETRYABLE_CODES.includes(data?.code)) return false;
  return failureCount < MAX_QUERY_RETRIES;
}
