import type { TrpcSessionUser } from "@calcom/trpc/server/types";
import { describe, expect, it } from "vitest";
import { getUsersDefaultConferencingAppHandler } from "./getUsersDefaultConferencingApp.handler";

const getDefault = (metadata: object | null) =>
  getUsersDefaultConferencingAppHandler({ ctx: { user: { metadata } as NonNullable<TrpcSessionUser> } });

describe("getUsersDefaultConferencingApp", () => {
  it("returns the chosen app", async () => {
    await expect(getDefault({ defaultConferencingApp: { appSlug: "zoom" } })).resolves.toEqual({
      appSlug: "zoom",
    });
  });

  it.each([[null], [{}]])("returns null, never undefined, when none was chosen (%s)", async (metadata) => {
    await expect(getDefault(metadata)).resolves.toBeNull();
  });
});
