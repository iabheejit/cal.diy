import { QualifiedHostsService } from "@calcom/features/host/services/QualifiedHostsService";
import { bindModuleToClassOnToken, createModule, type ModuleLoader } from "../di";
import { DI_TOKENS } from "../tokens";

const thisModule = createModule();
const token = DI_TOKENS.QUALIFIED_HOSTS_SERVICE;
const loadModule = bindModuleToClassOnToken({
  module: thisModule,
  moduleToken: DI_TOKENS.QUALIFIED_HOSTS_SERVICE_MODULE,
  token,
  classs: QualifiedHostsService,
});

export const moduleLoader: ModuleLoader = { token, loadModule };
