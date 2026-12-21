import { bindModuleToClassOnToken, createModule, type ModuleLoader } from "@calcom/features/di/di";
import { TeamPublicService } from "@calcom/features/teams/services/TeamPublicService";
import { moduleLoader as membershipRepositoryModuleLoader } from "@calcom/features/users/di/MembershipRepository.module";
import { moduleLoader as teamRepositoryModuleLoader } from "./TeamRepository.module";
import { TEAM_DI_TOKENS } from "./tokens";

const thisModule = createModule();
const token = TEAM_DI_TOKENS.TEAM_PUBLIC_SERVICE;
const loadModule = bindModuleToClassOnToken({
  module: thisModule,
  moduleToken: TEAM_DI_TOKENS.TEAM_PUBLIC_SERVICE_MODULE,
  token,
  classs: TeamPublicService,
  depsMap: {
    teamRepository: teamRepositoryModuleLoader,
    membershipRepository: membershipRepositoryModuleLoader,
  },
});

export const moduleLoader: ModuleLoader = { token, loadModule };

export type { TeamPublicService };
