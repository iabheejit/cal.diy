import { describe, expect, it } from "vitest";
import { resolveZohoDataCentre } from "../dataCentres";

describe("resolveZohoDataCentre", () => {
  it.each([
    ["us", "com", "zoho.com"],
    ["com", "com", "zoho.com"],
    ["eu", "eu", "zoho.eu"],
    ["in", "in", "zoho.in"],
    ["au", "com.au", "zoho.com.au"],
    ["com.au", "com.au", "zoho.com.au"],
    ["jp", "jp", "zoho.jp"],
    ["ca", "ca", "zohocloud.ca"],
    ["sa", "sa", "zoho.sa"],
    ["uk", "uk", "zoho.uk"],
    ["ae", "ae", "zoho.ae"],
    ["sg", "sg", "zoho.sg"],
  ])("resolves %s", (value, serverLocation, domain) => {
    expect(resolveZohoDataCentre(value)).toEqual({
      serverLocation,
      accountsHost: `accounts.${domain}`,
      calendarHost: `calendar.${domain}`,
    });
  });

  it.each([undefined, null, ""])("treats %s as com", (value) => {
    expect(resolveZohoDataCentre(value)?.serverLocation).toBe("com");
  });

  it.each([
    "evil.com/",
    "in.evil.com",
    "com@evil.com",
    "IN",
    " in",
    "toString",
    "__proto__",
    "cn",
  ])("refuses %s", (value) => {
    expect(resolveZohoDataCentre(value)).toBeNull();
  });
});
