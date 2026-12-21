import { getServerSession } from "@calcom/features/auth/lib/getServerSession";
import { getTeamService } from "@calcom/features/teams/di/TeamService.container";
import { ErrorCode } from "@calcom/lib/errorCodes";
import { ErrorWithCode } from "@calcom/lib/errors";
import { buildLegacyRequest } from "@lib/buildLegacyCtx";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";

// Team.id is an INT4 column; a larger id would make Postgres throw instead of simply not matching.
const MAX_POSTGRES_INT = 2147483647;

/**
 * Shared permission gate for /settings/teams/[id]/*. Non-members, pending invitees,
 * organisations and sub-teams all get a 404 so the page doesn't reveal that the team exists.
 */
export async function loadTeamSettingsPage({ rawTeamId, path }: { rawTeamId: string; path: string }) {
  const session = await getServerSession({ req: buildLegacyRequest(await headers(), await cookies()) });
  if (!session?.user?.id) {
    redirect(`/auth/login?callbackUrl=${encodeURIComponent(path)}`);
  }

  const teamId = Number(rawTeamId);
  if (!Number.isInteger(teamId) || teamId <= 0 || teamId > MAX_POSTGRES_INT) notFound();

  try {
    const role = await getTeamService().getViewerRole({ teamId, userId: session.user.id });
    return { teamId, viewerId: session.user.id, role };
  } catch (error) {
    if (error instanceof ErrorWithCode && error.code === ErrorCode.NotFound) notFound();
    throw error;
  }
}
