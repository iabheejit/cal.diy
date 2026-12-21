import { bindModuleToClassOnToken, createModule, type ModuleLoader } from "@calcom/features/di/di";
import { moduleLoader as prismaModuleLoader } from "@calcom/features/di/modules/Prisma";
import { TeamLogoRepository } from "@calcom/features/teams/repositories/TeamLogoRepository";
import { TEAM_DI_TOKENS } from "./tokens";

const thisModule = createModule();
const token = TEAM_DI_TOKENS.TEAM_LOGO_REPOSITORY;
const loadModule = bindModuleToClassOnToken({
  module: thisModule,
  moduleToken: TEAM_DI_TOKENS.TEAM_LOGO_REPOSITORY_MODULE,
  token,
  classs: TeamLogoRepository,
  dep: prismaModuleLoader,
});

export const moduleLoader: ModuleLoader = { token, loadModule };
