import { describe, expect, it } from "vitest";
import { buildHost, hostsForAllMembers, optionsToHosts } from "./assignmentHosts";

describe("assignmentHosts", () => {
  it("buildHost applies defaults and prefers existing values", () => {
    expect(buildHost({ userId: 1, isFixed: false, scheduleId: 5 })).toEqual({
      userId: 1,
      isFixed: false,
      priority: 2,
      weight: 100,
      scheduleId: 5,
      groupId: null,
    });
    expect(
      buildHost({ userId: 1, isFixed: true, existing: { priority: 4, weight: 30, scheduleId: 9 } })
    ).toMatchObject({
      priority: 4,
      weight: 30,
      scheduleId: 9,
    });
  });

  it("optionsToHosts keeps stored priority/weight for existing hosts", () => {
    const existing = [{ userId: 1, isFixed: false, priority: 4, weight: 50, groupId: null }];
    const hosts = optionsToHosts({
      options: [
        { value: "1", label: "A", avatar: "", groupId: null },
        { value: "2", label: "B", avatar: "", groupId: null, defaultScheduleId: 7 },
      ],
      isFixed: false,
      existingHosts: existing,
    });
    expect(hosts[0]).toMatchObject({ userId: 1, priority: 4, weight: 50 });
    expect(hosts[1]).toMatchObject({ userId: 2, priority: 2, weight: 100, scheduleId: 7 });
  });

  const allMembers = [
    { id: 1, name: "A", email: "a@x.com", avatar: "" },
    { id: 2, name: "B", email: "b@x.com", avatar: "" },
  ];
  const existingRoundRobinHost = { userId: 1, isFixed: false, priority: 3, weight: 10, groupId: null };

  it("hostsForAllMembers forces every host fixed for Collective while keeping priority and weight", () => {
    const hosts = hostsForAllMembers({
      members: allMembers,
      existingHosts: [existingRoundRobinHost],
      isFixedByDefault: true,
    });
    expect(hosts).toMatchObject([
      { userId: 1, isFixed: true, priority: 3, weight: 10 },
      { userId: 2, isFixed: true, priority: 2, weight: 100 },
    ]);
  });

  it("hostsForAllMembers keeps existing isFixed and defaults the rest to non-fixed for round robin", () => {
    const hosts = hostsForAllMembers({
      members: allMembers,
      existingHosts: [{ ...existingRoundRobinHost, userId: 2, isFixed: true }],
      isFixedByDefault: false,
    });
    expect(hosts).toMatchObject([
      { userId: 1, isFixed: false, priority: 2, weight: 100 },
      { userId: 2, isFixed: true, priority: 3, weight: 10 },
    ]);
  });
});
