import type { appDataSchemas } from "@calcom/app-store/apps.schemas.generated";
import { DailyLocationType, MeetLocationType } from "@calcom/app-store/constants";
import { eventTypeAppMetadataOptionalSchema } from "@calcom/app-store/zod-utils";
import { CalVideoSettingsRepository } from "@calcom/features/calVideoSettings/repositories/CalVideoSettingsRepository";
import { HashedLinkRepository } from "@calcom/features/hashedLink/lib/repository/HashedLinkRepository";
import { HashedLinkService } from "@calcom/features/hashedLink/lib/service/HashedLinkService";
import { buildHostsWrite, isTeamSchedulingType } from "@calcom/features/host/lib/buildHostsWrite";
import { MembershipRepository } from "@calcom/features/membership/repositories/MembershipRepository";
import { ScheduleRepository } from "@calcom/features/schedules/repositories/ScheduleRepository";
import tasker from "@calcom/features/tasker";
import { getTranslation } from "@calcom/i18n/server";
import { validateIntervalLimitOrder } from "@calcom/lib/intervalLimits/validateIntervalLimitOrder";
import logger from "@calcom/lib/logger";
import { validateBookerLayouts } from "@calcom/lib/validateBookerLayouts";
import type { PrismaClient } from "@calcom/prisma";
import { Prisma } from "@calcom/prisma/client";
import { EventTypeAutoTranslatedField, RRTimestampBasis, SchedulingType } from "@calcom/prisma/enums";
import { eventTypeLocations } from "@calcom/prisma/zod-utils";
import { TRPCError } from "@trpc/server";
import type { GetServerSidePropsContext, NextApiResponse } from "next";
import type { TrpcSessionUser } from "../../../../types";
import { setDestinationCalendarHandler } from "../../../viewer/calendars/setDestinationCalendar.handler";
import {
  ensureEmailOrPhoneNumberIsPresent,
  ensureUniqueBookingFields,
  handleCustomInputs,
  handlePeriodType,
} from "../util";
import type { TUpdateInputSchema } from "./update.schema";

const isUrlScanningEnabled = (..._args: unknown[]) => false;
const updateChildrenEventTypes = async (..._args: unknown[]) => {};
const allowDisablingHostConfirmationEmails = (..._args: unknown[]): boolean => false;
const allowDisablingAttendeeConfirmationEmails = (..._args: unknown[]): boolean => false;

type SessionUser = NonNullable<TrpcSessionUser>;

type User = {
  id: SessionUser["id"];
  username: SessionUser["username"];
  profile: {
    id: SessionUser["profile"]["id"] | null;
  };
  userLevelSelectedCalendars: SessionUser["userLevelSelectedCalendars"];
  organizationId: number | null;
  email: SessionUser["email"];
  locale: string;
};

type UpdateOptions = {
  ctx: {
    user: User;
    res?: NextApiResponse | GetServerSidePropsContext["res"];
    prisma: PrismaClient;
  };
  input: TUpdateInputSchema;
  /** Set by the web app only. API v2 accepted this before and public endpoints must not start rejecting it */
  requireGoogleCalendarForMeet?: boolean;
};

type HostResourceCheckInput = {
  userId: number;
  scheduleId?: number | null;
  location?: { credentialId?: number | null } | null;
};

/**
 * A host's schedule and conferencing credential must belong to that host; otherwise a team admin could
 * attach another user's availability or OAuth-backed credential to an event they manage.
 */
