// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer as createTlsServer } from "node:tls";
import { createTransport } from "nodemailer";
import { afterEach, describe, expect, it } from "vitest";
import { EmailNotSentError } from "./deliverOrThrow";

// Real nodemailer against a local stub: the classification depends on what the library reports.
let server: Server | undefined;

function listen(onConnection: (socket: Socket) => void): Promise<number> {
  server = createServer(onConnection);
  return new Promise((resolve) => {
    server?.listen(0, "127.0.0.1", () => {
      const address = server?.address();
      resolve(typeof address === "object" && address ? address.port : 0);
    });
  });
}

function smtpStub(afterData: (socket: Socket) => void) {
  return (socket: Socket) => {
    let receivingData = false;
    socket.write("220 stub\r\n");
    socket.on("data", (chunk) => {
      const text = chunk.toString();
      if (receivingData) {
        if (text.endsWith("\r\n.\r\n")) afterData(socket);
        return;
      }
      receivingData = text.startsWith("DATA");
      socket.write(receivingData ? "354 go\r\n" : "250 ok\r\n");
    });
  };
}

// Generated for each run, so that no private key is stored in the repository.
function selfSignedCertificate() {
  const directory = mkdtempSync(join(tmpdir(), "smtp-stub-"));
  const keyPath = join(directory, "key.pem");
  const certPath = join(directory, "cert.pem");
  try {
    execFileSync(
      "openssl",
      ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=localhost"].concat([
        "-keyout",
        keyPath,
        "-out",
        certPath,
      ]),
      { stdio: "ignore" }
    );
    return { key: readFileSync(keyPath), cert: readFileSync(certPath) };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

async function failureFrom(port: number, secure = false): Promise<EmailNotSentError> {
  const transport = createTransport({
    host: "127.0.0.1",
    port,
    secure,
    ignoreTLS: !secure,
    greetingTimeout: 200,
    socketTimeout: 500,
  });
  try {
    await transport.sendMail({ from: "a@example.com", to: "b@example.com", text: "hello" });
  } catch (error) {
    return new EmailNotSentError(error);
  }
  throw new Error("The stub accepted the message");
}

describe("EmailNotSentError.mayHaveBeenAccepted", () => {
  afterEach(() => {
    server?.close();
    server = undefined;
  });

  it("is false when nothing is listening", async () => {
    const port = await listen(() => {});
    server?.close();

    await expect(failureFrom(port)).resolves.toMatchObject({ mayHaveBeenAccepted: false });
  });

  it("is false when the server never greets", async () => {
    const port = await listen(() => {});

    await expect(failureFrom(port)).resolves.toMatchObject({ mayHaveBeenAccepted: false });
  });

  it("is false when the server's certificate is not trusted", async () => {
    const tlsServer = createTlsServer(selfSignedCertificate());
    server = tlsServer;
    const port = await new Promise<number>((resolve) => {
      tlsServer.listen(0, "127.0.0.1", () => {
        const address = tlsServer.address();
        resolve(typeof address === "object" && address ? address.port : 0);
      });
    });

    await expect(failureFrom(port, true)).resolves.toMatchObject({
      code: "ESOCKET",
      mayHaveBeenAccepted: false,
    });
  });

  it("is true when the server goes quiet after receiving the message", async () => {
    const port = await listen(smtpStub(() => {}));

    await expect(failureFrom(port)).resolves.toMatchObject({ mayHaveBeenAccepted: true });
  });

  it("is true when the connection drops after the message was received", async () => {
    const port = await listen(smtpStub((socket) => socket.destroy()));

    await expect(failureFrom(port)).resolves.toMatchObject({ mayHaveBeenAccepted: true });
  });

  it("is false when the server answers the message with a refusal", async () => {
    const port = await listen(smtpStub((socket) => socket.write("451 try later\r\n")));

    await expect(failureFrom(port)).resolves.toMatchObject({
      responseCode: 451,
      mayHaveBeenAccepted: false,
    });
  });
});
