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
    expect(buildHost({ userId: 1, isFixed: true, existing: { priority: 4, weight: 30, scheduleId: 9 } })).toMatchObject({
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

  it("hostsForAllMembers keeps existing isFixed and defaults the rest", () => {
    const hosts = hostsForAllMembers({
      members: [
        { id: 1, name: "A", email: "a@x.com", avatar: "" },
        { id: 2, name: "B", email: "b@x.com", avatar: "" },
      ],
      existingHosts: [{ userId: 1, isFixed: false, priority: 3, weight: 10, groupId: null }],
      isFixedByDefault: true,
    });
    expect(hosts).toMatchObject([
      { userId: 1, isFixed: false, priority: 3, weight: 10 },
      { userId: 2, isFixed: true, priority: 2, weight: 100 },
    ]);
  });
});
