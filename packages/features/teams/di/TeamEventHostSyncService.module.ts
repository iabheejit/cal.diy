import { bindModuleToClassOnToken, createModule, type ModuleLoader } from "@calcom/features/di/di";
import { moduleLoader as eventTypeRepositoryModuleLoader } from "@calcom/features/di/modules/EventType";
import { moduleLoader as hostRepositoryModuleLoader } from "@calcom/features/di/modules/Host";
import { TeamEventHostSyncService } from "@calcom/features/host/services/TeamEventHostSyncService";
import { TEAM_DI_TOKENS } from "./tokens";

const thisModule = createModule();
const token = TEAM_DI_TOKENS.TEAM_EVENT_HOST_SYNC_SERVICE;
const loadModule = bindModuleToClassOnToken({
  module: thisModule,
  moduleToken: TEAM_DI_TOKENS.TEAM_EVENT_HOST_SYNC_SERVICE_MODULE,
  token,
  classs: TeamEventHostSyncService,
  depsMap: {
    hostRepository: hostRepositoryModuleLoader,
    eventTypeRepository: eventTypeRepositoryModuleLoader,
  },
});

export const moduleLoader: ModuleLoader = { token, loadModule };

export type { TeamEventHostSyncService };
