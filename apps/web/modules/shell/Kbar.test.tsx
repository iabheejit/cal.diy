import { render, screen } from "@testing-library/react";
import type { Action } from "kbar";
import type React from "react";
import { describe, expect, it, vi } from "vitest";
import { KBarRoot, KBarTrigger } from "./Kbar";

const mockProvider = vi.fn<(actions: Action[]) => void>();

vi.mock("kbar", () => ({
  KBarProvider: ({ actions, children }: { actions: Action[]; children: React.ReactNode }) => {
    mockProvider(actions);
    return <>{children}</>;
  },
  KBarAnimator: () => null,
  KBarPortal: () => null,
  KBarPositioner: () => null,
  KBarResults: () => null,
  KBarSearch: () => null,
  useKBar: () => ({ query: { toggle: vi.fn() } }),
  useMatches: () => ({ results: [] }),
  useRegisterActions: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { role: "USER" } } }) }));
vi.mock("@calcom/app-store/appStoreMetaData", () => ({ appStoreMetadata: {} }));
vi.mock("@calcom/dayjs", () => ({ default: vi.fn() }));
vi.mock("@calcom/lib/hooks/useLocale", () => ({ useLocale: () => ({ t: (key: string) => key }) }));
vi.mock("@calcom/trpc/react", () => ({ trpc: {} }));
vi.mock("@calcom/ui/components/tooltip", () => ({
  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

describe("Kbar", () => {
  it("lets members find webhooks and API keys by search", () => {
    render(
      <KBarRoot>
        <span />
      </KBarRoot>
    );

    const ids = mockProvider.mock.calls[0][0].map((action) => action.id);
    expect(ids).toEqual(expect.arrayContaining(["webhooks", "api-keys"]));
  });

  it("names the icon-only search button", () => {
    render(<KBarTrigger />);

    expect(screen.getByRole("button", { name: "search" })).toBeTruthy();
  });
});
