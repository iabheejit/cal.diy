import { APP_NAME } from "@calcom/lib/constants";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Logo } from "./Logo";

const getSources = () => screen.getAllByAltText(APP_NAME).map((img) => img.getAttribute("src"));

describe("Logo", () => {
  it("renders a light and a dark image that swap by theme without inverting", () => {
    render(<Logo />);
    const [light, dark] = screen.getAllByAltText(APP_NAME);

    expect(getSources()).toEqual(["/api/logo?type=logo&v=rein1", "/api/logo?type=logo-dark&v=rein1"]);
    expect(light.className).toContain("dark:hidden");
    expect(dark.className).toContain("hidden dark:block");
    expect(`${light.className} ${dark.className}`).not.toContain("invert");
    expect(light.className).toContain("h-8");
  });

  it("follows the wide logo with a decorative word", () => {
    render(<Logo small />);

    expect(screen.getByText("Cal").getAttribute("aria-hidden")).toBe("true");
    expect(screen.getAllByAltText(APP_NAME)[0].className).toContain("h-7");
  });

  it("renders the icon variants without the word", () => {
    render(<Logo icon />);

    expect(getSources()).toEqual(["/api/logo?type=icon&v=rein1", "/api/logo?type=icon-dark&v=rein1"]);
    expect(screen.queryByText("Cal")).toBeNull();
  });

  it("renders a custom src as a single unmodified image", () => {
    render(<Logo src="/custom.svg" />);

    expect(getSources()).toEqual(["/custom.svg"]);
    expect(screen.queryByText("Cal")).toBeNull();
  });

  it("keeps the type query on a custom icon src and applies the wrapper className", () => {
    const { container } = render(<Logo icon inline={false} src="/custom" className="mx-auto" />);
    const wrapper = container.querySelector("h3");

    expect(getSources()).toEqual(["/custom?type=icon"]);
    expect(wrapper?.className).toContain("mx-auto");
    expect(wrapper?.classList.contains("inline")).toBe(false);
  });
});
