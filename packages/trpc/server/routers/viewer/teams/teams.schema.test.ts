import { MembershipRole } from "@calcom/prisma/enums";
import { describe, expect, it } from "vitest";
import {
  ZChangeMemberRoleInputSchema,
  ZCreateTeamInputSchema,
  ZInviteMemberInputSchema,
  ZTeamIdInputSchema,
  ZUpdateTeamInputSchema,
} from "./teams.schema";

describe("teams schemas", () => {
  it("rejects an empty or whitespace-only team name", () => {
    expect(ZCreateTeamInputSchema.safeParse({ name: "" }).success).toBe(false);
    expect(ZCreateTeamInputSchema.safeParse({ name: "   " }).success).toBe(false);
    expect(ZCreateTeamInputSchema.safeParse({ name: "Acme" }).success).toBe(true);
  });

  it("rejects markup characters in the team name, on create and update", () => {
    expect(ZCreateTeamInputSchema.safeParse({ name: "<b>Support</b>" }).success).toBe(false);
    expect(ZUpdateTeamInputSchema.safeParse({ teamId: 1, name: "Acme <i>" }).success).toBe(false);
    expect(ZUpdateTeamInputSchema.safeParse({ teamId: 1, name: "Acme & Co" }).success).toBe(true);
  });

  it("rejects a malformed invite email and defaults the role to MEMBER", () => {
    expect(ZInviteMemberInputSchema.safeParse({ teamId: 1, email: "not-an-email" }).success).toBe(false);
    const parsed = ZInviteMemberInputSchema.parse({ teamId: 1, email: "a@example.com" });
    expect(parsed.role).toBe(MembershipRole.MEMBER);
  });

  it("rejects non-integer and non-positive team ids", () => {
    expect(ZTeamIdInputSchema.safeParse({ teamId: 1.5 }).success).toBe(false);
    expect(ZTeamIdInputSchema.safeParse({ teamId: 0 }).success).toBe(false);
    expect(ZTeamIdInputSchema.safeParse({ teamId: 3 }).success).toBe(true);
  });

  it("rejects unknown roles", () => {
    expect(
      ZChangeMemberRoleInputSchema.safeParse({ teamId: 1, memberUserId: 2, role: "SUPERUSER" }).success
    ).toBe(false);
  });

  it("only accepts https logo URLs", () => {
    const parse = (logoUrl: string | null) =>
      ZUpdateTeamInputSchema.safeParse({ teamId: 1, logoUrl }).success;
    expect(parse("javascript:alert(1)")).toBe(false);
    expect(parse("http://example.com/logo.png")).toBe(false);
    expect(parse("data:image/png;base64,AAAA")).toBe(false);
    expect(parse("https://example.com/logo.png")).toBe(true);
    expect(parse(null)).toBe(true);
  });

  it("only accepts six-digit hex brand colours", () => {
    const parse = (brandColor: string) => ZUpdateTeamInputSchema.safeParse({ teamId: 1, brandColor }).success;
    expect(parse("red")).toBe(false);
    expect(parse("#fff")).toBe(false);
    expect(parse("#12345g")).toBe(false);
    expect(parse("#1a2B3c")).toBe(true);
    expect(ZUpdateTeamInputSchema.safeParse({ teamId: 1, darkBrandColor: "url(x)" }).success).toBe(false);
  });

  it("rejects ids above the Postgres INT4 range", () => {
    expect(ZTeamIdInputSchema.safeParse({ teamId: 2147483647 }).success).toBe(true);
    expect(ZTeamIdInputSchema.safeParse({ teamId: 2147483648 }).success).toBe(false);
    expect(
      ZChangeMemberRoleInputSchema.safeParse({ teamId: 1, memberUserId: 2147483648, role: "MEMBER" }).success
    ).toBe(false);
  });

  it("validates weekStart, theme and timeZone on update", () => {
    const parse = (data: Record<string, unknown>) => ZUpdateTeamInputSchema.safeParse({ teamId: 1, ...data });
    expect(parse({ weekStart: "Monday" }).success).toBe(true);
    expect(parse({ weekStart: "monday" }).success).toBe(false);
    expect(parse({ theme: "dark" }).success).toBe(true);
    expect(parse({ theme: null }).success).toBe(true);
    expect(parse({ theme: "Dark!" }).success).toBe(false);
    expect(parse({ theme: "a".repeat(21) }).success).toBe(false);
    expect(parse({ timeZone: "Europe/London" }).success).toBe(true);
    expect(parse({ timeZone: "UTC" }).success).toBe(true);
    expect(parse({ timeZone: "America/New_York" }).success).toBe(true);
    expect(parse({ timeZone: "Asia/Kolkata" }).success).toBe(true);
    expect(parse({ timeZone: "Europe/Kyiv" }).success).toBe(true);
    expect(parse({ timeZone: "Asia/Ho_Chi_Minh" }).success).toBe(true);
    expect(parse({ timeZone: "America/Argentina/Buenos_Aires" }).success).toBe(true);
    expect(parse({ timeZone: "europe/london" }).success).toBe(false);
    expect(parse({ timeZone: "Europe/london" }).success).toBe(false);
    expect(parse({ timeZone: "utc" }).success).toBe(false);
    expect(parse({ timeZone: "+05:00" }).success).toBe(false);
    expect(parse({ timeZone: "-05:00" }).success).toBe(false);
    expect(parse({ timeZone: "Mars/Olympus" }).success).toBe(false);
  });
});
