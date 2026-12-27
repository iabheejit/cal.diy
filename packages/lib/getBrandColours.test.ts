import { describe, expect, it, vi } from "vitest";
import { DEFAULT_DARK_BRAND_COLOR, DEFAULT_LIGHT_BRAND_COLOR } from "./constants";
import useGetBrandingColours, {
  checkWCAGContrastColor,
  createColorMap,
  getContrastRatio,
} from "./getBrandColours";

vi.mock("@calcom/embed-core/embed-iframe", () => ({ useBrandColors: () => ({}) }));

describe("useGetBrandingColours", () => {
  it("should return the correct color values for given lightVal and darkVal", () => {
    const expectedResult = {
      light: {
        "50": "#fff3f3",
        "100": "#ffe8e8",
        "200": "#ffc5c5",
        "300": "#ffa2a2",
        "400": "#ff5c5c",
        "500": "#ff1616",
        "600": "#e61414",
        "700": "#bf1111",
        "800": "#990d0d",
        "900": "#7d0b0b",
      },
      dark: {
        "50": "#f2f5ff",
        "100": "#e6ecff",
        "200": "#bfcfff",
        "300": "#99b3ff",
        "400": "#4d79ff",
        "500": "#0040ff",
        "600": "#003ae6",
        "700": "#0030bf",
        "800": "#002699",
        "900": "#001f7d",
      },
      // ...
    };

    const lightMap = createColorMap("#ff1616");
    const darkMap = createColorMap("#0040ff");

    expect(lightMap).toEqual(expectedResult.light);
    expect(darkMap).toEqual(expectedResult.dark);
  });
});

describe("brand colour contrast", () => {
  it("measures WCAG contrast on linearised channels", () => {
    expect(getContrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 5);
    expect(getContrastRatio("#ffffff", "#B85C3E")).toBeCloseTo(4.53, 1);
    expect(checkWCAGContrastColor("#ffffff", DEFAULT_LIGHT_BRAND_COLOR)).toBe(true);
    expect(checkWCAGContrastColor("#101010", DEFAULT_DARK_BRAND_COLOR)).toBe(true);
    expect(checkWCAGContrastColor("#ffffff", "#CD8D78")).toBe(false);
  });

  it.each(["light", "dark"] as const)("keeps the default %s button text readable on hover", (mode) => {
    const theme = useGetBrandingColours({ lightVal: null, darkVal: null })[mode];

    expect(getContrastRatio(theme["cal-brand-text"], theme["cal-brand"])).toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio(theme["cal-brand-text"], theme["cal-brand-emphasis"])).toBeGreaterThanOrEqual(
      4.5
    );
  });

  it("still lightens a very dark brand on hover", () => {
    const { light } = useGetBrandingColours({ lightVal: "#292929", darkVal: null });

    expect(light["cal-brand-emphasis"]).toBe(createColorMap("292929")["400"]);
  });
});
