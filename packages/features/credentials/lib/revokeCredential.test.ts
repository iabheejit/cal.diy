import { revokeOAuthToken } from "@calcom/app-store/_utils/oauth/revokeOAuthToken";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { prepareCredentialRevocation } from "./revokeCredential";

const db = vi.hoisted(() => ({
  credential: [] as Record<string, unknown>[],
  selectedCalendar: [] as Record<string, unknown>[],
  destinationCalendar: [] as Record<string, unknown>[],
  fails: false,
}));

vi.mock("@calcom/prisma", () => {
  type Where = Record<string, unknown>;
  // Follows SQL, where NULL matches neither IN nor NOT IN
  const matches = (row: Where, where: Where): boolean =>
    Object.entries(where).every(([field, condition]) => {
      if (field === "OR") return (condition as Where[]).some((part) => matches(row, part));
      if (field === "AND") return (condition as Where[]).every((part) => matches(row, part));
      const value = row[field] ?? null;
      if (condition === null || typeof condition !== "object") return value === condition;
      if ("some" in condition)
        return Array.isArray(value) && value.some((item) => matches(item, condition.some as Where));
      if (!("in" in condition) && !("notIn" in condition))
        return value !== null && matches(value as Where, condition as Where);
      const { in: included, notIn } = condition as { in?: unknown[]; notIn?: unknown[] };
      if (value === null) return notIn?.length === 0;
      return included ? included.includes(value) : !notIn?.includes(value);
    });
  const model = (table: "credential" | "selectedCalendar" | "destinationCalendar") => {
    const find = async ({ where }: { where: Where }) => {
      if (db.fails) throw new Error("db down");
      return db[table].filter((row) => matches(row, where));
    };
    return { findMany: find, findFirst: async (args: { where: Where }) => (await find(args))[0] ?? null };
  };
  return {
    prisma: {
      credential: model("credential"),
      selectedCalendar: model("selectedCalendar"),
      destinationCalendar: model("destinationCalendar"),
    },
  };
});
vi.mock("@calcom/app-store/_utils/oauth/revokeOAuthToken", () => ({ revokeOAuthToken: vi.fn() }));

const HOST = "host@example.com";
const google = (id: number, userId = 1) => ({
  id,
  userId,
  type: "google_calendar",
  key: { refresh_token: `r${id}` },
  encryptedKey: null,
});
const row = (credentialId: number | null, userId = 1, externalId = HOST) => ({
  integration: "google_calendar",
  externalId,
  credentialId,
  userId,
});
const revokedIds = () => vi.mocked(revokeOAuthToken).mock.calls.map(([credential]) => credential.id);
const remove = async (...credentials: Parameters<typeof prepareCredentialRevocation>[0]) =>
  (await prepareCredentialRevocation(credentials))();

describe("prepareCredentialRevocation", () => {
  beforeEach(() => {
    db.credential = [];
    db.selectedCalendar = [];
    db.destinationCalendar = [];
    db.fails = false;
    vi.mocked(revokeOAuthToken).mockReset();
  });

  it("revokes nothing until the returned function is called", async () => {
    const revoke = await prepareCredentialRevocation([google(1)]);
    expect(revokeOAuthToken).not.toHaveBeenCalled();

    await revoke();
    expect(revokedIds()).toEqual([1]);
  });

  it("revokes the only Google connection", async () => {
    db.credential = [google(1)];
    db.selectedCalendar = [row(1)];

    await remove(google(1));

    expect(revokedIds()).toEqual([1]);
  });

  it.each([
    ["the old connection, whose calendar moved to the new one", 1],
    ["the new connection, leaving the old one", 2],
  ])("keeps the grant when removing %s", async (_name, removed) => {
    db.credential = [google(1), google(2)];
    db.selectedCalendar = [row(2)];

    await remove(google(removed));

    expect(revokedIds()).toEqual([]);
  });

  it("keeps the grant when the account is unknown and another host has a Google connection", async () => {
    db.credential = [google(1), google(2, 2)];

    await remove(google(1));

    expect(revokedIds()).toEqual([]);
  });

  it.each([
    ["a selected calendar", "selectedCalendar", row(2, 2)],
    ["a selected calendar without a credential id", "selectedCalendar", row(null, 2)],
    ["a destination calendar", "destinationCalendar", row(2, 2)],
  ] as const)("keeps a grant another host uses through %s", async (_name, table, otherRow) => {
    db.credential = [google(1), google(2, 2)];
    db.selectedCalendar = [row(1)];
    db[table].push(otherRow);

    await remove(google(1));

    expect(revokedIds()).toEqual([]);
  });

  it("revokes when another host uses a different account", async () => {
    db.credential = [google(1), google(2, 2)];
    db.selectedCalendar = [row(1), row(2, 2, "other@example.com")];

    await remove(google(1));

    expect(revokedIds()).toEqual([1]);
  });

  it("does not count the deleted user's own rows or credentials against each other", async () => {
    db.credential = [google(1), google(2)];
    db.selectedCalendar = [row(1), row(null)];

    await remove(google(1), google(2));

    expect(revokedIds()).toEqual([1, 2]);
  });

  it("does not treat a holiday calendar as identifying an account", async () => {
    db.credential = [google(1), google(2, 2)];
    db.selectedCalendar = [row(1, 1, "en.indian#holiday@group.v.calendar.google.com")];

    await remove(google(1));

    expect(revokedIds()).toEqual([]);
  });

  describe.each(["zoho_calendar", "zoom_video"])("%s", (type) => {
    const connection = (id: number, owner: Record<string, unknown> = { userId: 1 }) => ({
      id,
      type,
      key: { refresh_token: `r${id}` },
      encryptedKey: null,
      ...owner,
    });

    it("revokes the only connection", async () => {
      db.credential = [connection(1), connection(2, { userId: 2 })];

      await remove(connection(1));

      expect(revokedIds()).toEqual([1]);
    });

    it.each([
      ["the same user", { userId: 1 }, { userId: 1 }],
      ["a team the user is in", { userId: 1 }, { teamId: 9, team: { members: [{ userId: 1 }] } }],
      ["the same team", { teamId: 9 }, { teamId: 9 }],
      ["a member of the team", { teamId: 9 }, { userId: 1, user: { teams: [{ teamId: 9 }] } }],
    ])("keeps the token when %s has reconnected", async (_name, removedOwner, otherOwner) => {
      db.credential = [connection(1, removedOwner), connection(2, otherOwner)];

      await remove(connection(1, removedOwner));

      expect(revokedIds()).toEqual([]);
    });

    it("revokes every token when all of the user's connections go", async () => {
      db.credential = [connection(1), connection(2)];

      await remove(connection(1), connection(2));

      expect(revokedIds()).toEqual([1, 2]);
    });
  });

  it("keeps every token when the shared checks fail", async () => {
    db.fails = true;

    await remove(google(1), { id: 2, userId: 1, type: "zoom_video", key: {}, encryptedKey: null });

    expect(revokedIds()).toEqual([]);
  });
});
