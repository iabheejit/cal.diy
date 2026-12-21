import { bindModuleToClassOnToken, createModule, type ModuleLoader } from "@calcom/features/di/di";
import { moduleLoader as prismaModuleLoader } from "@calcom/features/di/modules/Prisma";
import { TeamRepository } from "@calcom/features/teams/repositories/TeamRepository";
import { TEAM_DI_TOKENS } from "./tokens";

const thisModule = createModule();
const token = TEAM_DI_TOKENS.TEAM_REPOSITORY;
const loadModule = bindModuleToClassOnToken({
  module: thisModule,
  moduleToken: TEAM_DI_TOKENS.TEAM_REPOSITORY_MODULE,
  token,
  classs: TeamRepository,
  dep: prismaModuleLoader,
});

export const moduleLoader: ModuleLoader = { token, loadModule };
