import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { verifyCoinPaymentsIpnSignature } from "../services/coinpayments.js";

test("accepts a valid CoinPayments IPN HMAC over the exact raw request body", function () {
  const body = Buffer.from("txn_id=abc123&status=100&amount1=25.00&currency1=USD");
  const secret = "test-coinpayments-ipn-secret";
  const signature = createHmac("sha512", secret).update(body).digest("hex");
  assert.equal(verifyCoinPaymentsIpnSignature(body, signature, secret), true);
});

test("rejects a modified CoinPayments IPN body", function () {
  const original = Buffer.from("txn_id=abc123&status=100");
  const modified = Buffer.from("txn_id=abc123&status=2");
  const secret = "test-coinpayments-ipn-secret";
  const signature = createHmac("sha512", secret).update(original).digest("hex");
  assert.equal(verifyCoinPaymentsIpnSignature(modified, signature, secret), false);
});

test("rejects missing signature, secret, or raw request body", function () {
  assert.equal(verifyCoinPaymentsIpnSignature(Buffer.from("x=1"), "", "secret"), false);
  assert.equal(verifyCoinPaymentsIpnSignature(Buffer.from("x=1"), "signature", ""), false);
  assert.equal(verifyCoinPaymentsIpnSignature(null, "signature", "secret"), false);
});
