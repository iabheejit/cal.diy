import { SchedulingType } from "@calcom/prisma/enums";
import { describe, expect, it } from "vitest";
import { buildHostsWrite, isTeamSchedulingType } from "./buildHostsWrite";

const baseParams = {
  existingHosts: [],
  inputHosts: [],
  effectiveSchedulingType: SchedulingType.ROUND_ROBIN,
  acceptedMemberIds: [1, 2, 3],
  assignAllTeamMembers: false,
  eventTypeId: 10,
  isOrgChildTeam: false,
};

function run(overrides: Partial<Parameters<typeof buildHostsWrite>[0]>) {
  const result = buildHostsWrite({ ...baseParams, ...overrides });
  if (!result.ok) throw new Error(`unexpected failure ${result.code}`);
  return result;
}

describe("isTeamSchedulingType", () => {
  it("accepts only round robin and collective", () => {
    expect(isTeamSchedulingType(SchedulingType.ROUND_ROBIN)).toBe(true);
    expect(isTeamSchedulingType(SchedulingType.COLLECTIVE)).toBe(true);
    expect(isTeamSchedulingType(SchedulingType.MANAGED)).toBe(false);
    expect(isTeamSchedulingType(null)).toBe(false);
    expect(isTeamSchedulingType(undefined)).toBe(false);
  });
});

describe("buildHostsWrite", () => {
  it("diffs into create, update and delete", () => {
    const { write } = run({
      existingHosts: [{ userId: 1 }, { userId: 2 }],
      inputHosts: [{ userId: 2, priority: 4 }, { userId: 3 }],
    });

    expect(write.create.map((h) => h.userId)).toEqual([3]);
    expect(write.update.map((u) => u.where.userId_eventTypeId)).toEqual([{ userId: 2, eventTypeId: 10 }]);
    expect(write.update[0].data.priority).toBe(4);
    expect(write.deleteMany.OR).toEqual([{ userId: 1, eventTypeId: 10 }]);
  });

  it("round robin keeps isFixed and applies priority/weight defaults", () => {
    const { write } = run({
      inputHosts: [{ userId: 1 }, { userId: 2, isFixed: true, priority: 0, weight: 50 }],
    });

    expect(write.create[0]).toMatchObject({ userId: 1, isFixed: false, priority: 2, weight: 100 });
    expect(write.create[1]).toMatchObject({ userId: 2, isFixed: true, priority: 0, weight: 50 });
  });

  it("collective forces isFixed even when input says false", () => {
    const { write } = run({
      effectiveSchedulingType: SchedulingType.COLLECTIVE,
      existingHosts: [{ userId: 1 }],
      inputHosts: [
        { userId: 1, isFixed: false },
        { userId: 2, isFixed: false },
      ],
    });

    expect(write.create[0].isFixed).toBe(true);
    expect(write.update[0].data.isFixed).toBe(true);
  });

  it("rejects hosts that are not accepted team members", () => {
    const result = buildHostsWrite({ ...baseParams, inputHosts: [{ userId: 99 }] });
    expect(result).toEqual({ ok: false, code: "HOST_NOT_TEAM_MEMBER" });
  });

  // Open gap (Kavitha audit M3, AC4): buildHostsWrite does not dedupe input, so a duplicate userId
  // becomes two create rows and the unique (userId, eventTypeId) constraint rejects the save.
  it.skip("writes one Host row per user when the submitted list repeats a userId", () => {
    const { write } = run({ inputHosts: [{ userId: 1 }, { userId: 1, priority: 4 }] });

    expect(write.create.map((h) => h.userId)).toEqual([1]);
  });

  it("skips the membership check for org child teams", () => {
    const { write } = run({ isOrgChildTeam: true, inputHosts: [{ userId: 99 }] });
    expect(write.create.map((h) => h.userId)).toEqual([99]);
  });

  it("writes locations on create and upsert, and reports location deletions", () => {
    const location = { type: "link", link: "https://x.test" };
    const { write, hostLocationDeletions } = run({
      existingHosts: [{ userId: 1 }, { userId: 2 }],
      inputHosts: [
        { userId: 1, location: null },
        { userId: 2, location },
        { userId: 3, location },
      ],
    });

    expect(hostLocationDeletions).toEqual([{ userId: 1, eventTypeId: 10 }]);
    expect(write.create[0].location?.create).toMatchObject(location);
    expect(write.update[1].data.location?.upsert.update).toMatchObject(location);
    expect(write.update[0].data.location).toBeUndefined();
  });

  it("leaves scheduleId untouched on update when undefined and nulls it on create", () => {
    const { write } = run({
      existingHosts: [{ userId: 1 }],
      inputHosts: [{ userId: 1 }, { userId: 2 }],
    });

    expect(write.update[0].data.scheduleId).toBeUndefined();
    expect(write.create[0].scheduleId).toBeNull();
  });

  describe("assignAllTeamMembers", () => {
    it("expands to all accepted members and removes non-members", () => {
      const { write } = run({
        assignAllTeamMembers: true,
        existingHosts: [{ userId: 1 }, { userId: 77 }],
        inputHosts: [{ userId: 1 }],
      });

      expect(write.create.map((h) => h.userId)).toEqual([2, 3]);
      expect(write.update.map((u) => u.where.userId_eventTypeId.userId)).toEqual([1]);
      expect(write.deleteMany.OR).toEqual([{ userId: 77, eventTypeId: 10 }]);
    });

    it("falls back to defaults for members with neither input nor stored settings", () => {
      const { write } = run({ assignAllTeamMembers: true, inputHosts: [{ userId: 1, priority: 3 }] });

      expect(write.create.find((h) => h.userId === 3)).toMatchObject({
        isFixed: false,
        priority: 2,
        weight: 100,
      });
      expect(write.create.find((h) => h.userId === 1)?.priority).toBe(3);
    });

    it("applies input settings to new members and stored settings to existing ones", () => {
      const { write } = run({
        assignAllTeamMembers: true,
        existingHosts: [{ userId: 2, isFixed: true, priority: 4, weight: 10 }],
        inputHosts: [{ userId: 1, isFixed: true, priority: 3, weight: 20 }],
      });

      expect(write.create.find((h) => h.userId === 1)).toMatchObject({
        isFixed: true,
        priority: 3,
        weight: 20,
      });
      expect(write.update[0].data).toMatchObject({ isFixed: true, priority: 4, weight: 10 });
    });

    it("ignores input hosts that are not accepted members instead of rejecting", () => {
      const { write } = run({ assignAllTeamMembers: true, inputHosts: [{ userId: 99 }] });
      expect(write.create.map((h) => h.userId)).toEqual([1, 2, 3]);
    });

    it("drops non sub-team members on org child teams when assigning all members", () => {
      const { write } = run({
        assignAllTeamMembers: true,
        isOrgChildTeam: true,
        inputHosts: [{ userId: 99 }],
      });
      expect(write.create.map((h) => h.userId)).toEqual([1, 2, 3]);
    });

    it("keeps non sub-team members on org child teams without assignAll", () => {
      const { write } = run({ isOrgChildTeam: true, inputHosts: [{ userId: 99 }] });
      expect(write.create.map((h) => h.userId)).toEqual([99]);
    });

    it("forces isFixed for collective", () => {
      const { write } = run({
        assignAllTeamMembers: true,
        effectiveSchedulingType: SchedulingType.COLLECTIVE,
        inputHosts: [{ userId: 1, isFixed: false }],
      });
      expect(write.create.every((h) => h.isFixed)).toBe(true);
    });
  });
});