async function assertHostResourcesOwnedByHosts({
  prisma,
  hosts,
}: {
  prisma: PrismaClient;
  hosts: HostResourceCheckInput[];
}) {
  const scheduleOwnership = hosts
    .filter((host) => host.scheduleId != null)
    .map((host) => ({ id: host.scheduleId as number, userId: host.userId }));
  if (scheduleOwnership.length > 0) {
    const schedules = await prisma.schedule.findMany({
      where: { OR: scheduleOwnership },
      select: { id: true, userId: true },
    });
    const owned = new Set(schedules.map((schedule) => `${schedule.id}:${schedule.userId}`));
    if (scheduleOwnership.some((check) => !owned.has(`${check.id}:${check.userId}`))) {
      throw new TRPCError({ code: "FORBIDDEN", message: "A host schedule is not owned by that host" });
    }
  }

  const credentialOwnership = hosts
    .filter((host) => host.location?.credentialId != null)
    .map((host) => ({ id: host.location?.credentialId as number, userId: host.userId }));
  if (credentialOwnership.length > 0) {
    const credentials = await prisma.credential.findMany({
      where: { OR: credentialOwnership },
      select: { id: true, userId: true },
    });
    const owned = new Set(credentials.map((credential) => `${credential.id}:${credential.userId}`));
    if (credentialOwnership.some((check) => !owned.has(`${check.id}:${check.userId}`))) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "A host conferencing credential is not owned by that host",
      });
    }
  }
}

export type UpdateEventTypeReturn = Awaited<ReturnType<typeof updateHandler>>;

