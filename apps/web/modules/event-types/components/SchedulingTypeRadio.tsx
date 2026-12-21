import { useLocale } from "@calcom/lib/hooks/useLocale";
import { SchedulingType } from "@calcom/prisma/enums";
import { RadioAreaGroup as RadioArea } from "@calcom/ui/components/radio";
import { useId } from "react";

export type TeamSchedulingType = typeof SchedulingType.COLLECTIVE | typeof SchedulingType.ROUND_ROBIN;

export const isTeamSchedulingType = (value: unknown): value is TeamSchedulingType =>
  value === SchedulingType.COLLECTIVE || value === SchedulingType.ROUND_ROBIN;

export function SchedulingTypeRadio({
  value,
  onChange,
  error,
}: {
  value: TeamSchedulingType | null | undefined;
  onChange: (value: TeamSchedulingType) => void;
  error?: boolean;
}) {
  const { t } = useLocale();
  const labelId = useId();
  const errorId = useId();

  return (
    <div className="mt-3" data-testid="scheduling-type-radio">
      <label id={labelId} className="text-emphasis mb-2 block text-sm font-medium">
        {t("scheduling_type")}
      </label>
      <RadioArea.Group
        aria-labelledby={labelId}
        aria-describedby={error ? errorId : undefined}
        value={value ?? ""}
        onValueChange={(next) => {
          if (isTeamSchedulingType(next)) onChange(next);
        }}
        className="flex flex-col gap-2 sm:flex-row">
        <RadioArea.Item
          value={SchedulingType.COLLECTIVE}
          data-testid="scheduling-type-collective"
          className="flex-1 text-sm">
          <strong className="mb-1 block">{t("collective")}</strong>
          <p>{t("collective_description")}</p>
        </RadioArea.Item>
        <RadioArea.Item
          value={SchedulingType.ROUND_ROBIN}
          data-testid="scheduling-type-round-robin"
          className="flex-1 text-sm">
          <strong className="mb-1 block">{t("round_robin")}</strong>
          <p>{t("round_robin_description")}</p>
        </RadioArea.Item>
      </RadioArea.Group>
      {error && (
        <p id={errorId} role="alert" data-testid="scheduling-type-error" className="text-error mt-2 text-sm">
          {t("scheduling_type_required")}
        </p>
      )}
    </div>
  );
}
