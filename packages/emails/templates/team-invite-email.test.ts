// @vitest-environment node
import { type AddressInfo, createServer, type Server, type Socket } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMAIL_SEND_DEADLINE_MS, withConnectionLimits } from "../lib/deliverOrThrow";
import BaseEmail from "./_base-email";
import TeamInviteEmail from "./team-invite-email";

const mocks = vi.hoisted(() => ({
  transport: {} as unknown,
  emailsDisabled: vi.fn(async () => false),
}));

vi.mock("@calcom/lib/serverConfig", () => ({
  serverConfig: {
    get transport() {
      return mocks.transport;
    },
    from: "no-reply@cal.test",
    headers: undefined,
  },
}));
vi.mock("@calcom/features/flags/features.repository", () => ({
  FeaturesRepository: class {
    checkIfFeatureIsEnabledGlobally = mocks.emailsDisabled;
  },
}));
vi.mock("@calcom/prisma", () => ({ prisma: {}, default: {} }));
vi.mock("../src/renderEmail", () => ({
  default: async (_template: string, props: { joinLink: string }) => `<a href="${props.joinLink}">Join</a>`,
}));
vi.mock("../lib/utils/team-invite-utils", () => ({ getSubject: () => "Join Acme" }));

const TOKEN = "s3cr3ttoken";
const JOIN_LINK = `https://cal.test/signup?token=${TOKEN}`;
const SERVER_TEXT = "mailbox-says-no";

type Behaviour = "accept" | "refuse" | "silent" | "stall-after-greeting";

const servers: Server[] = [];
const sockets: Socket[] = [];

