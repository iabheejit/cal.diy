import type { MembershipRepository } from "@calcom/features/membership/repositories/MembershipRepository";
import { MembershipRole } from "@calcom/prisma/enums";
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ITeamInviteNotifier } from "../lib/TeamInviteNotifier";
import type { TeamInviteTokenRepository } from "../repositories/TeamInviteTokenRepository";
import type { TeamLogoRepository } from "../repositories/TeamLogoRepository";
import type { TeamDto, TeamRepository } from "../repositories/TeamRepository";
import { type ITeamServiceDeps, TeamService } from "./TeamService";

vi.mock("@calcom/lib/constants", () => ({ WEBAPP_URL: "https://cal.test", IS_PRODUCTION: false }));
const logError = vi.hoisted(() => vi.fn());
vi.mock("@calcom/lib/logger", () => ({
  default: { getSubLogger: () => ({ error: logError, warn: vi.fn(), info: vi.fn(), debug: vi.fn() }) },
}));

type FakeMembership = {
  id?: number;
  teamId: number;
  userId: number;
  role: MembershipRole;
  accepted: boolean;
};
type FakeUser = { id: number; email: string; locale: string | null };

const OWNER = 1;
const ADMIN = 2;
const MEMBER = 3;
const OUTSIDER = 4;
const SECOND_OWNER = 5;
const TEAM_ID = 10;
const LOGO_KEY = "123e4567-e89b-12d3-a456-426614174000";

function makeTeam(overrides: Partial<TeamDto> = {}): TeamDto {
  return {
    id: TEAM_ID,
    name: "Acme",
    slug: "acme",
    bio: null,
    logoUrl: null,
    brandColor: null,
    darkBrandColor: null,
    theme: null,
    timeZone: "Europe/London",
    weekStart: "Sunday",
    timeFormat: null,
    isPrivate: false,
    hideBookATeamMember: false,
    createdAt: new Date("2026-01-01"),
    ...overrides,
  };
}

function setup() {
  const memberships: FakeMembership[] = [
    { teamId: TEAM_ID, userId: OWNER, role: MembershipRole.OWNER, accepted: true },
    { teamId: TEAM_ID, userId: ADMIN, role: MembershipRole.ADMIN, accepted: true },
    { teamId: TEAM_ID, userId: MEMBER, role: MembershipRole.MEMBER, accepted: true },
  ];
  const users: FakeUser[] = [{ id: OUTSIDER, email: "outsider@example.com", locale: "fr" }];
  let lastId = 100;
  const tokens: {
    id: number;
    identifier: string;
    token: string;
    teamId: number;
    expires: Date;
    expiresInDays?: number;
  }[] = [];
  const takenSlugs = new Set(["acme"]);

  const find = (teamId: number, userId: number) =>
    memberships.find((m) => m.teamId === teamId && m.userId === userId);

  const membershipRepository = {
    findUniqueByUserIdAndTeamId: vi.fn(async ({ teamId, userId }: { teamId: number; userId: number }) => {
      const m = find(teamId, userId);
      return m ? { ...m, id: m.id ?? userId, customRoleId: null, createdAt: null, updatedAt: null } : null;
    }),
    findByTeamIdIncludeUser: vi.fn(async ({ teamId }: { teamId: number }) =>
      memberships
        .filter((m) => m.teamId === teamId)
        .map((m) => ({
          role: m.role,
          accepted: m.accepted,
          user: {
            id: m.userId,
            name: `User ${m.userId}`,
            username: `user${m.userId}`,
            email: `user${m.userId}@example.com`,
            avatarUrl: null,
          },
        }))
    ),
    createOne: vi.fn(async (data: FakeMembership) => {
      const row = { ...data, id: ++lastId };
      memberships.push(row);
      return row;
    }),
    deletePendingById: vi.fn(async ({ id }: { id: number }) => {
      const index = memberships.findIndex((m) => m.id === id && !m.accepted);
      if (index >= 0) memberships.splice(index, 1);
    }),
    updateRole: vi.fn(async ({ teamId, userId, role }: FakeMembership) => {
      const m = find(teamId, userId);
      if (m) m.role = role;
      return m;
    }),
    markAccepted: vi.fn(async ({ teamId, userId }: { teamId: number; userId: number }) => {
      const m = find(teamId, userId);
      if (m) m.accepted = true;
      return m;
    }),
    deleteByUserIdAndTeamId: vi.fn(async ({ teamId, userId }: { teamId: number; userId: number }) => {
      const index = memberships.findIndex((m) => m.teamId === teamId && m.userId === userId);
      if (index >= 0) memberships.splice(index, 1);
    }),
    countAcceptedByTeamIdAndRole: vi.fn(
      async ({ teamId, role }: { teamId: number; role: MembershipRole }) =>
        memberships.filter((m) => m.teamId === teamId && m.role === role && m.accepted).length
    ),
  };

  const teamRepository = {
    findById: vi.fn(async ({ id }: { id: number }) => (id === TEAM_ID ? makeTeam() : null)),
    isSlugTaken: vi.fn(async ({ slug }: { slug: string }) => takenSlugs.has(slug)),
    findAllByUserIdIncludeMembership: vi.fn(async ({ userId }: { userId: number }) =>
      memberships
        .filter((m) => m.userId === userId)
        .map((m) => ({ ...makeTeam({ id: m.teamId }), role: m.role, accepted: m.accepted }))
    ),
    createWithOwner: vi.fn(async ({ name, slug }: { name: string; slug: string }) =>
      makeTeam({ id: 99, name, slug })
    ),
    update: vi.fn(async ({ data }: { data: Partial<TeamDto> }) => makeTeam(data)),
    delete: vi.fn(async () => undefined),
  };

  const teamLogoRepository = {
    replaceByTeamId: vi.fn(async (_args: { teamId: number; data: string }) =>
      makeTeam({ logoUrl: `/api/avatar/${LOGO_KEY}.png` })
    ),
    deleteByTeamId: vi.fn(async (_args: { teamId: number }) => undefined),
  };

  const inviteTokenRepository = {
    create: vi.fn(
      async (data: {
        identifier: string;
        token: string;
        teamId: number;
        expires: Date;
        expiresInDays: number;
      }) => {
        const row = { ...data, id: ++lastId };
        tokens.push(row);
        return row;
      }
    ),
    findAllByTeamId: vi.fn(async ({ teamId }: { teamId: number }) =>
      tokens
        .filter((t) => t.teamId === teamId && t.expires.getTime() > Date.now())
        .sort((a, b) => b.id - a.id)
    ),
    deleteById: vi.fn(async ({ id }: { id: number }) => {
      const index = tokens.findIndex((t) => t.id === id);
      if (index >= 0) tokens.splice(index, 1);
    }),
    deleteByIdentifierAndTeamIdOlderThanId: vi.fn(
      async ({ identifier, teamId, id }: { identifier: string; teamId: number; id: number }) => {
        for (let i = tokens.length - 1; i >= 0; i--) {
          const t = tokens[i];
          if (t.identifier === identifier && t.teamId === teamId && t.id < id) tokens.splice(i, 1);
        }
      }
    ),
    deleteByIdentifierAndTeamId: vi.fn(
      async ({ identifier, teamId }: { identifier: string; teamId: number }) => {
        for (let i = tokens.length - 1; i >= 0; i--) {
          if (tokens[i].identifier === identifier && tokens[i].teamId === teamId) tokens.splice(i, 1);
        }
      }
    ),
  };

  const inviteNotifier: ITeamInviteNotifier = { sendInvite: vi.fn(async () => undefined) };

  const hostSyncService = { addAcceptedMemberToAssignAllEventTypes: vi.fn(async () => undefined) };

  const deps: ITeamServiceDeps = {
    teamRepository: teamRepository as unknown as TeamRepository,
    teamLogoRepository: teamLogoRepository as unknown as TeamLogoRepository,
    membershipRepository: membershipRepository as unknown as MembershipRepository,
    userRepository: {
      findByEmail: vi.fn(async ({ email }: { email: string }) => {
        const user = users.find((u) => u.email === email);
        return (user ?? null) as unknown as Awaited<
          ReturnType<ITeamServiceDeps["userRepository"]["findByEmail"]>
        >;
      }),
    },
    inviteTokenRepository: inviteTokenRepository as unknown as TeamInviteTokenRepository,
    inviteNotifier,
    hostSyncService,
  };

  return {
    service: new TeamService(deps),
    memberships,
    tokens,
    find,
    teamRepository,
    teamLogoRepository,
    membershipRepository,
    inviteTokenRepository,
    inviteNotifier,
    hostSyncService,
  };
}

