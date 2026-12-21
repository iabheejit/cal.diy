import { getServerSession } from "@calcom/features/auth/lib/getServerSession";
import { getTeamPermissionService } from "@calcom/features/teams/di/TeamPermissionService.container";
import { eventTypesRouter } from "@calcom/trpc/server/routers/viewer/eventTypes/_router";
import { EventTypeWebWrapper } from "@calcom/web/modules/event-types/components/EventTypeWebWrapper";
import { buildLegacyRequest } from "@lib/buildLegacyCtx";
import { TRPCError } from "@trpc/server";
import { createRouterCaller, getTRPCContext } from "app/_trpc/context";
import type { PageProps, ReadonlyHeaders, ReadonlyRequestCookies } from "app/_types";
import { _generateMetadata } from "app/_utils";
import { unstable_cache } from "next/cache";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";

const querySchema = z.object({
  type: z
    .string()
    .refine((val) => !Number.isNaN(Number(val)), {
      message: "event-type id must be a string that can be cast to a number",
    })
    .transform((val) => Number(val)),
});

export const generateMetadata = async () => {
  return await _generateMetadata(
    (t) => `${t("event_type")}`,
    () => "",
    undefined,
    undefined,
    "/event-types"
  );
};

// The cache key is built from JSON.stringify(args), and Headers/cookies serialise to {}, so the
// viewer id must be an explicit argument: the result depends on the viewer's permissions.
const getCachedEventType = unstable_cache(
  async (
    eventTypeId: number,
    _viewerId: number,
    headers: ReadonlyHeaders,
    cookies: ReadonlyRequestCookies
  ) => {
    const caller = await createRouterCaller(eventTypesRouter, await getTRPCContext(headers, cookies));
    return await caller.get({ id: eventTypeId });
  },
  ["viewer.eventTypes.get"],
  { revalidate: 3600 } // Cache for 1 hour
);

const NO_ACCESS_CODES = ["NOT_FOUND", "FORBIDDEN"];

const ServerPage = async ({ params }: PageProps) => {
  const session = await getServerSession({ req: buildLegacyRequest(await headers(), await cookies()) });
  if (!session?.user?.id) {
    return redirect("/auth/login");
  }

  const parsed = querySchema.safeParse(await params);
  if (!parsed.success) {
    return notFound();
  }
  const eventTypeId = parsed.data.type;
  const _headers = await headers();
  const _cookies = await cookies();

  let data: Awaited<ReturnType<typeof getCachedEventType>>;
  try {
    data = await getCachedEventType(eventTypeId, session.user.id, _headers, _cookies);
  } catch (error) {
    // unstable_cache may re-serialise the error, so match on the code rather than the class alone
    const code = error instanceof TRPCError ? error.code : (error as { code?: unknown } | null)?.code;
    if (typeof code === "string" && NO_ACCESS_CODES.includes(code)) {
      return notFound();
    }
    throw error;
  }
  if (!data?.eventType) {
    return notFound();
  }

  const teamId = data.eventType.teamId;
  if (!teamId) {
    const isOwner = data.eventType.users.some((user: { id: number }) => user.id === session.user.id);
    if (!isOwner) {
      return notFound();
    }
    const permissions = {
      eventTypes: { canRead: true, canCreate: true, canUpdate: true, canDelete: true },
    };
    return <EventTypeWebWrapper data={data} id={eventTypeId} permissions={permissions} />;
  }

  const permissionService = getTeamPermissionService();
  const check = (permission: string) =>
    permissionService.checkPermission({ userId: session.user.id, teamId, permission });
  const [canRead, canCreate, canUpdate, canDelete] = await Promise.all([
    check("eventType.read"),
    check("eventType.create"),
    check("eventType.update"),
    check("eventType.delete"),
  ]);
  if (!canRead) {
    return notFound();
  }

  const permissions = { eventTypes: { canRead, canCreate, canUpdate, canDelete } };

  return <EventTypeWebWrapper data={data} id={eventTypeId} permissions={permissions} />;
};

export default ServerPage;
