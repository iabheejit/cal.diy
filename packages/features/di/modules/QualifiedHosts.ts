import { QualifiedHostsService } from "@calcom/features/host/services/QualifiedHostsService";
import { createModule } from "../di";
import { DI_TOKENS } from "../tokens";

export const qualifiedHostsModule = createModule();
qualifiedHostsModule.bind(DI_TOKENS.QUALIFIED_HOSTS_SERVICE).toValue(new QualifiedHostsService());