describe("TeamService", () => {
  let ctx: ReturnType<typeof setup>;

  beforeEach(() => {
    ctx = setup();
  });

  describe("create", () => {
    it("slugifies the name and makes the creator the owner", async () => {
      await ctx.service.create({ userId: OUTSIDER, name: "  My New Team " });
      expect(ctx.teamRepository.createWithOwner).toHaveBeenCalledWith({
        name: "My New Team",
        slug: "my-new-team",
        bio: undefined,
        ownerId: OUTSIDER,
      });
    });

    it("rejects a slug that is already taken", async () => {
      await expect(ctx.service.create({ userId: OUTSIDER, name: "Acme" })).rejects.toThrow("slug_taken");
    });
  });

  describe("uploadLogo", () => {
    const STORED_PATH = `/api/avatar/${LOGO_KEY}.png`;
    const image = { create: { width: 4, height: 4, channels: 3 as const, background: "#ff0000" } };
    const png = () => sharp(image).png().toBuffer();
    const jpeg = () => sharp(image).jpeg().toBuffer();
    const webp = () => sharp(image).webp().toBuffer();
    const toDataUrl = (bytes: Buffer, mime = "image/png") =>
      `data:${mime};base64,${bytes.toString("base64")}`;
    const storedData = () => ctx.teamLogoRepository.replaceByTeamId.mock.calls[0][0].data;
    const storedBytes = () => Buffer.from(storedData().replace("data:image/png;base64,", ""), "base64");

    it("stores the image and saves the returned path as logoUrl for an admin", async () => {
      const team = await ctx.service.uploadLogo({
        teamId: TEAM_ID,
        userId: ADMIN,
        logo: toDataUrl(await png()),
      });
      expect(team.logoUrl).toBe(STORED_PATH);
      expect(ctx.teamLogoRepository.replaceByTeamId).toHaveBeenCalledWith({
        teamId: TEAM_ID,
        data: expect.stringMatching(/^data:image\/png;base64,/),
      });
      expect(ctx.teamRepository.update).not.toHaveBeenCalled();
    });

    it("lets an owner upload", async () => {
      await ctx.service.uploadLogo({ teamId: TEAM_ID, userId: OWNER, logo: toDataUrl(await png()) });
      expect(ctx.teamLogoRepository.replaceByTeamId).toHaveBeenCalledTimes(1);
    });

    it("rejects a member and stores nothing", async () => {
      await expect(
        ctx.service.uploadLogo({ teamId: TEAM_ID, userId: MEMBER, logo: toDataUrl(await png()) })
      ).rejects.toMatchObject({ code: "forbidden_error" });
      expect(ctx.teamLogoRepository.replaceByTeamId).not.toHaveBeenCalled();
      expect(ctx.teamRepository.update).not.toHaveBeenCalled();
    });

    it("does not reveal the team to an outsider", async () => {
      await expect(
        ctx.service.uploadLogo({ teamId: TEAM_ID, userId: OUTSIDER, logo: toDataUrl(await png()) })
      ).rejects.toMatchObject({ code: "not_found_error" });
      expect(ctx.teamLogoRepository.replaceByTeamId).not.toHaveBeenCalled();
    });

    it("rejects an SVG even when it is declared as a PNG", async () => {
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
      await expect(
        ctx.service.uploadLogo({ teamId: TEAM_ID, userId: ADMIN, logo: toDataUrl(svg, "image/png") })
      ).rejects.toMatchObject({ code: "bad_request_error", message: "team_logo_invalid_type" });
      await expect(
        ctx.service.uploadLogo({ teamId: TEAM_ID, userId: ADMIN, logo: toDataUrl(svg, "image/svg+xml") })
      ).rejects.toMatchObject({ code: "bad_request_error" });
      expect(ctx.teamLogoRepository.replaceByTeamId).not.toHaveBeenCalled();
    });

    it("rejects bytes whose signature is not PNG, JPEG or WebP", async () => {
      const gif = Buffer.from("GIF89a-not-allowed");
      await expect(
        ctx.service.uploadLogo({ teamId: TEAM_ID, userId: ADMIN, logo: toDataUrl(gif, "image/png") })
      ).rejects.toMatchObject({ code: "bad_request_error", message: "team_logo_invalid_type" });
    });

    it("rejects a file with a valid signature that is not a decodable image", async () => {
      const truncated = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
      await expect(
        ctx.service.uploadLogo({ teamId: TEAM_ID, userId: ADMIN, logo: toDataUrl(truncated) })
      ).rejects.toMatchObject({ code: "bad_request_error", message: "team_logo_invalid_format" });
      expect(ctx.teamLogoRepository.replaceByTeamId).not.toHaveBeenCalled();
    });

    it("rejects an image over 512 KB decoded", async () => {
      const big = Buffer.concat([await png(), Buffer.alloc(512 * 1024)]);
      await expect(
        ctx.service.uploadLogo({ teamId: TEAM_ID, userId: ADMIN, logo: toDataUrl(big) })
      ).rejects.toMatchObject({ code: "bad_request_error", message: "team_logo_too_large" });
      expect(ctx.teamLogoRepository.replaceByTeamId).not.toHaveBeenCalled();
    });

    it("rejects input that is not a base64 data URL", async () => {
      await expect(
        ctx.service.uploadLogo({ teamId: TEAM_ID, userId: ADMIN, logo: "https://example.com/logo.png" })
      ).rejects.toMatchObject({ code: "bad_request_error", message: "team_logo_invalid_format" });
    });

    it.each([
      ["WebP", webp],
      ["JPEG", jpeg],
    ])("re-encodes %s to PNG so the avatar route can serve it", async (_name, makeBytes) => {
      const bytes = await makeBytes();
      await ctx.service.uploadLogo({ teamId: TEAM_ID, userId: ADMIN, logo: toDataUrl(bytes, "image/png") });
      expect(storedData().startsWith("data:image/png;base64,")).toBe(true);
      expect((await sharp(storedBytes()).metadata()).format).toBe("png");
    });

    it("drops bytes appended after the image", async () => {
      const polyglot = Buffer.concat([await png(), Buffer.from("<script>alert(1)</script>")]);
      await ctx.service.uploadLogo({ teamId: TEAM_ID, userId: ADMIN, logo: toDataUrl(polyglot) });
      expect(storedBytes().includes(Buffer.from("<script>"))).toBe(false);
    });
  });

  describe("removeLogo", () => {
    it("deletes the stored image and clears logoUrl for an admin", async () => {
      await ctx.service.removeLogo({ teamId: TEAM_ID, userId: ADMIN });
      expect(ctx.teamLogoRepository.deleteByTeamId).toHaveBeenCalledWith({ teamId: TEAM_ID });
      expect(ctx.teamRepository.update).toHaveBeenCalledWith({ id: TEAM_ID, data: { logoUrl: null } });
    });

    it("rejects a member and deletes nothing", async () => {
      await expect(ctx.service.removeLogo({ teamId: TEAM_ID, userId: MEMBER })).rejects.toMatchObject({
        code: "forbidden_error",
      });
      expect(ctx.teamLogoRepository.deleteByTeamId).not.toHaveBeenCalled();
      expect(ctx.teamRepository.update).not.toHaveBeenCalled();
    });
  });

  describe("reserved slugs", () => {
    it.each(["team", "TEAM", "Apps", "event-types"])("rejects %s on create", async (slug) => {
      await expect(ctx.service.create({ userId: OUTSIDER, name: "Anything", slug })).rejects.toThrow(
        "team_slug_reserved"
      );
      expect(ctx.teamRepository.createWithOwner).not.toHaveBeenCalled();
    });

    it.each([
      "forms",
      "routing",
      "docs",
      "pricing",
      "legal",
      "Docs",
    ])("rejects the newer reserved word %s on create", async (slug) => {
      await expect(ctx.service.create({ userId: OUTSIDER, name: "Anything", slug })).rejects.toThrow(
        "team_slug_reserved"
      );
      expect(ctx.teamRepository.createWithOwner).not.toHaveBeenCalled();
    });

    it.each(["forms", "routing", "docs", "pricing", "legal"])("rejects renaming to %s", async (slug) => {
      await expect(ctx.service.update({ teamId: TEAM_ID, userId: ADMIN, data: { slug } })).rejects.toThrow(
        "team_slug_reserved"
      );
      expect(ctx.teamRepository.update).not.toHaveBeenCalled();
    });

    it("rejects a reserved name-derived slug on create", async () => {
      await expect(ctx.service.create({ userId: OUTSIDER, name: "  Settings " })).rejects.toThrow(
        "team_slug_reserved"
      );
    });

    it.each(["API", "Booking", "login"])("rejects renaming to %s case-insensitively", async (slug) => {
      await expect(ctx.service.update({ teamId: TEAM_ID, userId: ADMIN, data: { slug } })).rejects.toThrow(
        "team_slug_reserved"
      );
      expect(ctx.teamRepository.update).not.toHaveBeenCalled();
    });

    it("lets a team that already holds a now-reserved slug update other fields and resubmit its own slug", async () => {
      ctx.teamRepository.findById.mockResolvedValueOnce(makeTeam({ slug: "docs" }));
      await ctx.service.update({ teamId: TEAM_ID, userId: ADMIN, data: { name: "Docs 2", slug: "docs" } });
      expect(ctx.teamRepository.update).toHaveBeenCalledWith({
        id: TEAM_ID,
        data: { name: "Docs 2", slug: "docs" },
      });
    });

    it("still refuses moving a team onto a reserved slug", async () => {
      ctx.teamRepository.findById.mockResolvedValueOnce(makeTeam({ slug: "docs" }));
      await expect(
        ctx.service.update({ teamId: TEAM_ID, userId: ADMIN, data: { slug: "pricing" } })
      ).rejects.toThrow("team_slug_reserved");
    });

    it("still allows a non-reserved rename", async () => {
      await ctx.service.update({ teamId: TEAM_ID, userId: ADMIN, data: { slug: "My-Crew" } });
      expect(ctx.teamRepository.update).toHaveBeenCalledWith({ id: TEAM_ID, data: { slug: "my-crew" } });
    });
  });

  describe("access control", () => {
    it("hides the team from non-members", async () => {
      await expect(ctx.service.getForMember({ teamId: TEAM_ID, userId: OUTSIDER })).rejects.toThrow(
        /not found/
      );
    });

    it("lets members read the team but hides pending signups from them", async () => {
      ctx.tokens.push({
        identifier: "new@example.com",
        token: "t",
        teamId: TEAM_ID,
        expires: new Date(Date.now() + 60_000),
      });
      const memberView = await ctx.service.getForMember({ teamId: TEAM_ID, userId: MEMBER });
      expect(memberView.members).toHaveLength(3);
      expect(memberView.pendingSignups).toEqual([]);

      const adminView = await ctx.service.getForMember({ teamId: TEAM_ID, userId: ADMIN });
      expect(adminView.pendingSignups).toHaveLength(1);
    });

    it("only lets admins update and only owners delete", async () => {
      await expect(
        ctx.service.update({ teamId: TEAM_ID, userId: MEMBER, data: { name: "x" } })
      ).rejects.toThrow(/ADMIN/);
      await expect(
        ctx.service.update({ teamId: TEAM_ID, userId: ADMIN, data: { name: "x" } })
      ).resolves.toBeDefined();
      await expect(ctx.service.delete({ teamId: TEAM_ID, userId: ADMIN })).rejects.toThrow(/OWNER/);
      await ctx.service.delete({ teamId: TEAM_ID, userId: OWNER });
      expect(ctx.teamLogoRepository.deleteByTeamId).toHaveBeenCalledWith({ teamId: TEAM_ID });
      expect(ctx.teamRepository.delete).toHaveBeenCalledWith({ id: TEAM_ID });
    });
  });

  describe("getViewerRole", () => {
    it("returns the role without loading members or the invite list", async () => {
      await expect(ctx.service.getViewerRole({ teamId: TEAM_ID, userId: ADMIN })).resolves.toBe(
        MembershipRole.ADMIN
      );
      expect(ctx.membershipRepository.findByTeamIdIncludeUser).not.toHaveBeenCalled();
      expect(ctx.teamRepository.findById).toHaveBeenCalledTimes(1);
      expect(ctx.inviteTokenRepository.findAllByTeamId).not.toHaveBeenCalled();
    });

    it("hides the team from non-members", async () => {
      await expect(ctx.service.getViewerRole({ teamId: TEAM_ID, userId: OUTSIDER })).rejects.toThrow(
        /not found/
      );
    });
  });

  describe("getForMember", () => {
    it("loads the team once", async () => {
      await ctx.service.getForMember({ teamId: TEAM_ID, userId: MEMBER });
      expect(ctx.teamRepository.findById).toHaveBeenCalledTimes(1);
    });

    it("exposes exactly the public member fields", async () => {
      const { members } = await ctx.service.getForMember({ teamId: TEAM_ID, userId: MEMBER });
      expect(Object.keys(members[0]).sort()).toEqual(
        ["id", "name", "username", "email", "avatarUrl", "role", "accepted"].sort()
      );
    });

    it("hides expired signup tokens from admins", async () => {
      ctx.tokens.push({
        identifier: "old@example.com",
        token: "t",
        teamId: TEAM_ID,
        expires: new Date(Date.now() - 1000),
      });
      const view = await ctx.service.getForMember({ teamId: TEAM_ID, userId: ADMIN });
      expect(view.pendingSignups).toEqual([]);
    });
  });

  describe("listForUser", () => {
    it("splits accepted teams from pending invites", async () => {
      ctx.memberships.push({ teamId: 20, userId: MEMBER, role: MembershipRole.ADMIN, accepted: false });
      const { teams, pendingInvites } = await ctx.service.listForUser({ userId: MEMBER });
      expect(teams.map((t) => t.id)).toEqual([TEAM_ID]);
      expect(pendingInvites).toEqual([
        { id: 20, name: "Acme", slug: "acme", logoUrl: null, role: MembershipRole.ADMIN },
      ]);
    });

    it("walks an existing user from invite to accepted member", async () => {
      await ctx.service.inviteMember({
        teamId: TEAM_ID,
        userId: OWNER,
        inviterName: "Owner",
        email: "outsider@example.com",
        role: MembershipRole.MEMBER,
        locale: "en",
      });
      const before = await ctx.service.listForUser({ userId: OUTSIDER });
      expect(before.teams).toEqual([]);
      expect(before.pendingInvites.map((t) => t.id)).toEqual([TEAM_ID]);

      await ctx.service.acceptInvite({ teamId: TEAM_ID, userId: OUTSIDER });
      const after = await ctx.service.listForUser({ userId: OUTSIDER });
      expect(after.teams.map((t) => t.id)).toEqual([TEAM_ID]);
      expect(after.pendingInvites).toEqual([]);

      const team = await ctx.service.getForMember({ teamId: TEAM_ID, userId: OUTSIDER });
      expect(team.members).toContainEqual(expect.objectContaining({ id: OUTSIDER, accepted: true }));
    });
  });

  describe("inviteMember", () => {
    it("creates a pending membership for an existing user", async () => {
      const result = await ctx.service.inviteMember({
        teamId: TEAM_ID,
        userId: ADMIN,
        inviterName: "Admin",
        email: "Outsider@Example.com",
        role: MembershipRole.MEMBER,
        locale: "en",
      });
      expect(result.status).toBe("invited_existing_user");
      expect(ctx.find(TEAM_ID, OUTSIDER)).toMatchObject({ accepted: false, role: MembershipRole.MEMBER });
      expect(ctx.inviteNotifier.sendInvite).toHaveBeenCalledWith(
        expect.objectContaining({ to: "outsider@example.com", isExistingUser: true, locale: "fr" })
      );
    });

    it("creates a signup token for an unknown email and replaces older ones", async () => {
      const invite = () =>
        ctx.service.inviteMember({
          teamId: TEAM_ID,
          userId: OWNER,
          inviterName: "Owner",
          email: "new@example.com",
          role: MembershipRole.MEMBER,
          locale: "en",
        });
      await invite();
      await invite();
      expect(ctx.tokens).toHaveLength(1);
      expect(ctx.inviteNotifier.sendInvite).toHaveBeenLastCalledWith(
        expect.objectContaining({
          isExistingUser: false,
          joinLink: expect.stringContaining(`https://cal.test/signup?token=${ctx.tokens[0].token}`),
        })
      );
    });

    it("rejects re-inviting someone who still has a pending invite", async () => {
      await ctx.service.inviteMember({
        teamId: TEAM_ID,
        userId: OWNER,
        inviterName: "Owner",
        email: "outsider@example.com",
        role: MembershipRole.MEMBER,
        locale: "en",
      });
      await expect(
        ctx.service.inviteMember({
          teamId: TEAM_ID,
          userId: OWNER,
          inviterName: "Owner",
          email: "outsider@example.com",
          role: MembershipRole.MEMBER,
          locale: "en",
        })
      ).rejects.toThrow(/already been invited/);
    });

    it("rejects inviting someone who is already an accepted member", async () => {
      ctx.memberships.push({
        teamId: TEAM_ID,
        userId: OUTSIDER,
        role: MembershipRole.MEMBER,
        accepted: true,
      });
      await expect(
        ctx.service.inviteMember({
          teamId: TEAM_ID,
          userId: OWNER,
          inviterName: "Owner",
          email: "outsider@example.com",
          role: MembershipRole.MEMBER,
          locale: "en",
        })
      ).rejects.toThrow(/already a member/);
      expect(ctx.inviteNotifier.sendInvite).not.toHaveBeenCalled();
    });

    it("doesn't let admins invite owners or members invite anyone", async () => {
      await expect(
        ctx.service.inviteMember({
          teamId: TEAM_ID,
          userId: ADMIN,
          inviterName: "Admin",
          email: "x@example.com",
          role: MembershipRole.OWNER,
          locale: "en",
        })
      ).rejects.toThrow(/owners/);
      await expect(
        ctx.service.inviteMember({
          teamId: TEAM_ID,
          userId: MEMBER,
          inviterName: "Member",
          email: "x@example.com",
          role: MembershipRole.MEMBER,
          locale: "en",
        })
      ).rejects.toThrow(/ADMIN/);
    });
  });

  describe("accepting and declining invites", () => {
    beforeEach(() => {
      ctx.memberships.push({
        teamId: TEAM_ID,
        userId: OUTSIDER,
        role: MembershipRole.MEMBER,
        accepted: false,
      });
    });

    it("accepts a pending invite", async () => {
      await ctx.service.acceptInvite({ teamId: TEAM_ID, userId: OUTSIDER });
      expect(ctx.find(TEAM_ID, OUTSIDER)?.accepted).toBe(true);
    });

    it("syncs hosts for assign-all event types after accepting", async () => {
      await ctx.service.acceptInvite({ teamId: TEAM_ID, userId: OUTSIDER });
      expect(ctx.hostSyncService.addAcceptedMemberToAssignAllEventTypes).toHaveBeenCalledWith({
        teamId: TEAM_ID,
        userId: OUTSIDER,
      });
    });

    it("still accepts and logs when host sync fails", async () => {
      const syncError = new Error("db down");
      vi.mocked(ctx.hostSyncService.addAcceptedMemberToAssignAllEventTypes).mockRejectedValueOnce(syncError);
      logError.mockClear();

      await expect(ctx.service.acceptInvite({ teamId: TEAM_ID, userId: OUTSIDER })).resolves.toBeUndefined();

      expect(ctx.find(TEAM_ID, OUTSIDER)?.accepted).toBe(true);
      expect(logError).toHaveBeenCalledWith(
        expect.stringContaining("Host sync failed"),
        expect.objectContaining({ teamId: TEAM_ID, userId: OUTSIDER, error: syncError })
      );
    });

    it("does not sync hosts when there is no pending invite", async () => {
      await expect(ctx.service.acceptInvite({ teamId: TEAM_ID, userId: MEMBER })).rejects.toThrow();
      expect(ctx.hostSyncService.addAcceptedMemberToAssignAllEventTypes).not.toHaveBeenCalled();
    });

    it("declines a pending invite", async () => {
      await ctx.service.declineInvite({ teamId: TEAM_ID, userId: OUTSIDER });
      expect(ctx.find(TEAM_ID, OUTSIDER)).toBeUndefined();
    });

    it("refuses to accept when there is no pending invite", async () => {
      await expect(ctx.service.acceptInvite({ teamId: TEAM_ID, userId: MEMBER })).rejects.toThrow(
        /No pending/
      );
    });
  });

  describe("removeMember", () => {
    it("lets admins remove members but not other admins or owners", async () => {
      await ctx.service.removeMember({ teamId: TEAM_ID, userId: ADMIN, memberUserId: MEMBER });
      expect(ctx.find(TEAM_ID, MEMBER)).toBeUndefined();

      ctx.memberships.push({ teamId: TEAM_ID, userId: OUTSIDER, role: MembershipRole.ADMIN, accepted: true });
      await expect(
        ctx.service.removeMember({ teamId: TEAM_ID, userId: ADMIN, memberUserId: OUTSIDER })
      ).rejects.toThrow(/permission/);
      await expect(
        ctx.service.removeMember({ teamId: TEAM_ID, userId: ADMIN, memberUserId: OWNER })
      ).rejects.toThrow(/permission/);
    });

    it("sends self-removal through leave", async () => {
      await expect(
        ctx.service.removeMember({ teamId: TEAM_ID, userId: ADMIN, memberUserId: ADMIN })
      ).rejects.toThrow(/leave team/);
    });

    it("lets owners remove another owner", async () => {
      ctx.memberships.push({
        teamId: TEAM_ID,
        userId: SECOND_OWNER,
        role: MembershipRole.OWNER,
        accepted: true,
      });
      await ctx.service.removeMember({ teamId: TEAM_ID, userId: OWNER, memberUserId: SECOND_OWNER });
      expect(ctx.find(TEAM_ID, SECOND_OWNER)).toBeUndefined();
    });
  });

  describe("leave", () => {
    it("blocks the last owner from leaving", async () => {
      await expect(ctx.service.leave({ teamId: TEAM_ID, userId: OWNER })).rejects.toThrow(
        /at least one owner/
      );
    });

    it("lets an owner leave when another owner remains", async () => {
      ctx.memberships.push({
        teamId: TEAM_ID,
        userId: SECOND_OWNER,
        role: MembershipRole.OWNER,
        accepted: true,
      });
      await ctx.service.leave({ teamId: TEAM_ID, userId: OWNER });
      expect(ctx.find(TEAM_ID, OWNER)).toBeUndefined();
    });
  });

  describe("changeMemberRole", () => {
    it("lets admins promote a member to admin but not to owner", async () => {
      await ctx.service.changeMemberRole({
        teamId: TEAM_ID,
        userId: ADMIN,
        memberUserId: MEMBER,
        role: MembershipRole.ADMIN,
      });
      expect(ctx.find(TEAM_ID, MEMBER)?.role).toBe(MembershipRole.ADMIN);

      await expect(
        ctx.service.changeMemberRole({
          teamId: TEAM_ID,
          userId: ADMIN,
          memberUserId: ADMIN,
          role: MembershipRole.OWNER,
        })
      ).rejects.toThrow(/owner role/);
    });

    it("doesn't let the last owner demote themselves", async () => {
      await expect(
        ctx.service.changeMemberRole({
          teamId: TEAM_ID,
          userId: OWNER,
          memberUserId: OWNER,
          role: MembershipRole.MEMBER,
        })
      ).rejects.toThrow(/at least one owner/);
    });

    it("lets an owner promote someone to owner", async () => {
      await ctx.service.changeMemberRole({
        teamId: TEAM_ID,
        userId: OWNER,
        memberUserId: ADMIN,
        role: MembershipRole.OWNER,
      });
      expect(ctx.find(TEAM_ID, ADMIN)?.role).toBe(MembershipRole.OWNER);
    });
  });

  describe("hardening", () => {
    it("treats organisations and sub-teams as not found, even for their owners", async () => {
      const ORG_ID = 30;
      ctx.memberships.push({ teamId: ORG_ID, userId: OWNER, role: MembershipRole.OWNER, accepted: true });
      ctx.memberships.push({
        teamId: ORG_ID,
        userId: OUTSIDER,
        role: MembershipRole.MEMBER,
        accepted: false,
      });
      const actor = { teamId: ORG_ID, userId: OWNER };
      await expect(ctx.service.update({ ...actor, data: { name: "Hijacked" } })).rejects.toThrow(/not found/);
      await expect(ctx.service.delete(actor)).rejects.toThrow(/not found/);
      await expect(ctx.service.getForMember(actor)).rejects.toThrow(/not found/);
      await expect(ctx.service.removeMember({ ...actor, memberUserId: OUTSIDER })).rejects.toThrow(
        /not found/
      );
      await expect(ctx.service.acceptInvite({ teamId: ORG_ID, userId: OUTSIDER })).rejects.toThrow(
        /not found/i
      );
      expect(ctx.teamRepository.update).not.toHaveBeenCalled();
      expect(ctx.teamRepository.delete).not.toHaveBeenCalled();
    });

    it("treats pending invitees like strangers", async () => {
      ctx.memberships.push({
        teamId: TEAM_ID,
        userId: OUTSIDER,
        role: MembershipRole.ADMIN,
        accepted: false,
      });
      await expect(ctx.service.getForMember({ teamId: TEAM_ID, userId: OUTSIDER })).rejects.toThrow(
        /not found/
      );
      await expect(
        ctx.service.update({ teamId: TEAM_ID, userId: OUTSIDER, data: { name: "x" } })
      ).rejects.toThrow(/not found/);
    });

    it("rejects every write from a non-member with NOT_FOUND", async () => {
      const actor = { teamId: TEAM_ID, userId: OUTSIDER };
      const writes = [
        () => ctx.service.update({ ...actor, data: { name: "x" } }),
        () => ctx.service.delete(actor),
        () =>
          ctx.service.inviteMember({
            ...actor,
            inviterName: "x",
            email: "x@example.com",
            role: MembershipRole.MEMBER,
            locale: "en",
          }),
        () => ctx.service.cancelPendingSignup({ ...actor, email: "x@example.com" }),
        () => ctx.service.removeMember({ ...actor, memberUserId: MEMBER }),
        () => ctx.service.changeMemberRole({ ...actor, memberUserId: MEMBER, role: MembershipRole.ADMIN }),
        () => ctx.service.leave(actor),
      ];
      for (const write of writes) {
        await expect(write()).rejects.toThrow(/not found|not a member/);
      }
    });

    it("treats a pending invitee calling leave like a stranger", async () => {
      ctx.memberships.push({
        teamId: TEAM_ID,
        userId: OUTSIDER,
        role: MembershipRole.MEMBER,
        accepted: false,
      });
      await expect(ctx.service.leave({ teamId: TEAM_ID, userId: OUTSIDER })).rejects.toThrow(/not found/);
      expect(ctx.find(TEAM_ID, OUTSIDER)).toBeDefined();
    });

    it("gives new-user invite tokens a 7 day expiry", async () => {
      const before = Date.now();
      await ctx.service.inviteMember({
        teamId: TEAM_ID,
        userId: OWNER,
        inviterName: "Owner",
        email: "new@example.com",
        role: MembershipRole.MEMBER,
        locale: "en",
      });
      const [token] = ctx.tokens;
      expect(token).toMatchObject({ teamId: TEAM_ID, expiresInDays: 7 });
      const sevenDays = 7 * 24 * 60 * 60 * 1000;
      expect(token.expires.getTime()).toBeGreaterThanOrEqual(before + sevenDays);
      expect(token.expires.getTime()).toBeLessThanOrEqual(Date.now() + sevenDays);
    });

    it("doesn't let an admin change another admin's role", async () => {
      ctx.memberships.push({ teamId: TEAM_ID, userId: OUTSIDER, role: MembershipRole.ADMIN, accepted: true });
      await expect(
        ctx.service.changeMemberRole({
          teamId: TEAM_ID,
          userId: ADMIN,
          memberUserId: OUTSIDER,
          role: MembershipRole.MEMBER,
        })
      ).rejects.toThrow(/permission/);
    });

    it("rolls back the pending membership when the invite email fails", async () => {
      vi.mocked(ctx.inviteNotifier.sendInvite).mockRejectedValueOnce(new Error("SMTP down"));
      await expect(
        ctx.service.inviteMember({
          teamId: TEAM_ID,
          userId: OWNER,
          inviterName: "Owner",
          email: "outsider@example.com",
          role: MembershipRole.MEMBER,
          locale: "en",
        })
      ).rejects.toThrow("SMTP down");
      expect(ctx.find(TEAM_ID, OUTSIDER)).toBeUndefined();
    });

    it("rolls back the signup token when the invite email fails", async () => {
      vi.mocked(ctx.inviteNotifier.sendInvite).mockRejectedValueOnce(new Error("SMTP down"));
      await expect(
        ctx.service.inviteMember({
          teamId: TEAM_ID,
          userId: OWNER,
          inviterName: "Owner",
          email: "new@example.com",
          role: MembershipRole.MEMBER,
          locale: "en",
        })
      ).rejects.toThrow("SMTP down");
      expect(ctx.tokens).toHaveLength(0);
    });
  });

  describe("when the invite email is slow or refused", () => {
    const refusal = new Error("team_invite_email_failed");
    const invite = (email: string) =>
      ctx.service.inviteMember({
        teamId: TEAM_ID,
        userId: OWNER,
        inviterName: "Owner",
        email,
        role: MembershipRole.MEMBER,
        locale: "en",
      });

    // Holds the send open so the test can act while the email is "on its way".
    function holdNextSend() {
      let accept: () => void = () => undefined;
      let refuse: () => void = () => undefined;
      vi.mocked(ctx.inviteNotifier.sendInvite).mockImplementationOnce(
        () =>
          new Promise<void>((resolve, reject) => {
            accept = resolve;
            refuse = () => reject(refusal);
          })
      );
      const calls = vi.mocked(ctx.inviteNotifier.sendInvite).mock.calls.length;
      return {
        started: () =>
          vi.waitFor(() => expect(ctx.inviteNotifier.sendInvite).toHaveBeenCalledTimes(calls + 1)),
        accept: () => accept(),
        refuse: () => refuse(),
      };
    }

    const sentLink = (call: number) => vi.mocked(ctx.inviteNotifier.sendInvite).mock.calls[call][0].joinLink;

    it.each([
      ["outsider@example.com"],
      ["new@example.com"],
    ])("lets %s be invited again after a refusal", async (email) => {
      vi.mocked(ctx.inviteNotifier.sendInvite).mockRejectedValueOnce(refusal);
      await expect(invite(email)).rejects.toBe(refusal);
      await expect(invite(email)).resolves.toBeDefined();
    });

    it("keeps the earlier token when a re-invite is refused", async () => {
      await invite("new@example.com");
      const [earlier] = ctx.tokens.map((token) => ({ ...token }));
      vi.mocked(ctx.inviteNotifier.sendInvite).mockRejectedValueOnce(refusal);

      await expect(invite("new@example.com")).rejects.toBe(refusal);

      expect(ctx.tokens).toEqual([earlier]);
    });

    it("keeps only the newest token when a re-invite is accepted", async () => {
      await invite("new@example.com");
      await invite("new@example.com");

      expect(ctx.tokens).toHaveLength(1);
      expect(sentLink(1)).toContain(ctx.tokens[0].token);
    });

    it("still succeeds, and logs, when the older token can't be removed", async () => {
      logError.mockClear();
      ctx.inviteTokenRepository.deleteByIdentifierAndTeamIdOlderThanId.mockRejectedValueOnce(
        new Error("database down")
      );

      await expect(invite("new@example.com")).resolves.toEqual({ status: "invited_new_user" });
      expect(logError).toHaveBeenCalledWith("Failed to remove older invite tokens", expect.anything());
    });

    it("keeps a membership accepted while the refused email was being sent", async () => {
      const send = holdNextSend();
      const inviting = invite("outsider@example.com");
      await send.started();
      await ctx.service.acceptInvite({ teamId: TEAM_ID, userId: OUTSIDER });
      send.refuse();

      await expect(inviting).rejects.toBe(refusal);
      expect(ctx.find(TEAM_ID, OUTSIDER)?.accepted).toBe(true);
    });

    it.each([
      ["first"],
      ["second"],
    ])("leaves the newest link working when two re-invites overlap and the %s finishes first", async (order) => {
      const first = holdNextSend();
      const firstInvite = invite("new@example.com");
      await first.started();
      const second = holdNextSend();
      const secondInvite = invite("new@example.com");
      await second.started();

      const sends = order === "first" ? [first, second] : [second, first];
      for (const send of sends) send.accept();
      await Promise.all([firstInvite, secondInvite]);

      expect(ctx.tokens).toHaveLength(1);
      expect(sentLink(1)).toContain(ctx.tokens[0].token);
    });

    it("lists an email once while a re-invite is being sent", async () => {
      await invite("new@example.com");
      const send = holdNextSend();
      const inviting = invite("new@example.com");
      await send.started();

      const { pendingSignups } = await ctx.service.getForMember({ teamId: TEAM_ID, userId: OWNER });

      expect(pendingSignups).toEqual([{ email: "new@example.com", expires: ctx.tokens[1].expires }]);
      send.accept();
      await inviting;
    });

    it("keeps the error out of the log", async () => {
      logError.mockClear();
      vi.mocked(ctx.inviteNotifier.sendInvite).mockRejectedValueOnce(
        new Error("550 https://cal.test/signup")
      );

      await expect(invite("new@example.com")).rejects.toThrow();

      expect(logError.mock.calls).toEqual([["Team invite email failed", { isExistingUser: false }]]);
    });
  });
});
