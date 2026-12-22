// @vitest-environment node
import process from "node:process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { register } from "./instrumentation";

vi.mock("@sentry/nextjs", () => ({ captureRequestError: vi.fn() }));

const PREFIX = "CALCOM_KEYRING_CREDENTIALS_";
const K1 = Buffer.alloc(32, 1).toString("base64");

const info = vi.fn();
const logError = vi.fn();
const exit = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  for (const name of Object.keys(process.env)) {
    if (name.startsWith(PREFIX)) vi.stubEnv(name, undefined);
  }
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", undefined);
  vi.spyOn(console, "info").mockImplementation(info);
  vi.spyOn(console, "error").mockImplementation(logError);
  vi.spyOn(process, "exit").mockImplementation(exit as never);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("register", () => {
  it.each([
    [{}, "mode=off current=none keys=none"],
    [{ K1 }, "mode=read-only current=none keys=K1"],
    [{ K1, CURRENT: "K1" }, "mode=encrypting current=K1 keys=K1"],
  ])("logs one line with the mode and key ids", async (vars, expected) => {
    for (const [name, value] of Object.entries(vars)) vi.stubEnv(`${PREFIX}${name}`, value);

    await register();

    expect(info.mock.calls).toEqual([[`Credential encryption: ${expected}`]]);
    expect(exit).not.toHaveBeenCalled();
  });

  it("exits non-zero on a malformed key without logging its value", async () => {
    vi.stubEnv(`${PREFIX}K1`, "sentinel-not-a-key");
    vi.stubEnv(`${PREFIX}CURRENT`, "K1");

    await register();

    expect(exit).toHaveBeenCalledWith(1);
    expect(logError.mock.calls).toEqual([[`${PREFIX}K1 must be 32 bytes`]]);
  });

  it.each([
    ["NODE_ENV", "development"],
    ["NEXT_RUNTIME", "edge"],
  ])("skips the check when %s is %s", async (name, value) => {
    vi.stubEnv(name, value);
    vi.stubEnv(`${PREFIX}CURRENT`, "K1");

    await register();

    expect(info).not.toHaveBeenCalled();
    expect(exit).not.toHaveBeenCalled();
  });
});
