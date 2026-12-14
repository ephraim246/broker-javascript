import test from "node:test";
import assert from "node:assert/strict";
import { withdrawalRefundBalanceColumn, shouldConsumeWithdrawalOtp, isWithdrawalOtpValid } from "../services/withdrawalAccounting.js";

test("rejected user-request withdrawals refund the account balance that was debited", function () {
  assert.equal(withdrawalRefundBalanceColumn("userRequest"), "account_bal");
});

test("admin-approved withdrawals do not receive a rejection refund", function () {
  assert.equal(withdrawalRefundBalanceColumn("AdminApprove"), null);
});


test("successful withdrawals consume enabled email OTPs", function () {
  assert.equal(shouldConsumeWithdrawalOtp("Yes"), true);
  assert.equal(shouldConsumeWithdrawalOtp("No"), false);
});


test("withdrawal email OTP must match and remain within its expiry window", function () {
  assert.equal(isWithdrawalOtpValid({ expected: "a1B2c", supplied: "a1B2c", expiresAt: 2000, now: 1000 }), true);
  assert.equal(isWithdrawalOtpValid({ expected: "a1B2c", supplied: "wrong", expiresAt: 2000, now: 1000 }), false);
  assert.equal(isWithdrawalOtpValid({ expected: "a1B2c", supplied: "a1B2c", expiresAt: 1000, now: 1000 }), false);
  assert.equal(isWithdrawalOtpValid({ expected: "a1B2c", supplied: "a1B2c", expiresAt: null, now: 1000 }), false);
});
