import process from "node:process";
import { Dialog } from "@calcom/features/components/controlled-dialog";
import CreateEventTypeForm from "@calcom/features/eventtypes/components/CreateEventTypeForm";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { useTypedQuery } from "@calcom/lib/hooks/useTypedQuery";
import type { EventType } from "@calcom/prisma/client";
import type { MembershipRole } from "@calcom/prisma/enums";
import { SchedulingType } from "@calcom/prisma/enums";
import { Button } from "@calcom/ui/components/button";
import { DialogClose, DialogContent, DialogFooter } from "@calcom/ui/components/dialog";
import { showToast } from "@calcom/ui/components/toast";
import { useCreateEventType } from "@calcom/web/modules/event-types/hooks/useCreateEventType";
import { isValidPhoneNumber } from "libphonenumber-js/max";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { z } from "zod";
import { EventTypeOwnerLine } from "./EventTypeOwnerLine";
import { isTeamSchedulingType, SchedulingTypeRadio } from "./SchedulingTypeRadio";

const WEBSITE_URL = process.env.NEXT_PUBLIC_WEBSITE_URL ?? "";

// this describes the uniform data needed to create a new event type on Profile or Team
export interface EventTypeParent {
  teamId: number | null | undefined; // if undefined, then it's a profile
  membershipRole?: MembershipRole | null;
  name?: string | null;
  slug?: string | null;
  image?: string | null;
}

export interface ProfileOption {
  teamId: number | null | undefined;
  label: string | null;
  image: string;
  membershipRole: MembershipRole | null | undefined;
  slug: string | null;
  permissions: {
    canCreateEventType: boolean;
  };
}

const locationFormSchema = z.array(
  z.object({
    locationType: z.string(),
    locationAddress: z.string().optional(),
    displayLocationPublicly: z.boolean().optional(),
    locationPhoneNumber: z
      .string()
      .refine((val) => isValidPhoneNumber(val))
      .optional(),
    locationLink: z.string().url().optional(), // URL validates as new URL() - which requires HTTPS:// In the input field
  })
);

const querySchema = z.object({
  eventPage: z.string().optional(),
  teamId: z.union([z.string().transform((val) => +val), z.number()]).optional(),
  title: z.string().optional(),
  slug: z.string().optional(),
  length: z.union([z.string().transform((val) => +val), z.number()]).optional(),
  description: z.string().optional(),
  schedulingType: z.nativeEnum(SchedulingType).optional(),
  locations: z
    .string()
    .transform((jsonString) => locationFormSchema.parse(JSON.parse(jsonString)))
    .optional(),
});

export function CreateEventTypeDialog({ profileOptions }: { profileOptions: ProfileOption[] }) {
  const { t } = useLocale();
  const router = useRouter();

  const {
    data: { teamId, eventPage: pageSlug, schedulingType: schedulingTypeParam },
  } = useTypedQuery(querySchema);

  const teamProfile = teamId ? profileOptions.find((profile) => profile.teamId === teamId) : undefined;

  const isUnknownTeam = !!teamId && !teamProfile;
  const onSuccessMutation = (eventType: EventType) => {
    router.replace(`/event-types/${eventType.id}${teamId ? "?tabName=team" : ""}`);
    showToast(
      t("event_type_created_successfully", {
        eventTypeTitle: eventType.title,
      }),
      "success"
    );
  };

  const onErrorMutation = (err: string) => {
    showToast(err, "error");
  };

  const SubmitButton = (isPending: boolean) => {
    return (
      <DialogFooter showDivider>
        <DialogClose />
        <Button type="submit" loading={isPending}>
          {t("continue")}
        </Button>
      </DialogFooter>
    );
  };

  const { form, createMutation, isManagedEventType } = useCreateEventType(onSuccessMutation, onErrorMutation);

  const urlPrefix = WEBSITE_URL;

  const schedulingTypeFromUrl = isTeamSchedulingType(schedulingTypeParam) ? schedulingTypeParam : undefined;

  // biome-ignore lint/correctness/useExhaustiveDependencies: form is a stable react-hook-form instance and must not retrigger this effect
  useEffect(() => {
    if (!teamProfile?.teamId) {
      form.setValue("teamId", undefined);
      form.setValue("schedulingType", undefined);
      return;
    }
    form.setValue("teamId", teamProfile.teamId);
    if (schedulingTypeFromUrl) form.setValue("schedulingType", schedulingTypeFromUrl);
  }, [teamProfile?.teamId, schedulingTypeFromUrl]);

  const watchedSchedulingType = form.watch("schedulingType");
  const schedulingType = isTeamSchedulingType(watchedSchedulingType) ? watchedSchedulingType : undefined;

  return (
    <Dialog
      name="new"
      clearQueryParamsOnClose={[
        "eventPage",
        "type",
        "description",
        "title",
        "length",
        "slug",
        "locations",
        "teamId",
        "schedulingType",
      ]}>
      <DialogContent
        type="creation"
        enableOverflow
        title={teamId ? t("add_new_team_event_type") : t("add_new_event_type")}
        description={t("new_event_type_to_book_description")}>
        {isUnknownTeam ? (
          <p data-testid="team-not-allowed" className="text-default mt-3 pb-4 text-sm">
            {t("no_permission_create_team_event_type")}
          </p>
        ) : (
          <>
            {teamProfile && (
              <>
                <EventTypeOwnerLine team={teamProfile} />
                <SchedulingTypeRadio
                  value={schedulingType}
                  onChange={(value) => form.setValue("schedulingType", value, { shouldValidate: true })}
                  error={!!form.formState.errors.schedulingType}
                />
              </>
            )}
            <CreateEventTypeForm
              urlPrefix={urlPrefix}
              hideUrlPrefix={!!teamProfile}
              isPending={createMutation.isPending}
              form={form}
              isManagedEventType={isManagedEventType}
              handleSubmit={(values) => {
                createMutation.mutate(values);
              }}
              SubmitButton={SubmitButton}
              pageSlug={pageSlug}
            />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
