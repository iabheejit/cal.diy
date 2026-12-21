import { createContainer } from "@calcom/features/di/di";
import {
  type TeamPublicService,
  moduleLoader as teamPublicServiceModuleLoader,
} from "./TeamPublicService.module";

const teamPublicServiceContainer = createContainer();

export function getTeamPublicService(): TeamPublicService {
  teamPublicServiceModuleLoader.loadModule(teamPublicServiceContainer);
  return teamPublicServiceContainer.get<TeamPublicService>(teamPublicServiceModuleLoader.token);
}
