import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import VerticalTabItem from "./VerticalTabItem";

vi.mock("@calcom/lib/hooks/useUrlMatchesCurrentUrl", () => ({
  useUrlMatchesCurrentUrl: () => false,
}));

vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({
    t: (str: string) => `translated:${str}`,
  }),
}));

vi.mock("posthog-js", () => ({ default: { capture: vi.fn() } }));

describe("VerticalTabItem", () => {
  it("translates the name by default", () => {
    render(<VerticalTabItem name="billing" href="/billing" />);
    expect(screen.getByText("translated:billing")).toBeInTheDocument();
  });

  it("renders the name verbatim when skipTranslation is true", () => {
    render(<VerticalTabItem name="billing: Q1.team" href="/team" skipTranslation />);
    expect(screen.getByText("billing: Q1.team")).toBeInTheDocument();
    expect(screen.queryByText(/translated:/)).not.toBeInTheDocument();
  });
});
