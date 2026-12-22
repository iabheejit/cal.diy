import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const pages = [
  ["Privacy Policy", () => import("./privacy-view")],
  ["Terms of Use", () => import("./terms-view")],
] as const;

describe("legal pages", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_APP_NAME", "Acme Cal");
    vi.stubEnv("NEXT_PUBLIC_SUPPORT_MAIL_ADDRESS", "help@acme.test");
    return () => vi.unstubAllEnvs();
  });

  it.each(pages)("%s names the operator, this app and its contact address", async (title, load) => {
    const { default: View } = await load();
    const { container } = render(<View />);

    expect(screen.getByRole("heading", { level: 1, name: title })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "help@acme.test" })).toHaveAttribute(
      "href",
      "mailto:help@acme.test"
    );
    expect(container).toHaveTextContent("Vruksh Ecosystem Foundation");
    expect(container).toHaveTextContent("Acme Cal");
    expect(container.innerHTML).not.toMatch(/cal\.(com|diy)/i);
  });
});
