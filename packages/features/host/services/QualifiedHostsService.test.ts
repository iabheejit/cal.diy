import { describe, expect, it } from "vitest";
import { QualifiedHostsService } from "./QualifiedHostsService";

const user = (id: number, email = `u${id}@example.com`) => ({ id, email, credentials: [] });

describe("QualifiedHostsService", () => {
  const service = new QualifiedHostsService();

  it("splits fixed and round robin hosts", async () => {
    const result = await service.findQualifiedHostsWithDelegationCredentials({
      eventType: {
        teamId: 1,
        schedulingType: "ROUND_ROBIN",
        hosts: [
          { isFixed: true, user: user(1) },
          { isFixed: false, user: user(2) },
          { isFixed: false, user: user(3) },
        ],
      },
    });

    expect(result.fixedHosts.map((h) => h.user.id)).toEqual([1]);
    expect(result.qualifiedRRHosts.map((h) => h.user.id)).toEqual([2, 3]);
    expect(result.allFallbackRRHosts.map((h) => h.user.id)).toEqual([2, 3]);
  });

  it("treats every collective host as fixed", async () => {
    const result = await service.findQualifiedHostsWithDelegationCredentials({
      eventType: {
        teamId: 1,
        schedulingType: "COLLECTIVE",
        hosts: [
          { isFixed: false, user: user(1) },
          { isFixed: false, user: user(2) },
        ],
      },
    });

    expect(result.fixedHosts.map((h) => h.user.id)).toEqual([1, 2]);
    expect(result.qualifiedRRHosts).toEqual([]);
  });

  it("narrows round robin hosts to routedTeamMemberIds but keeps all as fallback", async () => {
    const result = await service.findQualifiedHostsWithDelegationCredentials({
      eventType: {
        teamId: 1,
        schedulingType: "ROUND_ROBIN",
        hosts: [
          { isFixed: false, user: user(2) },
          { isFixed: false, user: user(3) },
        ],
      },
      routedTeamMemberIds: [3],
    });

    expect(result.qualifiedRRHosts.map((h) => h.user.id)).toEqual([3]);
    expect(result.allFallbackRRHosts.map((h) => h.user.id)).toEqual([2, 3]);
  });

  it("ignores routedTeamMemberIds that match no host", async () => {
    const result = await service.findQualifiedHostsWithDelegationCredentials({
      eventType: { teamId: 1, schedulingType: "ROUND_ROBIN", hosts: [{ isFixed: false, user: user(2) }] },
      routedTeamMemberIds: [99],
    });

    expect(result.qualifiedRRHosts.map((h) => h.user.id)).toEqual([2]);
  });

  it("prefers the contact owner over routed members", async () => {
    const result = await service.findQualifiedHostsWithDelegationCredentials({
      eventType: {
        teamId: 1,
        schedulingType: "ROUND_ROBIN",
        hosts: [
          { isFixed: false, user: user(2, "owner@example.com") },
          { isFixed: false, user: user(3) },
        ],
      },
      contactOwnerEmail: "owner@example.com",
      routedTeamMemberIds: [3],
    });

    expect(result.qualifiedRRHosts.map((h) => h.user.id)).toEqual([2]);
  });

  it("returns no hosts for a team event with zero host rows, even when legacy users exist", async () => {
    const result = await service.findQualifiedHostsWithDelegationCredentials({
      eventType: { teamId: 1, schedulingType: "COLLECTIVE", hosts: [], users: [user(1), user(2)] },
    });

    expect(result).toEqual({ qualifiedRRHosts: [], allFallbackRRHosts: [], fixedHosts: [] });
  });

  it("treats the users of a non-team event as fixed hosts", async () => {
    const result = await service.findQualifiedHostsWithDelegationCredentials({
      eventType: { teamId: null, schedulingType: null, hosts: [], users: [user(1)] },
    });

    expect(result.fixedHosts.map((h) => h.user.id)).toEqual([1]);
    expect(result.qualifiedRRHosts).toEqual([]);
  });
});
