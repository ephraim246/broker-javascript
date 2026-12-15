import test from "node:test";
import assert from "node:assert/strict";
import { paypalAmountValue } from "../services/paypalPayments.js";

test("PayPal amount precision follows the selected currency", function () {
  assert.equal(paypalAmountValue(12), "12.00");
  assert.equal(paypalAmountValue(12.34, "USD"), "12.34");
  assert.equal(paypalAmountValue(1250, "JPY"), "1250");
  assert.equal(paypalAmountValue(1.234, "BHD"), "1.234");
});

test("PayPal amount validation rejects invalid and over-precision values", function () {
  assert.throws(function () { paypalAmountValue(0); }, /invalid/);
  assert.throws(function () { paypalAmountValue(-1); }, /invalid/);
  assert.throws(function () { paypalAmountValue(Number.NaN); }, /invalid/);
  assert.throws(function () { paypalAmountValue(100000001); }, /invalid/);
  assert.throws(function () { paypalAmountValue(12.345, "USD"); }, /too many decimal places/);
});
