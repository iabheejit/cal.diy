import { expect } from "@playwright/test";
import { test } from "./lib/fixtures";

test.describe("Event type editor HTTP status", () => {
  test("owner gets 200, another user's event and a missing id get 404", async ({ page, users, prisma }) => {
    const owner = await users.create();
    const stranger = await users.create();

    const ownEvent = await prisma.eventType.findFirstOrThrow({
      where: { userId: owner.id },
      select: { id: true },
    });
    const strangerEvent = await prisma.eventType.findFirstOrThrow({
      where: { userId: stranger.id },
      select: { id: true },
    });

    try {
      await owner.apiLogin();

      // maxRedirects 0 so a redirect cannot mask the status the page itself answers with.
      const get = (id: number) => page.request.get(`/event-types/${id}`, { maxRedirects: 0 });

      expect((await get(ownEvent.id)).status()).toBe(200);
      expect((await get(strangerEvent.id)).status()).toBe(404);
      expect((await get(2_000_000_000)).status()).toBe(404);
    } finally {
      await users.deleteAll();
    }
  });
});
