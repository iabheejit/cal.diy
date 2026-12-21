import { bindModuleToClassOnToken, createModule, type ModuleLoader } from "@calcom/features/di/di";
import { moduleLoader as userRepositoryModuleLoader } from "@calcom/features/di/modules/User";
import { TeamService } from "@calcom/features/teams/services/TeamService";
import { moduleLoader as membershipRepositoryModuleLoader } from "@calcom/features/users/di/MembershipRepository.module";
import { moduleLoader as teamEventHostSyncServiceModuleLoader } from "./TeamEventHostSyncService.module";
import { moduleLoader as teamInviteNotifierModuleLoader } from "./TeamInviteNotifier.module";
import { moduleLoader as teamInviteTokenRepositoryModuleLoader } from "./TeamInviteTokenRepository.module";
import { moduleLoader as teamLogoRepositoryModuleLoader } from "./TeamLogoRepository.module";
import { moduleLoader as teamRepositoryModuleLoader } from "./TeamRepository.module";
import { TEAM_DI_TOKENS } from "./tokens";

const thisModule = createModule();
const token = TEAM_DI_TOKENS.TEAM_SERVICE;
const loadModule = bindModuleToClassOnToken({
  module: thisModule,
  moduleToken: TEAM_DI_TOKENS.TEAM_SERVICE_MODULE,
  token,
  classs: TeamService,
  depsMap: {
    teamRepository: teamRepositoryModuleLoader,
    teamLogoRepository: teamLogoRepositoryModuleLoader,
    membershipRepository: membershipRepositoryModuleLoader,
    userRepository: userRepositoryModuleLoader,
    inviteTokenRepository: teamInviteTokenRepositoryModuleLoader,
    inviteNotifier: teamInviteNotifierModuleLoader,
    hostSyncService: teamEventHostSyncServiceModuleLoader,
  },
});

export const moduleLoader: ModuleLoader = { token, loadModule };

export type { TeamService };
