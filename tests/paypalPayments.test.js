import test from "node:test";
import assert from "node:assert/strict";
import { paypalAmountValue } from "../services/paypalPayments.js";

test("PayPal amount is formatted to two decimal places", function () {
  assert.equal(paypalAmountValue(12), "12.00");
  assert.equal(paypalAmountValue(12.345), "12.35");
});

test("PayPal amount validation rejects zero, negative, non-finite and excessive amounts", function () {
  assert.throws(function () { paypalAmountValue(0); }, /invalid/);
  assert.throws(function () { paypalAmountValue(-1); }, /invalid/);
  assert.throws(function () { paypalAmountValue(Number.NaN); }, /invalid/);
  assert.throws(function () { paypalAmountValue(100000001); }, /invalid/);
});
