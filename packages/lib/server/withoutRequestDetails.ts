const hasRequestDetails = (error: unknown): boolean => {
  if (typeof error !== "object" || error === null) return false;
  if ("config" in error || "request" in error || "response" in error) return true;
  return "cause" in error && error.cause !== error && hasRequestDetails(error.cause);
};

/**
 * HTTP clients attach the request to their errors, and printing one prints its tokens and body.
 * Returns the error itself when nothing in its cause chain carries a request.
 */
export function withoutRequestDetails(error: unknown): unknown {
  if (!hasRequestDetails(error)) return error;
  if (!(error instanceof Error)) return new Error("Request failed");

  const safeError = new Error(error.message);
  safeError.name = error.name;
  safeError.stack = error.stack;
  return safeError;
}
