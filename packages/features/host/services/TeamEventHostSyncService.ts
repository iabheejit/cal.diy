import type { HostRepository } from "@calcom/features/host/repositories/HostRepository";
import { SchedulingType } from "@calcom/prisma/enums";

export interface ITeamEventHostSyncServiceDeps {
  hostRepository: Pick<HostRepository, "findAssignAllEventTypesByTeamId" | "createManyIgnoringExisting">;
}

const DEFAULT_PRIORITY = 2;
const DEFAULT_WEIGHT = 100;

export class TeamEventHostSyncService {
  constructor(private readonly deps: ITeamEventHostSyncServiceDeps) {}

  // Event types with assignAllTeamMembers never get an explicit host write when someone joins later,
  // so the new member would silently be missing from round-robin and collective bookings.
  async addAcceptedMemberToAssignAllEventTypes({ teamId, userId }: { teamId: number; userId: number }) {
    const eventTypes = await this.deps.hostRepository.findAssignAllEventTypesByTeamId({ teamId });
    if (eventTypes.length === 0) return;

    await this.deps.hostRepository.createManyIgnoringExisting(
      eventTypes.map(({ id, schedulingType }) => ({
        userId,
        eventTypeId: id,
        isFixed: schedulingType === SchedulingType.COLLECTIVE,
        priority: DEFAULT_PRIORITY,
        weight: DEFAULT_WEIGHT,
      }))
    );
  }
}
