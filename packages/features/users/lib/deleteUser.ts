import { deleteStripeCustomer } from "@calcom/app-store/stripepayment/lib/customer";
import { prepareCredentialRevocation } from "@calcom/features/credentials/lib/revokeCredential";
import prisma from "@calcom/prisma";
import type { User } from "@calcom/prisma/client";

export async function deleteUser(user: Pick<User, "id" | "email" | "metadata">) {
  // Read before the delete, which cascades to the credentials and their selected calendars
  const credentials = await prisma.credential.findMany({
    where: { userId: user.id, type: { in: ["google_calendar", "zoho_calendar", "zoom_video"] } },
    select: { id: true, type: true, key: true, encryptedKey: true, userId: true },
  });
  const revokeTokens = await prepareCredentialRevocation(credentials);

  // If 2FA is disabled or totpCode is valid then delete the user from stripe and database
  await deleteStripeCustomer(user).catch(console.warn);
  // Remove my account
  // TODO: Move this to Repository pattern.
  await prisma.user.delete({
    where: {
      id: user.id,
    },
  });

  await revokeTokens();
}
