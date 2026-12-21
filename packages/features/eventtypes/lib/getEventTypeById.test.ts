import type { PrismaClient } from "@calcom/prisma";
import { MembershipRole } from "@calcom/prisma/enums";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getEventTypeById } from "./getEventTypeById";

const rawEventTypeRef = vi.hoisted(() => ({ current: null as unknown }));

vi.mock("@calcom/features/eventtypes/repositories/eventTypeRepository", () => ({
  EventTypeRepository: class {
    findById = async () => rawEventTypeRef.current;
    findByIdForOrgAdmin = async () => null;
  },
}));

vi.mock("@calcom/features/users/repositories/UserRepository", () => ({
  UserRepository: class {
    enrichUserWithItsProfile = async ({ user }: { user: { id: number } }) => ({
      ...user,
      profile: { id: user.id * 100 },
    });
  },
}));

vi.mock("@calcom/app-store/server", () => ({ getLocationGroupedOptions: async () => [] }));
vi.mock("@calcom/i18n/server", () => ({ getTranslation: async () => (key: string) => key }));

const VIEWER_ID = 1;

const makeUser = (id: number) => ({
  id,
  name: `user${id}`,
  email: `user${id}@example.com`,
  username: `user${id}`,
  avatarUrl: null,
  locale: "en",
  defaultScheduleId: null,
  isPlatformManaged: false,
  timeZone: "UTC",
  eventTypes: [],
});

const makeRawEventType = ({ team, viewerRole }: { team: boolean; viewerRole?: MembershipRole }) => ({
  id: 5,
  title: "Event",
  slug: "event",
  teamId: team ? 10 : null,
  schedulingType: null,
  metadata: {},
  locations: [],
  customInputs: [],
  bookingFields: [],
  recurringEvent: null,
  bookingLimits: null,
  durationLimits: null,
  eventTypeColor: null,
  schedule: null,
  restrictionScheduleId: null,
  restrictionSchedule: null,
  instantMeetingSchedule: null,
  useBookerTimezone: false,
  owner: team ? null : makeUser(VIEWER_ID),
  parent: null,
  periodStartDate: null,
  periodEndDate: null,
  destinationCalendar: { id: 1 },
  children: [],
  users: team ? [] : [makeUser(VIEWER_ID)],
  team: team
    ? {
        id: 10,
        parentId: null,
        members: [
          // Another OWNER comes first so the role must come from the viewer's own row, not members[0].
          { role: MembershipRole.OWNER, accepted: true, user: makeUser(2) },
          { role: viewerRole, accepted: true, user: makeUser(VIEWER_ID) },
        ],
      }
    : null,
  webhooks: [
    { id: "w1", secret: "whsec_one" },
    { id: "w2", secret: "whsec_two" },
  ],
});

const prisma = {} as PrismaClient;

const fetchSecrets = async () => {
  const { eventType } = await getEventTypeById({
    eventTypeId: 5,
    userId: VIEWER_ID,
    prisma,
    isUserOrganizationAdmin: false,
    currentOrganizationId: null,
  });
  return eventType.webhooks.map((webhook) => webhook.secret);
};

describe("getEventTypeById webhook secret masking", () => {
  beforeEach(() => {
    rawEventTypeRef.current = null;
  });

  it("hides secrets from a plain team member", async () => {
    rawEventTypeRef.current = makeRawEventType({ team: true, viewerRole: MembershipRole.MEMBER });
    expect(await fetchSecrets()).toEqual([null, null]);
  });

  it.each([MembershipRole.ADMIN, MembershipRole.OWNER])("keeps secrets for a team %s", async (role) => {
    rawEventTypeRef.current = makeRawEventType({ team: true, viewerRole: role });
    expect(await fetchSecrets()).toEqual(["whsec_one", "whsec_two"]);
  });

  it("keeps secrets for the owner of a personal event type", async () => {
    rawEventTypeRef.current = makeRawEventType({ team: false });
    expect(await fetchSecrets()).toEqual(["whsec_one", "whsec_two"]);
  });
});
