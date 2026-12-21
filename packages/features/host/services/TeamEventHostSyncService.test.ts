import { SchedulingType } from "@calcom/prisma/enums";
import { describe, expect, it, vi } from "vitest";
import { TeamEventHostSyncService } from "./TeamEventHostSyncService";

function setup(eventTypes: { id: number; schedulingType: SchedulingType | null }[]) {
  const hostRepository = {
    createManyIgnoringExisting: vi.fn(async () => ({ count: eventTypes.length })),
  };
  const eventTypeRepository = {
    findAssignAllEventTypesByTeamId: vi.fn(async () => eventTypes),
  };
  return {
    hostRepository,
    eventTypeRepository,
    service: new TeamEventHostSyncService({ hostRepository, eventTypeRepository }),
  };
}

describe("TeamEventHostSyncService", () => {
  it("creates hosts with fixed flag only for collective event types", async () => {
    const { service, hostRepository, eventTypeRepository } = setup([
      { id: 1, schedulingType: SchedulingType.ROUND_ROBIN },
      { id: 2, schedulingType: SchedulingType.COLLECTIVE },
    ]);

    await service.addAcceptedMemberToAssignAllEventTypes({ teamId: 10, userId: 7 });

    expect(eventTypeRepository.findAssignAllEventTypesByTeamId).toHaveBeenCalledWith({ teamId: 10 });
    expect(hostRepository.createManyIgnoringExisting).toHaveBeenCalledWith([
      { userId: 7, eventTypeId: 1, isFixed: false, priority: 2, weight: 100 },
      { userId: 7, eventTypeId: 2, isFixed: true, priority: 2, weight: 100 },
    ]);
  });

  it("writes nothing when the team has no assign-all event types", async () => {
    const { service, hostRepository } = setup([]);
    await service.addAcceptedMemberToAssignAllEventTypes({ teamId: 10, userId: 7 });
    expect(hostRepository.createManyIgnoringExisting).not.toHaveBeenCalled();
  });
});
