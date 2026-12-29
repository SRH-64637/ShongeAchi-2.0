/* The settings a deployment needs, and where the site's own address comes from. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadConfig } from "../config.ts";

const production = {
  NODE_ENV: "production",
  DATABASE_URL: "postgresql://x",
  APP_SECRET: "a".repeat(32),
  MAIL_FROM: "Shongeachi <admin@example.com>",
  SMTP_HOST: "smtp.example.com",
};

test("production will not start without its settings", () => {
  assert.throws(() => loadConfig({ NODE_ENV: "production", DATABASE_URL: "postgresql://x" }), /PUBLIC_URL[\s\S]*APP_SECRET/);
});

test("PUBLIC_URL is the site's address, and Render's own address is used when it is not set", () => {
  assert.equal(loadConfig({ ...production, PUBLIC_URL: "https://app.example.org/path" }).publicUrl, "https://app.example.org");
  assert.equal(loadConfig({ ...production, RENDER_EXTERNAL_URL: "https://shongeachi.onrender.com" }).publicUrl, "https://shongeachi.onrender.com");
  // PUBLIC_URL wins, so a custom domain can be used later.
  assert.equal(
    loadConfig({ ...production, PUBLIC_URL: "https://app.example.org", RENDER_EXTERNAL_URL: "https://shongeachi.onrender.com" }).publicUrl,
    "https://app.example.org",
  );
});

test("production is not in demo mode, and mail may be SMTP alone", () => {
  const config = loadConfig({ ...production, PUBLIC_URL: "https://app.example.org" });
  assert.equal(config.demo, false);
  assert.equal(config.host, "0.0.0.0");
  assert.equal(config.mail.smtp?.host, "smtp.example.com");
});
