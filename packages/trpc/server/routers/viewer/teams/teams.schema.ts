import { MAX_POSTGRES_INT } from "@calcom/lib/postgresInt";
import { MembershipRole } from "@calcom/prisma/enums";
import { z } from "zod";

const teamId = z.number().int().positive().max(MAX_POSTGRES_INT);
const memberUserId = z.number().int().positive().max(MAX_POSTGRES_INT);

const weekDays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

// Intl accepts offsets ("+05:00") and any casing ("europe/london"), so those are rejected. An exact
// round-trip through resolvedOptions is too strict: ICU maps current names back to legacy aliases
// (Asia/Kolkata -> Asia/Calcutta), so a name that resolves to a different zone is accepted as long
// as it is cased the IANA way.
const ianaSegments = /^[A-Z][A-Za-z0-9_+-]*(\/[A-Z][A-Za-z0-9_+-]*)*$/;
const isIanaTimeZone = (value: string) => {
  if (value.startsWith("+") || value.startsWith("-")) return false;
  let resolved: string;
  try {
    resolved = new Intl.DateTimeFormat("en-US", { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    return false;
  }
  if (resolved.toLowerCase() === value.toLowerCase()) return resolved === value;
  return ianaSegments.test(value);
};
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Colour must be a hex value like #1a2b3c");
// z.string().url() accepts javascript: and data: URLs, and the logo is rendered as an <img src>.
const httpsUrl = z
  .string()
  .url()
  .refine((value) => value.startsWith("https://"), "Logo URL must start with https://");

// The team name is interpolated into invite emails, where ServerTrans parses a few HTML tags,
// so a name with markup would change the text of an email sent from our own sender.
const teamName = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine((value) => !/[<>]/.test(value), "Team name can't contain < or >");

export const ZTeamIdInputSchema = z.object({ teamId });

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
  logoUrl: httpsUrl.nullable().optional(),
  brandColor: hexColor.nullable().optional(),
  darkBrandColor: hexColor.nullable().optional(),
  theme: z
    .string()
    .regex(/^[a-z-]{1,20}$/)
    .nullable()
    .optional(),
  timeZone: z.string().refine(isIanaTimeZone, "Time zone must be a valid IANA name").optional(),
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
