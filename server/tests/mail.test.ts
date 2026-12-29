/* Email over SMTP: a small fake SMTP server on localhost stands in for Gmail. */
import assert from "node:assert/strict";
import { createServer, type Server } from "node:net";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { canMail, sendMail, type MailConfig } from "../services/mail.ts";

let server: Server;
let port = 0;
let mode: "accept" | "refuse" = "accept";
const messages: string[] = [];

before(async () => {
  server = createServer((socket) => {
    let data = false;
    let text = "";
    socket.write("220 fake ESMTP\r\n");
    socket.on("data", (chunk) => {
      for (const line of chunk.toString().split("\r\n").filter((l, i, a) => l || i < a.length - 1)) {
        if (data) {
          text += line + "\n";
          if (line === ".") {
            data = false;
            messages.push(text);
            socket.write("250 queued\r\n");
          }
        } else if (/^EHLO|^HELO/i.test(line)) socket.write("250 fake\r\n");
        else if (/^MAIL FROM/i.test(line)) socket.write("250 ok\r\n");
        else if (/^RCPT TO/i.test(line)) socket.write(mode === "refuse" ? "550 no such user\r\n" : "250 ok\r\n");
        else if (/^DATA/i.test(line)) {
          data = true;
          text = "";
          socket.write("354 go on\r\n");
        } else if (/^QUIT/i.test(line)) socket.end("221 bye\r\n");
        else if (line) socket.write("250 ok\r\n");
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});
after(() => server.close());

const config = (): MailConfig => ({
  brevoKey: "",
  from: "Shongeachi <admin@example.com>",
  smtp: { host: "127.0.0.1", port, user: "", pass: "" },
});

test("SMTP alone is enough to send mail", () => {
  assert.equal(canMail(config()), true);
  assert.equal(canMail({ ...config(), from: "" }), false);
  assert.equal(canMail({ brevoKey: "", from: "a@b.co" }), false);
});

test("a message goes out over SMTP", async () => {
  mode = "accept";
  assert.equal(await sendMail(config(), "family@example.com", "Hello", "Your visit is booked."), true);
  const last = messages.at(-1) ?? "";
  assert.match(last, /Subject: Hello/);
  assert.match(last, /To: family@example.com/);
  assert.match(last, /Your visit is booked\./);
});

test("a refused address fails at once and is not retried", async () => {
  mode = "refuse";
  const before = Date.now();
  assert.equal(await sendMail(config(), "nobody@example.com", "Hello", "Hi"), false);
  assert.ok(Date.now() - before < 1_500, "a 5xx refusal must not wait for retries");
});
