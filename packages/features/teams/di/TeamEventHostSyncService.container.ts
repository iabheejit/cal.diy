import { createContainer } from "@calcom/features/di/di";
import {
  type TeamEventHostSyncService,
  moduleLoader as teamEventHostSyncServiceModuleLoader,
} from "./TeamEventHostSyncService.module";

const teamEventHostSyncServiceContainer = createContainer();

export function getTeamEventHostSyncService(): TeamEventHostSyncService {
  teamEventHostSyncServiceModuleLoader.loadModule(teamEventHostSyncServiceContainer);
  return teamEventHostSyncServiceContainer.get<TeamEventHostSyncService>(
    teamEventHostSyncServiceModuleLoader.token
  );
}
