import { useLocale } from "@calcom/lib/hooks/useLocale";
import { Avatar } from "@calcom/ui/components/avatar";
import { Button } from "@calcom/ui/components/button";
import {
  Dropdown,
  DropdownItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@calcom/ui/components/dropdown";
import type { ProfileOption } from "./CreateEventTypeDialog";

export const buildNewEventTypeHref = (option: ProfileOption): string => {
  const base = `?dialog=new&eventPage=${option.slug ?? ""}`;
  return option.teamId ? `${base}&teamId=${option.teamId}` : base;
};

// With a single owner the CTA keeps its plain-link behaviour; the menu only
// appears once the user can create for a team as well as themselves.
export function NewEventTypeButton({ profileOptions }: { profileOptions: ProfileOption[] }) {
  const { t } = useLocale();

  if (profileOptions.length <= 1) {
    return (
      <Button
        data-testid="new-event-type"
        StartIcon="plus"
        href={profileOptions[0] ? buildNewEventTypeHref(profileOptions[0]) : "?dialog=new"}>
        {t("new")}
      </Button>
    );
  }

  return (
    <Dropdown>
      <DropdownMenuTrigger asChild>
        <Button data-testid="new-event-type" StartIcon="plus" EndIcon="chevron-down">
          {t("new")}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {profileOptions.map((option) => (
          <DropdownMenuItem key={option.teamId ?? "personal"} className="outline-none">
            <DropdownItem
              href={buildNewEventTypeHref(option)}
              data-testid={option.teamId ? `new-event-type-team-${option.teamId}` : "new-event-type-personal"}
              CustomStartIcon={<Avatar alt="" imageSrc={option.image} size="xs" />}>
              {option.teamId ? option.label : t("personal")}
            </DropdownItem>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </Dropdown>
  );
}