export const updateHandler = async ({ ctx, input, requireGoogleCalendarForMeet }: UpdateOptions) => {
  const {
    schedule,
    instantMeetingSchedule,
    periodType,
    locations,
    bookingLimits,
    durationLimits,
    maxActiveBookingsPerBooker,
    destinationCalendar,
    customInputs,
    recurringEvent,
    eventTypeColor,
    users,
    children,
    assignAllTeamMembers,
    hosts,
    id,
    multiplePrivateLinks,
    // Ownership and raw schedule FK scalars are never forwarded through ...rest: the scalars would
    // bypass the schedule ownership checks below, and ownership fields are fixed by the stored row.
    scheduleId,
    instantMeetingScheduleId,
    userId: _ignoredUserId,
    teamId: inputTeamId,
    profileId: _ignoredProfileId,
    parentId: _ignoredParentId,
    bookingFields,
    offsetStart,
    secondaryEmailId,
    isRRWeightsEnabled,
    autoTranslateDescriptionEnabled,
    autoTranslateInstantMeetingTitleEnabled,
    description: newDescription,
    title: newTitle,
    seatsPerTimeSlot,
    restrictionScheduleId,
    calVideoSettings,
    hostGroups,
    enablePerHostLocations,
    ...rest
  } = input;

  const eventType = await ctx.prisma.eventType.findUniqueOrThrow({
    where: { id },
    select: {
      title: true,
      locations: true,
      destinationCalendar: {
        select: {
          integration: true,
        },
      },
      description: true,
      seatsPerTimeSlot: true,
      recurringEvent: true,
      maxActiveBookingsPerBooker: true,
      fieldTranslations: {
        select: {
          field: true,
        },
      },
      isRRWeightsEnabled: true,
      schedulingType: true,
      assignAllTeamMembers: true,
      hosts: {
        select: {
          userId: true,
          priority: true,
          weight: true,
          isFixed: true,
          scheduleId: true,
          groupId: true,
        },
      },
      calVideoSettings: {
        select: {
          disableRecordingForOrganizer: true,
          disableRecordingForGuests: true,
          enableAutomaticTranscription: true,
          enableAutomaticRecordingForOrganizer: true,
          requireEmailForGuests: true,
          disableTranscriptionForGuests: true,
          disableTranscriptionForOrganizer: true,
          redirectUrlOnExit: true,
        },
      },
      children: {
        select: {
          userId: true,
        },
      },
      hostGroups: {
        select: {
          id: true,
          name: true,
        },
      },
      team: {
        select: {
          id: true,
          name: true,
          slug: true,
          parentId: true,
          rrTimestampBasis: true,
          parent: {
            select: {
              slug: true,
            },
          },
          members: {
            select: {
              role: true,
              accepted: true,
              user: {
                select: {
                  name: true,
                  id: true,
                  email: true,
                  eventTypes: {
                    select: {
                      slug: true,
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  const storedTeamId = eventType.team?.id ?? null;
  if (inputTeamId != null && inputTeamId !== storedTeamId) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "event_type_owner_cannot_change" });
  }

  const finalSeatsPerTimeSlot =
    seatsPerTimeSlot === undefined ? eventType.seatsPerTimeSlot : seatsPerTimeSlot;
  const finalRecurringEvent = recurringEvent === undefined ? eventType.recurringEvent : recurringEvent;

  if (finalSeatsPerTimeSlot && finalRecurringEvent) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Recurring Events and Offer Seats cannot be active at the same time.",
    });
  }

  const teamId = storedTeamId;

  // Only a newly added Meet location is checked, so event types that already have it stay editable.
  // Team hosts each have their own destination calendar, so this can only be decided for personal events.
  const isAddingMeet =
    !!locations?.some((location) => location.type === MeetLocationType) &&
    !eventTypeLocations
      .safeParse(eventType.locations)
      .data?.some((location) => location.type === MeetLocationType);
  if (requireGoogleCalendarForMeet && !teamId && isAddingMeet) {
    const effectiveDestinationCalendar =
      destinationCalendar ??
      eventType.destinationCalendar ??
      (await ctx.prisma.destinationCalendar.findFirst({
        where: { userId: ctx.user.id, eventTypeId: null },
        select: { integration: true },
      }));
    if (effectiveDestinationCalendar?.integration !== "google_calendar") {
      throw new TRPCError({ code: "BAD_REQUEST", message: "event_type_requires_google_calendar_error" });
    }
  }

  const effectiveSchedulingType =
    input.schedulingType !== undefined ? input.schedulingType : eventType.schedulingType;
  const effectiveAssignAllTeamMembers =
    assignAllTeamMembers !== undefined ? assignAllTeamMembers : eventType.assignAllTeamMembers;

  // Only validated when scheduling or hosts change so unrelated saves of legacy team rows keep working.
  if (teamId && (input.schedulingType !== undefined || hosts !== undefined)) {
    if (!isTeamSchedulingType(effectiveSchedulingType)) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "team_event_type_requires_rr_or_collective",
      });
    }
  }
  const guestsField = bookingFields?.find((field) => field.name === "guests");

  ensureUniqueBookingFields(bookingFields);
  ensureEmailOrPhoneNumberIsPresent(bookingFields);

  if (autoTranslateDescriptionEnabled && !ctx.user.organizationId) {
    logger.error(
      "Auto-translating description requires an organization. This should not happen - UI controls should prevent this state."
    );
  }

  const isLoadBalancingDisabled = !!(
    (eventType.team?.rrTimestampBasis && eventType.team?.rrTimestampBasis !== RRTimestampBasis.CREATED_AT) ||
    (hostGroups && hostGroups.length > 1) ||
    (!hostGroups && eventType.hostGroups && eventType.hostGroups.length > 1)
  );

  const data: Prisma.EventTypeUpdateInput = {
    ...rest,
    // Only update autoTranslateInstantMeetingTitleEnabled when explicitly provided to avoid overwriting saved opt-out
    ...(autoTranslateInstantMeetingTitleEnabled !== undefined && { autoTranslateInstantMeetingTitleEnabled }),
    // Only set if explicitly provided to avoid overwriting existing value with false
    ...(autoTranslateDescriptionEnabled !== undefined && {
      autoTranslateDescriptionEnabled: Boolean(ctx.user.organizationId && autoTranslateDescriptionEnabled),
    }),
    description: newDescription,
    title: newTitle,
    bookingFields:
      bookingFields === null ? Prisma.DbNull : (bookingFields as Prisma.InputJsonValue | undefined),
    maxActiveBookingsPerBooker,
    isRRWeightsEnabled,
    rrSegmentQueryValue:
      rest.rrSegmentQueryValue === null ? Prisma.DbNull : (rest.rrSegmentQueryValue as Prisma.InputJsonValue),
    metadata: rest.metadata === null ? Prisma.DbNull : (rest.metadata as Prisma.InputJsonObject),
    eventTypeColor: eventTypeColor === null ? Prisma.DbNull : (eventTypeColor as Prisma.InputJsonObject),
    // Only set disableGuests if bookingFields is explicitly provided to avoid overwriting existing value
    ...(bookingFields !== undefined && {
      disableGuests: guestsField?.hidden ?? false,
    }),
    seatsPerTimeSlot,
    maxLeadThreshold: isLoadBalancingDisabled ? null : rest.maxLeadThreshold,
    ...(enablePerHostLocations !== undefined && { enablePerHostLocations }),
  };
  data.locations = locations ?? undefined;

  if (periodType) {
    data.periodType = handlePeriodType(periodType);
  }

  if (recurringEvent) {
    data.recurringEvent = {
      dstart: recurringEvent.dtstart as unknown as Prisma.InputJsonObject,
      interval: recurringEvent.interval,
      count: recurringEvent.count,
      freq: recurringEvent.freq,
      until: recurringEvent.until as unknown as Prisma.InputJsonObject,
      tzid: recurringEvent.tzid,
    };
  } else if (recurringEvent === null) {
    data.recurringEvent = Prisma.DbNull;
  }

  if (destinationCalendar) {
    /** We connect or create a destination calendar to the event type instead of the user */
    await setDestinationCalendarHandler({
      ctx,
      input: {
        ...destinationCalendar,
        eventTypeId: id,
      },
    });
  }

  if (customInputs) {
    data.customInputs = handleCustomInputs(customInputs, id);
  }

  if (bookingLimits) {
    const isValid = validateIntervalLimitOrder(bookingLimits);
    if (!isValid)
      throw new TRPCError({ code: "BAD_REQUEST", message: "Booking limits must be in ascending order." });
    data.bookingLimits = bookingLimits;
  }

  if (maxActiveBookingsPerBooker) {
    if (maxActiveBookingsPerBooker && maxActiveBookingsPerBooker < 1) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Booker booking limit must be greater than 0." });
    }

    if (maxActiveBookingsPerBooker && (recurringEvent || eventType.recurringEvent)) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Recurring Events and booker active bookings limit cannot be active at the same time.",
      });
    }

    if (eventType.maxActiveBookingsPerBooker && recurringEvent) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Recurring Events and booker active bookings limit cannot be active at the same time.",
      });
    }

    data.maxActiveBookingsPerBooker = maxActiveBookingsPerBooker;
  }

  if (durationLimits) {
    const isValid = validateIntervalLimitOrder(durationLimits);
    if (!isValid)
      throw new TRPCError({ code: "BAD_REQUEST", message: "Duration limits must be in ascending order." });
    data.durationLimits = durationLimits;
  }

  if (offsetStart !== undefined) {
    if (offsetStart < 0) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Offset start time must be zero or greater." });
    }
    data.offsetStart = offsetStart;
  }

  const bookerLayoutsError = validateBookerLayouts(input.metadata?.bookerLayouts || null);
  if (bookerLayoutsError) {
    const t = await getTranslation("en", "common");
    throw new TRPCError({ code: "BAD_REQUEST", message: t(bookerLayoutsError) });
  }

  const assertScheduleOwnedByCaller = async (scheduleToCheck: number, message: string) => {
    const owned = await ctx.prisma.schedule.findFirst({
      where: { userId: ctx.user.id, id: scheduleToCheck },
      select: { id: true },
    });
    if (!owned) {
      throw new TRPCError({ code: "FORBIDDEN", message });
    }
  };

  // The relation input and the raw scalar FK are two spellings of the same field; both must pass the check.
  const effectiveSchedule = schedule !== undefined ? schedule : scheduleId;
  const effectiveInstantMeetingSchedule =
    instantMeetingSchedule !== undefined ? instantMeetingSchedule : instantMeetingScheduleId;

  for (const candidate of [schedule, scheduleId]) {
    if (candidate) await assertScheduleOwnedByCaller(candidate, "The schedule is not owned by you");
  }
  for (const candidate of [instantMeetingSchedule, instantMeetingScheduleId]) {
    if (candidate) {
      await assertScheduleOwnedByCaller(candidate, "The instant meeting schedule is not owned by you");
    }
  }

  if (effectiveSchedule) {
    data.schedule = { connect: { id: effectiveSchedule } };
  }
  // allows unsetting a schedule through { schedule: null, ... }
  else if (effectiveSchedule === null || effectiveSchedule === 0) {
    data.schedule = { disconnect: true };
  }

  if (effectiveInstantMeetingSchedule) {
    data.instantMeetingSchedule = { connect: { id: effectiveInstantMeetingSchedule } };
  } else if (schedule === null || effectiveInstantMeetingSchedule === null) {
    data.instantMeetingSchedule = { disconnect: true };
  }

  const membershipRepo = new MembershipRepository(ctx.prisma);

  if (restrictionScheduleId) {
    // Verify that the user owns the restriction schedule or is a team member
    const scheduleRepo = new ScheduleRepository(ctx.prisma);
    const restrictionSchedule = await scheduleRepo.findScheduleByIdForOwnershipCheck({
      scheduleId: restrictionScheduleId,
    });
    // If the user doesn't own the schedule, check if they're a team member
    if (restrictionSchedule?.userId !== ctx.user.id) {
      if (!teamId || !restrictionSchedule) {
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "The restriction schedule is not owned by you or your team",
        });
      }
      const hasMembership = await membershipRepo.hasMembership({
        teamId,
        userId: restrictionSchedule.userId,
      });
      if (!hasMembership) {
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "The restriction schedule is not owned by you or your team",
        });
      }
    }

    data.restrictionSchedule = {
      connect: {
        id: restrictionScheduleId,
      },
    };
  } else if (restrictionScheduleId === null || restrictionScheduleId === 0) {
    data.restrictionSchedule = {
      disconnect: true,
    };
  }

  if (users?.length) {
    data.users = {
      set: [],
      connect: users.map((userId: number) => ({ id: userId })),
    };
  }

  // Handle hostGroups updates
  if (hostGroups !== undefined) {
    const existingHostGroups = await ctx.prisma.hostGroup.findMany({
      where: {
        eventTypeId: id,
      },
      select: {
        id: true,
        name: true,
      },
    });

    const existingGroupsMap = new Map(existingHostGroups.map((group) => [group.id, group]));
    const newGroupsMap = new Map(hostGroups.map((group) => [group.id, group]));

    const groupsToCreate = hostGroups.filter((group) => !existingGroupsMap.has(group.id));
    const groupsToUpdate = hostGroups.filter((group) => existingGroupsMap.has(group.id));
    const groupsToDelete = existingHostGroups.filter((existingGroup) => !newGroupsMap.has(existingGroup.id));

    await ctx.prisma.$transaction(async (tx) => {
      // Create new groups
      if (groupsToCreate.length > 0) {
        await tx.hostGroup.createMany({
          data: groupsToCreate.map((group) => ({
            id: group.id,
            name: group.name,
            eventTypeId: id,
          })),
        });
      }

      // Update existing groups
      for (const group of groupsToUpdate) {
        await tx.hostGroup.update({
          where: { id: group.id },
          data: { name: group.name },
        });
      }

      // Delete groups that are no longer in the new list
      if (groupsToDelete.length > 0) {
        await tx.hostGroup.deleteMany({
          where: {
            id: {
              in: groupsToDelete.map((group) => group.id),
            },
          },
        });
      }
    });
  }

  let hostLocationDeletions: { userId: number; eventTypeId: number }[] = [];

  // Existing hosts must be rewritten on a switch to COLLECTIVE so their stored isFixed matches the type.
  const isSwitchingToCollective =
    effectiveSchedulingType === SchedulingType.COLLECTIVE &&
    eventType.schedulingType !== SchedulingType.COLLECTIVE;
  // Same for the reverse: stored collective hosts are all isFixed=true, which would otherwise survive as fixed RR hosts.
  const isSwitchingFromCollective =
    effectiveSchedulingType === SchedulingType.ROUND_ROBIN &&
    eventType.schedulingType === SchedulingType.COLLECTIVE;
  const rewriteStoredHosts = isSwitchingToCollective || isSwitchingFromCollective;

  // MANAGED parents and untyped rows keep assignAllTeamMembers but must never get Host rows.
  if (hosts?.length) {
    await assertHostResourcesOwnedByHosts({ prisma: ctx.prisma, hosts });
  }

  if (
    teamId &&
    isTeamSchedulingType(effectiveSchedulingType) &&
    (hosts || effectiveAssignAllTeamMembers || rewriteStoredHosts)
  ) {
    const teamMemberIds = await membershipRepo.listAcceptedTeamMemberIds({ teamId });
    // A type switch without a hosts payload must not fail on stored hosts who left the team; dropping them
    // lets buildHostsWrite delete their rows.
    const acceptedMemberSet = new Set(teamMemberIds);
    const storedHostsStillInTeam = eventType.hosts.filter((host) => acceptedMemberSet.has(host.userId));
    const result = buildHostsWrite({
      existingHosts: eventType.hosts,
      inputHosts:
        hosts ??
        (rewriteStoredHosts
          ? storedHostsStillInTeam.map(({ userId, isFixed, priority, weight, scheduleId, groupId }) => ({
              userId,
              isFixed: isSwitchingFromCollective ? false : isFixed,
              priority,
              weight,
              scheduleId,
              groupId,
            }))
          : undefined),
      effectiveSchedulingType,
      acceptedMemberIds: teamMemberIds,
      assignAllTeamMembers: effectiveAssignAllTeamMembers,
      eventTypeId: id,
    });
    if (!result.ok) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "host_not_team_member" });
    }
    hostLocationDeletions = result.hostLocationDeletions;
    data.hosts = result.write;
  }

  if (input.metadata?.disableStandardEmails?.all) {
    if (!eventType?.team?.parentId) {
      input.metadata.disableStandardEmails.all.host = false;
      input.metadata.disableStandardEmails.all.attendee = false;
    }
  }

  if (input.metadata?.disableStandardEmails?.confirmation) {
    // Workflows feature removed - always disallow disabling standard emails
    input.metadata.disableStandardEmails.confirmation.host = false;
    input.metadata.disableStandardEmails.confirmation.attendee = false;
  }

  const apps = eventTypeAppMetadataOptionalSchema.parse(input.metadata?.apps);
  for (const appKey in apps) {
    const app = apps[appKey as keyof typeof appDataSchemas] as
      | { enabled?: boolean; price?: number; currency?: string }
      | undefined;
    // There should only be one enabled payment app in the metadata
    if (app?.enabled && app.price && app.currency) {
      data.price = app.price;
      data.currency = app.currency;
      break;
    }
  }
  // Handle multiple private links using the service
  const privateLinksRepo = HashedLinkRepository.create();
  const connectedLinks = await privateLinksRepo.findLinksByEventTypeId(input.id);
  const connectedMultiplePrivateLinks = connectedLinks.map((link) => link.link);

  const privateLinksService = new HashedLinkService();
  await privateLinksService.handleMultiplePrivateLinks({
    eventTypeId: input.id,
    multiplePrivateLinks,
    connectedMultiplePrivateLinks,
  });

  if (assignAllTeamMembers !== undefined) {
    data.assignAllTeamMembers = assignAllTeamMembers;
  }

  // Validate the secondary email
  if (secondaryEmailId) {
    const secondaryEmail = await ctx.prisma.secondaryEmail.findUnique({
      where: {
        id: secondaryEmailId,
        userId: ctx.user.id,
      },
    });
    // Make sure the secondary email id belongs to the current user and its a verified one
    if (secondaryEmail?.emailVerified) {
      data.secondaryEmail = {
        connect: {
          id: secondaryEmailId,
        },
      };
      // Delete the data if the user selected his original email to send the events to, which means the value coming will be -1
    } else if (secondaryEmailId === -1) {
      data.secondaryEmail = {
        disconnect: true,
      };
    }
  }

  if (calVideoSettings) {
    await CalVideoSettingsRepository.createOrUpdateCalVideoSettings({
      eventTypeId: id,
      calVideoSettings,
    });
  }

  const parsedEventTypeLocations = eventTypeLocations.safeParse(eventType.locations ?? []);

  const isCalVideoLocationActive = locations
    ? locations.some((location) => location.type === DailyLocationType)
    : parsedEventTypeLocations.success &&
      parsedEventTypeLocations.data?.some((location) => location.type === DailyLocationType);

  if (eventType.calVideoSettings && !isCalVideoLocationActive) {
    await CalVideoSettingsRepository.deleteCalVideoSettings(id);
  }

  // Logic for updating `fieldTranslations`
  // user has no translations OR user is changing the field
  const hasNoDescriptionTranslations =
    eventType.fieldTranslations.filter((trans) => trans.field === EventTypeAutoTranslatedField.DESCRIPTION)
      .length === 0;
  const description = newDescription ?? (hasNoDescriptionTranslations ? eventType.description : undefined);
  const hasNoTitleTranslations =
    eventType.fieldTranslations.filter((trans) => trans.field === EventTypeAutoTranslatedField.TITLE)
      .length === 0;
  const title = newTitle ?? (hasNoTitleTranslations ? eventType.title : undefined);

  if (ctx.user.organizationId && autoTranslateDescriptionEnabled && (title || description)) {
    await tasker.create("translateEventTypeData", {
      eventTypeId: id,
      description,
      title,
      userLocale: ctx.user.locale,
      userId: ctx.user.id,
    });
  }

  const updatedEventTypeSelect = {
    slug: true,
    schedulingType: true,
  } satisfies Prisma.EventTypeSelect;

  // Explicit type to avoid Prisma.EventTypeGetPayload conditional types leaking into .d.ts files
  type UpdatedEventTypeResult = {
    slug: string;
    schedulingType: import("@calcom/prisma/enums").SchedulingType | null;
  };

  let updatedEventType: UpdatedEventTypeResult;
  try {
    updatedEventType = await ctx.prisma.eventType.update({
      where: { id },
      data,
      select: updatedEventTypeSelect,
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError) {
      if (e.code === "P2002") {
        // instead of throwing a 500 error, catch the conflict and throw a 400 error.
        throw new TRPCError({ message: "error_event_type_url_duplicate", code: "BAD_REQUEST" });
      }
    }
    throw e;
  }

  if (hostLocationDeletions.length > 0) {
    await ctx.prisma.hostLocation.deleteMany({
      where: {
        OR: hostLocationDeletions,
      },
    });
  }

  const updatedValues = Object.entries(data).reduce<Record<string, unknown>>((acc, [key, value]) => {
    if (value !== undefined) {
      acc[key] = value;
    }
    return acc;
  }, {});

  // Determine calVideoSettings to pass to children:
  // - If calVideoSettings provided in input, sync to children
  // - If Cal Video location removed, delete from children (pass null)
  // - Otherwise, leave children's settings untouched (pass undefined)
  let calVideoSettingsForChildren: typeof calVideoSettings | null | undefined;
  if (calVideoSettings !== undefined) {
    calVideoSettingsForChildren = calVideoSettings;
  } else if (eventType.calVideoSettings && !isCalVideoLocationActive) {
    calVideoSettingsForChildren = null;
  }

  // Handling updates to children event types (managed events types)
  await updateChildrenEventTypes({
    eventTypeId: id,
    currentUserId: ctx.user.id,
    oldEventType: eventType,
    updatedEventType,
    children,
    profileId: ctx.user.profile.id,
    prisma: ctx.prisma,
    updatedValues,
    calVideoSettings: calVideoSettingsForChildren,
  });

  // Clean up empty host groups
  if (hostGroups !== undefined || hosts) {
    await ctx.prisma.hostGroup.deleteMany({
      where: {
        eventTypeId: id,
        hosts: {
          none: {},
        },
      },
    });
  }

  const res = ctx.res as NextApiResponse;
  if (typeof res?.revalidate !== "undefined") {
    try {
      await res?.revalidate(`/${ctx.user.username}/${updatedEventType.slug}`);
    } catch (e) {
      // if reach this it is because the event type page has not been created, so it is not possible to revalidate it
      logger.debug((e as Error)?.message);
    }
  }
  return { eventType };
};
