import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

process.env.APP_URL = "https://broker.example";
process.env.APP_KEY = "";
process.env.EMAIL_VERIFICATION_SECRET = "test-only-email-verification-secret";

const {
  createEmailVerificationUrl,
  isValidEmailVerificationLink,
  emailVerificationEnabled
} = await import("../services/emailVerification.js");

test("a valid signed verification URL is accepted", function () {
  const user = { id: 42, email: "Trader@example.com" };
  const url = new URL(createEmailVerificationUrl(user));
  const parts = url.pathname.split("/");
  const params = { id: parts[3], hash: parts[4] };
  assert.equal(isValidEmailVerificationLink(user, params, Object.fromEntries(url.searchParams)), true);
});

test("new verification links use Laravel SHA-1 email route hashes", function () {
  const user = { id: 42, email: "Trader@example.com" };
  const url = new URL(createEmailVerificationUrl(user));
  const actualHash = url.pathname.split("/")[4];
  const expectedHash = crypto.createHash("sha1").update("Trader@example.com").digest("hex");
  assert.equal(actualHash, expectedHash);
});

test("previous JavaScript SHA-256 verification links remain valid until expiry", function () {
  const user = { id: 42, email: "Trader@example.com" };
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const hash = crypto.createHash("sha256").update(user.email.toLowerCase()).digest("hex");
  const pathname = "/email/verify/" + user.id + "/" + hash;
  const payload = new URL(process.env.APP_URL).origin + pathname + "?expires=" + expires;
  const signature = crypto.createHmac("sha256", process.env.EMAIL_VERIFICATION_SECRET).update(payload).digest("hex");
  assert.equal(isValidEmailVerificationLink(user, { id: "42", hash }, { expires: String(expires), signature }), true);
});

test("Laravel APP_KEY takes priority for signed verification URLs", function () {
  const previousKey = process.env.APP_KEY;
  process.env.APP_KEY = "laravel-compatible-test-application-key-123456";
  const user = { id: 42, email: "trader@example.com" };
  const url = new URL(createEmailVerificationUrl(user));
  const payload = url.origin + url.pathname + "?expires=" + url.searchParams.get("expires");
  const expected = crypto.createHmac("sha256", process.env.APP_KEY).update(payload).digest("hex");
  assert.equal(url.searchParams.get("signature"), expected);
  if (previousKey === undefined) delete process.env.APP_KEY;
  else process.env.APP_KEY = previousKey;
});

test("a modified signature is rejected", function () {
  const user = { id: 42, email: "trader@example.com" };
  const url = new URL(createEmailVerificationUrl(user));
  const parts = url.pathname.split("/");
  const params = { id: parts[3], hash: parts[4] };
  const query = Object.fromEntries(url.searchParams);
  query.signature = "0".repeat(64);
  assert.equal(isValidEmailVerificationLink(user, params, query), false);
});

test("an expired verification URL is rejected", function () {
  const user = { id: 42, email: "trader@example.com" };
  const url = new URL(createEmailVerificationUrl(user));
  const parts = url.pathname.split("/");
  const params = { id: parts[3], hash: parts[4] };
  const query = Object.fromEntries(url.searchParams);
  query.expires = String(Math.floor(Date.now() / 1000) - 1);
  assert.equal(isValidEmailVerificationLink(user, params, query), false);
});

test("verification setting recognizes Laravel true values", function () {
  assert.equal(emailVerificationEnabled({ enable_verification: "true" }), true);
  assert.equal(emailVerificationEnabled({ enable_verification: 1 }), true);
  assert.equal(emailVerificationEnabled({ enable_verification: "false" }), false);
});

test("a link cannot be used after the account email changes", function () {
  const originalUser = { id: 42, email: "trader@example.com" };
  const url = new URL(createEmailVerificationUrl(originalUser));
  const parts = url.pathname.split("/");
  const params = { id: parts[3], hash: parts[4] };
  const changedUser = { id: 42, email: "changed@example.com" };
  assert.equal(isValidEmailVerificationLink(changedUser, params, Object.fromEntries(url.searchParams)), false);
});

test("a link is rejected when the configured application origin changes", function () {
  const user = { id: 42, email: "trader@example.com" };
  const url = new URL(createEmailVerificationUrl(user));
  const parts = url.pathname.split("/");
  const params = { id: parts[3], hash: parts[4] };
  process.env.APP_URL = "https://attacker.example";
  assert.equal(isValidEmailVerificationLink(user, params, Object.fromEntries(url.searchParams)), false);
  process.env.APP_URL = "https://broker.example";
});

test("example placeholder signing secrets are rejected", function () {
  const previousSecret = process.env.EMAIL_VERIFICATION_SECRET;
  process.env.EMAIL_VERIFICATION_SECRET = "replace-with-a-different-long-random-secret";
  assert.throws(function () {
    createEmailVerificationUrl({ id: 42, email: "trader@example.com" });
  }, /at least 32 characters/);
  process.env.EMAIL_VERIFICATION_SECRET = previousSecret;
});

test("unsigned query parameters invalidate a verification URL", function () {
  const user = { id: 42, email: "trader@example.com" };
  const url = new URL(createEmailVerificationUrl(user));
  const parts = url.pathname.split("/");
  const params = { id: parts[3], hash: parts[4] };
  const query = Object.fromEntries(url.searchParams);
  query.redirect = "https://attacker.example";
  assert.equal(isValidEmailVerificationLink(user, params, query), false);
});
