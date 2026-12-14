import test from "node:test";
import assert from "node:assert/strict";

process.env.APP_URL = "https://broker.example";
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
