import { MembershipRole } from "@calcom/prisma/enums";
import { z } from "zod";

const teamId = z.number().int().positive();
const memberUserId = z.number().int().positive();
// z.string().url() accepts javascript: and data: URLs, which would be rendered into the page later.
const httpUrl = z
  .string()
  .url()
  .refine((value) => /^https?:\/\//i.test(value), "Must be an http or https URL");
const hexColor = z.string().regex(/^#[0-9a-fA-F]{3,8}$/, "Must be a hex color like #292929");

export const ZTeamIdInputSchema = z.object({ teamId });
export type TTeamIdInputSchema = z.infer<typeof ZTeamIdInputSchema>;

export const ZCreateTeamInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  slug: z.string().trim().min(1).max(100).optional(),
  bio: z.string().max(1000).optional(),
});
export type TCreateTeamInputSchema = z.infer<typeof ZCreateTeamInputSchema>;

export const ZUpdateTeamInputSchema = z.object({
  teamId,
  name: z.string().trim().min(1).max(100).optional(),
  slug: z.string().trim().min(1).max(100).optional(),
  bio: z.string().max(1000).nullable().optional(),
  logoUrl: httpUrl.nullable().optional(),
  brandColor: hexColor.nullable().optional(),
  darkBrandColor: hexColor.nullable().optional(),
  theme: z.string().max(20).nullable().optional(),
  timeZone: z.string().optional(),
  weekStart: z.string().optional(),
  timeFormat: z
    .union([z.literal(12), z.literal(24)])
    .nullable()
    .optional(),
  isPrivate: z.boolean().optional(),
  hideBookATeamMember: z.boolean().optional(),
});
export type TUpdateTeamInputSchema = z.infer<typeof ZUpdateTeamInputSchema>;

export const ZInviteMemberInputSchema = z.object({
  teamId,
  email: z.string().trim().email(),
  role: z.nativeEnum(MembershipRole).default(MembershipRole.MEMBER),
});
export type TInviteMemberInputSchema = z.infer<typeof ZInviteMemberInputSchema>;

export const ZCancelPendingSignupInputSchema = z.object({ teamId, email: z.string().trim().email() });
export type TCancelPendingSignupInputSchema = z.infer<typeof ZCancelPendingSignupInputSchema>;

export const ZRemoveMemberInputSchema = z.object({ teamId, memberUserId });
export type TRemoveMemberInputSchema = z.infer<typeof ZRemoveMemberInputSchema>;

export const ZChangeMemberRoleInputSchema = z.object({
  teamId,
  memberUserId,
  role: z.nativeEnum(MembershipRole),
});
export type TChangeMemberRoleInputSchema = z.infer<typeof ZChangeMemberRoleInputSchema>;
