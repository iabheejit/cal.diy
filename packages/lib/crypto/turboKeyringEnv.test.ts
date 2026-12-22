// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { afterAll, describe, expect, it } from "vitest";

// Production starts through `turbo run start`, which drops variables that turbo.json does not declare.
// A keyring dropped there leaves the web app unable to read rows that scripts in the container encrypt.
const root = path.resolve(__dirname, "../../..");
const turboConfig = readFileSync(path.join(root, "turbo.json"), "utf8");
const workDirs: string[] = [];

function environmentSeenByWebStart(config: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), "turbo-keyring-"));
  workDirs.push(dir);
  const web = path.join(dir, "apps/web");
  mkdirSync(web, { recursive: true });
  writeFileSync(path.join(dir, "turbo.json"), config);
  writeFileSync(path.join(dir, "yarn.lock"), "");
  writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({ name: "root", private: true, packageManager: "npm@10.0.0", workspaces: ["apps/*"] })
  );
  writeFileSync(
    path.join(dir, "package-lock.json"),
    JSON.stringify({
      name: "root",
      lockfileVersion: 3,
      packages: {
        "": { name: "root", workspaces: ["apps/*"] },
        "apps/web": { name: "@calcom/web", version: "0.0.0" },
        "node_modules/@calcom/web": { resolved: "apps/web", link: true },
      },
    })
  );
  writeFileSync(
    path.join(web, "package.json"),
    JSON.stringify({ name: "@calcom/web", version: "0.0.0", scripts: { start: "node print.js" } })
  );
  writeFileSync(
    path.join(web, "print.js"),
    "console.log(`seen:${process.env.CALCOM_KEYRING_CREDENTIALS_K1}:${process.env.CALCOM_KEYRING_CREDENTIALS_CURRENT}:end`);"
  );

  return execFileSync(path.join(root, "node_modules/.bin/turbo"), ["run", "start", "--filter=@calcom/web"], {
    cwd: dir,
    encoding: "utf8",
    // A clean environment, so nothing inherited from this run can change turbo's env handling
    env: {
      NODE_ENV: "production",
      PATH: process.env.PATH,
      HOME: dir,
      TURBO_TELEMETRY_DISABLED: "1",
      CALCOM_KEYRING_CREDENTIALS_K1: "placeholder-key",
      CALCOM_KEYRING_CREDENTIALS_CURRENT: "K1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

afterAll(() => {
  for (const dir of workDirs) rmSync(dir, { recursive: true, force: true });
});

describe("turbo.json keyring variables", () => {
  it("reach the web start process", () => {
    expect(environmentSeenByWebStart(turboConfig)).toContain("seen:placeholder-key:K1:end");
  }, 60_000);

  it("are dropped without the pass-through entry", () => {
    const config = JSON.parse(turboConfig);
    delete config.globalPassThroughEnv;
    expect(environmentSeenByWebStart(JSON.stringify(config))).toContain("seen:undefined:undefined:end");
  }, 60_000);
});
