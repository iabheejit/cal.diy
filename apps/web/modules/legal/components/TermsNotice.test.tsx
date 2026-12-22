import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({
    t: (_key: string, { appName }: { appName: string }) =>
      `By proceeding, you agree to ${appName}'s <0>Terms</0> and <1>Privacy Policy</1>.`,
  }),
}));

async function renderNotice(termsUrl: string, privacyUrl: string) {
  vi.stubEnv("NEXT_PUBLIC_WEBSITE_TERMS_URL", termsUrl);
  vi.stubEnv("NEXT_PUBLIC_WEBSITE_PRIVACY_POLICY_URL", privacyUrl);
  const { TermsNotice } = await import("./TermsNotice");
  render(<TermsNotice />);
}

describe("TermsNotice", () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["neither link is set", "", ""],
    ["only the terms link is set", "https://acme.test/terms", ""],
    ["only the privacy link is set", "", "https://acme.test/privacy"],
  ])("shows nothing when %s", async (_case, termsUrl, privacyUrl) => {
    await renderNotice(termsUrl, privacyUrl);
    expect(screen.queryByTestId("terms-notice")).not.toBeInTheDocument();
  });

  it("links to the installation's own pages when both are set", async () => {
    await renderNotice("https://acme.test/terms", "https://acme.test/privacy");
    const links = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(links).toEqual(["https://acme.test/terms", "https://acme.test/privacy"]);
  });
});
