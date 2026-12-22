import { prisma } from "@calcom/prisma";
import { DailyLocationType } from "../../constants";
import { appKeysSchema as calVideoKeysSchema } from "../zod";

/** Whether Cal Video can actually create a meeting, which decides whether anything may default to it */
export const isCalVideoAvailable = async (): Promise<boolean> => {
  const calVideo = await prisma.app.findUnique({
    where: {
      slug: "daily-video",
    },
    select: {
      keys: true,
      enabled: true,
    },
  });

  return !!calVideo?.enabled && calVideoKeysSchema.safeParse(calVideo.keys).success;
};

/** An event type can still point at Cal Video after it was switched off, and guests must not be offered it */
export const withoutUnavailableCalVideo = async <T extends { type: string }>(
  locations: T[]
): Promise<T[]> => {
  if (!locations.some((location) => location.type === DailyLocationType)) return locations;
  if (await isCalVideoAvailable()) return locations;
  return locations.filter((location) => location.type !== DailyLocationType);
};
