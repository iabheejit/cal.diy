import { MAX_POSTGRES_INT } from "@calcom/lib/postgresInt";
import { MembershipRole } from "@calcom/prisma/enums";
import { z } from "zod";

const teamId = z.number().int().positive().max(MAX_POSTGRES_INT);
const memberUserId = z.number().int().positive().max(MAX_POSTGRES_INT);

const weekDays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

// Intl accepts offsets ("+05:00"), so those are rejected. Any other name Intl accepts is stored in the
// form ICU resolves it to: that fixes casing ("europe/london" -> "Europe/London") and matches the names in
// IntlSupportedTimeZones, which the app's time zone pickers send (Asia/Kolkata resolves to Asia/Calcutta).
const resolveTimeZone = (value: string): string | null => {
  if (value.startsWith("+") || value.startsWith("-")) return null;
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
};
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Colour must be a hex value like #1a2b3c");
// Logos are only ever stored by uploadLogo, so any other value (external URL, javascript:, data:) is refused.
const teamLogoPath = z.string().regex(/^\/api\/avatar\/[0-9a-f-]{36}\.png$/, "Invalid logo path");

// The team name is interpolated into invite emails, where ServerTrans parses a few HTML tags,
// so a name with markup would change the text of an email sent from our own sender.
const teamName = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine((value) => !/[<>]/.test(value), "Team name can't contain < or >");

export const ZTeamIdInputSchema = z.object({ teamId });

// 512 KB decoded is ~700 KB of base64, plus the data URL prefix.
export const ZUploadTeamLogoInputSchema = z.object({ teamId, logo: z.string().max(800_000) });

export const ZCreateTeamInputSchema = z.object({
  name: teamName,
  slug: z.string().trim().min(1).max(100).optional(),
  bio: z.string().max(1000).optional(),
});

export const ZUpdateTeamInputSchema = z.object({
  teamId,
  name: teamName.optional(),
  slug: z.string().trim().min(1).max(100).optional(),
  bio: z.string().max(1000).nullable().optional(),
  logoUrl: teamLogoPath.nullable().optional(),
  brandColor: hexColor.nullable().optional(),
  darkBrandColor: hexColor.nullable().optional(),
  theme: z
    .string()
    .regex(/^[a-z-]{1,20}$/)
    .nullable()
    .optional(),
  timeZone: z
    .string()
    .transform((value, ctx) => {
      const resolved = resolveTimeZone(value);
      if (resolved) return resolved;
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Time zone must be a valid IANA name" });
      return z.NEVER;
    })
    .optional(),
  weekStart: z.enum(weekDays).optional(),
  timeFormat: z
    .union([z.literal(12), z.literal(24)])
    .nullable()
    .optional(),
  isPrivate: z.boolean().optional(),
  hideBookATeamMember: z.boolean().optional(),
});

export const ZInviteMemberInputSchema = z.object({
  teamId,
  email: z.string().trim().email(),
  role: z.nativeEnum(MembershipRole).default(MembershipRole.MEMBER),
});

export const ZCancelPendingSignupInputSchema = z.object({ teamId, email: z.string().trim().email() });

export const ZRemoveMemberInputSchema = z.object({ teamId, memberUserId });

export const ZChangeMemberRoleInputSchema = z.object({
  teamId,
  memberUserId,
  role: z.nativeEnum(MembershipRole),
});
