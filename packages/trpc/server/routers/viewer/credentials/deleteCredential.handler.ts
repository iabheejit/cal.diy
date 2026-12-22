import { throwIfNotHaveAdminAccessToTeam } from "@calcom/app-store/_utils/throwIfNotHaveAdminAccessToTeam";
import handleDeleteCredential from "@calcom/features/credentials/handleDeleteCredential";
import { HttpError } from "@calcom/lib/http-error";
import type { TrpcSessionUser } from "@calcom/trpc/server/types";
import { TRPCError } from "@trpc/server";
import type { TDeleteCredentialInputSchema } from "./deleteCredential.schema";

type DeleteCredentialOptions = {
  ctx: {
    user: NonNullable<TrpcSessionUser>;
  };
  input: TDeleteCredentialInputSchema;
};

export const deleteCredentialHandler = async ({ ctx, input }: DeleteCredentialOptions) => {
  const { user } = ctx;
  const { id, teamId } = input;

  if (teamId) {
    try {
      await throwIfNotHaveAdminAccessToTeam({ teamId, userId: user.id });
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      throw new TRPCError({ code: "FORBIDDEN", message: error.message });
    }
  }

  await handleDeleteCredential({ userId: user.id, userMetadata: user.metadata, credentialId: id, teamId });
};
