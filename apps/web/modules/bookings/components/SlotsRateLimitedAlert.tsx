import { useLocale } from "@calcom/lib/hooks/useLocale";
import { Alert } from "@calcom/ui/components/alert";
import { Button } from "@calcom/ui/components/button";

export function isRateLimitedError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("data" in error)) return false;
  const { data } = error as { data?: { code?: unknown; httpStatus?: unknown } | null };
  return data?.code === "TOO_MANY_REQUESTS" || data?.httpStatus === 429;
}

export const SlotsRateLimitedAlert = ({ onRetry }: { onRetry: () => void }) => {
  const { t } = useLocale();

  return (
    <div role="alert" data-testid="slots-rate-limited" className="mx-auto mb-4 w-full max-w-lg px-4">
      <Alert
        severity="warning"
        title={t("slots_rate_limited_title")}
        message={t("slots_rate_limited_message")}
        actions={
          <Button color="secondary" size="sm" onClick={onRetry} data-testid="slots-rate-limited-retry">
            {t("try_again")}
          </Button>
        }
      />
    </div>
  );
};
