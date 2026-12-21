import { useLocale } from "@calcom/lib/hooks/useLocale";
import { Avatar } from "@calcom/ui/components/avatar";

import type { ProfileOption } from "./CreateEventTypeDialog";

export function EventTypeOwnerLine({ team }: { team: ProfileOption }) {
  const { t } = useLocale();

  return (
    <div className="mt-3 flex items-center gap-2 text-sm" data-testid="event-type-owner">
      <span className="text-subtle">{t("team")}</span>
      <Avatar alt={team.label ?? ""} imageSrc={team.image} size="xs" />
      <span className="text-emphasis font-medium">{team.label}</span>
    </div>
  );
}
