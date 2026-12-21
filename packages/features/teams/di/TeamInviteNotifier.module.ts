import { type Container, createModule, type ModuleLoader } from "@calcom/features/di/di";
import { EmailTeamInviteNotifier } from "@calcom/features/teams/lib/EmailTeamInviteNotifier";
import { TEAM_DI_TOKENS } from "./tokens";

const thisModule = createModule();
const token = TEAM_DI_TOKENS.TEAM_INVITE_NOTIFIER;
thisModule.bind(token).toClass(EmailTeamInviteNotifier);

export const moduleLoader: ModuleLoader = {
  token,
  loadModule: (container: Container) => {
    container.load(TEAM_DI_TOKENS.TEAM_INVITE_NOTIFIER_MODULE, thisModule);
  },
};
