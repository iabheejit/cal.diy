import { z } from "zod";

export const TeamPublicProfileDtoSchema = z.object({
  id: z.number(),
  slug: z.string(),
  name: z.string(),
  bio: z.string().nullable(),
  logoUrl: z.string().nullable(),
  theme: z.string().nullable(),
  brandColor: z.string().nullable(),
  darkBrandColor: z.string().nullable(),
  isPrivate: z.boolean(),
  membersVisible: z.boolean(),
  members: z.array(
    z.object({
      name: z.string().nullable(),
      username: z.string().nullable(),
      avatarUrl: z.string().nullable(),
    })
  ),
  eventTypes: z.array(
    z.object({
      id: z.number(),
      slug: z.string(),
      title: z.string(),
      description: z.string().nullable(),
      length: z.number(),
      schedulingType: z.enum(["ROUND_ROBIN", "COLLECTIVE"]).nullable(),
    })
  ),
});

export type TeamPublicProfileDto = z.infer<typeof TeamPublicProfileDtoSchema>;
