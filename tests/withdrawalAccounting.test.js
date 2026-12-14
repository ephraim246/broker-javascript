import test from "node:test";
import assert from "node:assert/strict";
import { withdrawalRefundBalanceColumn } from "../services/withdrawalAccounting.js";

test("rejected user-request withdrawals refund the account balance that was debited", function () {
  assert.equal(withdrawalRefundBalanceColumn("userRequest"), "account_bal");
});

test("admin-approved withdrawals do not receive a rejection refund", function () {
  assert.equal(withdrawalRefundBalanceColumn("AdminApprove"), null);
});
