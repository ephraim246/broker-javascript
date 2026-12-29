import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { stripeMinorAmount, verifyStripeWebhookSignature } from "../services/stripePayments.js";

test("Stripe amount conversion handles two-decimal currencies", function () {
  assert.equal(stripeMinorAmount(12.34, "USD"), 1234);
});

test("Stripe amount conversion handles zero-decimal currencies", function () {
  assert.equal(stripeMinorAmount(1250, "JPY"), 1250);
});

test("Stripe amount conversion handles three-decimal currencies", function () {
  assert.equal(stripeMinorAmount(1.234, "BHD"), 1234);
});

test("Stripe amount conversion rejects invalid currency and amount", function () {
  assert.throws(function () { stripeMinorAmount(10, "US"); }, /three-letter/);
  assert.throws(function () { stripeMinorAmount(0, "USD"); }, /greater than zero/);
  assert.throws(function () { stripeMinorAmount(1.234, "USD"); }, /too many decimal places/);
});

test("a valid Stripe webhook signature is accepted", function () {
  const secret = "whsec_test_signing_secret";
  const timestamp = Math.floor(Date.now() / 1000);
  const body = Buffer.from(JSON.stringify({ type: "payment_intent.succeeded" }));
  const digest = createHmac("sha256", secret).update(String(timestamp) + "." + body.toString("utf8")).digest("hex");
  const header = "t=" + timestamp + ",v1=" + digest;
  assert.equal(verifyStripeWebhookSignature(body, header, secret), true);
});

test("modified and expired Stripe webhook signatures are rejected", function () {
  const secret = "whsec_test_signing_secret";
  const body = Buffer.from("{\"type\":\"payment_intent.succeeded\"}");
  const now = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", secret).update(String(now) + "." + body.toString("utf8")).digest("hex");
  assert.equal(verifyStripeWebhookSignature(body, "t=" + now + ",v1=" + "0".repeat(64), secret), false);
  assert.equal(verifyStripeWebhookSignature(body, "t=" + (now - 600) + ",v1=" + digest, secret), false);
});
