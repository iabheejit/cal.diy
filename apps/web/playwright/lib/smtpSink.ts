import net from "node:net";
import process from "node:process";

export const REFUSED_MAILBOX_PREFIX = "refused-";

/**
 * Team invites only succeed when a mail server accepts them, so the journey brings its own. It accepts
 * everything except mailboxes starting with REFUSED_MAILBOX_PREFIX and records who was written to.
 */
export async function startSmtpSink() {
  const accepted: string[] = [];
  const sockets = new Set<net.Socket>();

  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());

    let buffer = "";
    let inData = false;
    let recipient = "";
    socket.write("220 sink ready\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      let end = buffer.indexOf("\r\n");
      while (end !== -1) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        end = buffer.indexOf("\r\n");

        if (inData) {
          if (line !== ".") continue;
          inData = false;
          accepted.push(recipient);
          socket.write("250 queued\r\n");
          continue;
        }

        const rcpt = /^RCPT TO:<([^>]*)>/i.exec(line);
        if (rcpt) {
          recipient = rcpt[1];
          const refused = recipient.startsWith(REFUSED_MAILBOX_PREFIX);
          socket.write(refused ? "550 no such mailbox\r\n" : "250 ok\r\n");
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

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(Number(process.env.EMAIL_SERVER_PORT), process.env.EMAIL_SERVER_HOST, resolve);
  });

  return {
    accepted,
    stop: async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