async function startSmtpStub(behaviour: Behaviour) {
  const state = { connections: 0, closed: 0 };
  const server = createServer((socket) => {
    sockets.push(socket);
    state.connections += 1;
    socket.on("close", () => (state.closed += 1));
    socket.on("error", () => undefined);
    if (behaviour === "silent") return;
    socket.write("220 stub ESMTP\r\n");
    if (behaviour === "stall-after-greeting") return;

    let inData = false;
    let buffer = "";
    socket.on("data", (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split("\r\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (inData) {
          if (line !== ".") continue;
          inData = false;
          socket.write(
            behaviour === "refuse" ? `550 ${SERVER_TEXT}: ${JOIN_LINK}\r\n` : "250 queued as stub\r\n"
          );
        } else if (/^DATA/i.test(line)) {
          inData = true;
          socket.write("354 go ahead\r\n");
        } else if (/^QUIT/i.test(line)) {
          socket.end("221 bye\r\n");
        } else {
          socket.write("250 ok\r\n");
        }
      }
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { port: (server.address() as AddressInfo).port, state, server };
}

const transportForms = {
  object: (port: number) => ({ host: "127.0.0.1", port, secure: false }),
  "URL string": (port: number) => `smtp://127.0.0.1:${port}`,
};

function invite(to = "new@example.com") {
  return new TeamInviteEmail({ to, joinLink: JOIN_LINK } as ConstructorParameters<typeof TeamInviteEmail>[0]);
}

class OtherEmail extends BaseEmail {
  protected async getNodeMailerPayload() {
    return { to: "new@example.com", from: "Cal <no-reply@cal.test>", subject: "Other", text: "hi" };
  }
}

describe("TeamInviteEmail delivery", () => {
  let logged: unknown[][];

  beforeEach(() => {
    vi.stubEnv("INTEGRATION_TEST_MODE", "");
    mocks.emailsDisabled.mockResolvedValue(false);
    logged = [];
    for (const method of ["log", "warn", "error", "info", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        logged.push(args);
      });
    }
  });

  afterEach(async () => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    for (const socket of sockets.splice(0)) socket.destroy();
    await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
  });

  // Serialised with every own property, so a nested message or reply can't hide from the check.
  const logText = () =>
    JSON.stringify(logged, (_key, value) =>
      value instanceof Error
        ? Object.fromEntries(Object.getOwnPropertyNames(value).map((k) => [k, value[k as keyof Error]]))
        : value
    );

  const expectNothingSensitiveLogged = () => {
    expect(logText()).not.toContain(TOKEN);
    expect(logText()).not.toContain("/signup");
    expect(logText()).not.toContain(SERVER_TEXT);
  };

  describe.each(Object.entries(transportForms))("with the %s transport", (_name, toTransport) => {
    it("resolves when the server accepts the message", async () => {
      const { port, state } = await startSmtpStub("accept");
      mocks.transport = toTransport(port);
      await expect(invite().sendEmail()).resolves.toBeDefined();
      expect(state.connections).toBe(1);
    });

    it("rejects a refused message and logs only its codes", async () => {
      const { port } = await startSmtpStub("refuse");
      mocks.transport = toTransport(port);

      const failure = await invite()
        .sendEmail()
        .catch((error: Error) => error);

      expect(failure).toMatchObject({ message: "Email was not sent", code: "EMESSAGE", responseCode: 550 });
      expect(logged).toEqual([["SEND_TEAM_INVITE_EMAIL_ERROR", { code: "EMESSAGE", responseCode: 550 }]]);
      expectNothingSensitiveLogged();
    });

    it("rejects when nothing is listening", async () => {
      const { port, server } = await startSmtpStub("accept");
      await new Promise((resolve) => server.close(resolve));
      mocks.transport = toTransport(port);
      await expect(invite().sendEmail()).rejects.toThrow("Email was not sent");
    });

    it("rejects within 25 seconds when the server never answers, and closes the connection", async () => {
      const { port, state } = await startSmtpStub("silent");
      mocks.transport = toTransport(port);
      const started = Date.now();
      await expect(invite().sendEmail()).rejects.toMatchObject({ code: "ETIMEDOUT" });
      expect(Date.now() - started).toBeLessThan(25_000);
      await vi.waitFor(() => expect(state.closed).toBe(1));
    }, 30_000);
  });

  it("gives up at the overall deadline when nodemailer's own limits have not fired", async () => {
    const { port, state } = await startSmtpStub("stall-after-greeting");
    mocks.transport = { ...transportForms.object(port), socketTimeout: 600_000 };
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const sending = invite()
      .sendEmail()
      .catch((error: Error) => error);
    while (state.connections === 0) await new Promise((resolve) => setImmediate(resolve));
    await vi.advanceTimersByTimeAsync(EMAIL_SEND_DEADLINE_MS);

    await expect(sending).resolves.toMatchObject({ code: "ETIMEDOUT" });
  });

  it("rejects when the emails kill switch is on", async () => {
    mocks.emailsDisabled.mockResolvedValue(true);
    await expect(invite().sendEmail()).rejects.toMatchObject({ code: "EMAILS_DISABLED" });
  });

  it("rejects an @sms.cal.com address without logging it", async () => {
    await expect(invite("123@sms.cal.com").sendEmail()).rejects.toMatchObject({
      code: "UNDELIVERABLE_ADDRESS",
    });
    expect(logText()).not.toContain("123@sms.cal.com");
  });

  it("still resolves in integration test mode", async () => {
    vi.stubEnv("INTEGRATION_TEST_MODE", "true");
    await expect(invite().sendEmail()).resolves.toBeDefined();
  });

  describe("other emails", () => {
    it("still resolve when the server refuses them", async () => {
      const { port, state } = await startSmtpStub("refuse");
      mocks.transport = transportForms.object(port);
      await expect(new OtherEmail().sendEmail()).resolves.toBe("send mail async");
      expect(state.connections).toBe(1);
    });

    it("still resolve when the kill switch is on", async () => {
      mocks.emailsDisabled.mockResolvedValue(true);
      await expect(new OtherEmail().sendEmail()).resolves.toBeDefined();
    });
  });
});

describe("withConnectionLimits", () => {
  it("keeps limits already set on an object or in a URL", () => {
    expect(withConnectionLimits({ host: "mail", greetingTimeout: 1 })).toMatchObject({
      greetingTimeout: 1,
      socketTimeout: 15_000,
    });
    expect(withConnectionLimits("smtps://u:p@mail:465?greetingTimeout=1")).toBe(
      "smtps://u:p@mail:465?greetingTimeout=1&dnsTimeout=10000&connectionTimeout=10000&socketTimeout=15000"
    );
  });
});
