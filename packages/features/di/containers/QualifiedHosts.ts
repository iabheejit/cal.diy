import type { QualifiedHostsService } from "@calcom/features/host/services/QualifiedHostsService";
import { createContainer } from "../di";
import { moduleLoader as qualifiedHostsModuleLoader } from "../modules/QualifiedHosts";
import { DI_TOKENS } from "../tokens";

export type { QualifiedHostsService };

const container = createContainer();
qualifiedHostsModuleLoader.loadModule(container);

export function getQualifiedHostsService(): QualifiedHostsService {
  return container.get<QualifiedHostsService>(DI_TOKENS.QUALIFIED_HOSTS_SERVICE);
}
