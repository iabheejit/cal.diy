import CalendarsPage from "@calcom/web/app/(use-page-wrapper)/settings/(settings-layout)/my-account/calendars/page";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { redirect } = vi.hoisted(() => ({ redirect: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect }));

const open = (searchParams: Record<string, string | string[]>) =>
  CalendarsPage({ params: Promise.resolve({}), searchParams: Promise.resolve(searchParams) });

describe("the old calendars settings page", () => {
  beforeEach(() => {
    redirect.mockReset();
  });

  it("goes to Connections", async () => {
    await open({});
    expect(redirect).toHaveBeenCalledWith("/connections");
  });

  it("keeps a sign-in error, escaped", async () => {
    await open({ error: "a&b=c" });
    expect(redirect).toHaveBeenCalledWith("/connections?error=a%26b%3Dc");
  });
});
