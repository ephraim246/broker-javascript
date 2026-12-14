import test from "node:test";
import assert from "node:assert/strict";
import { calculateLegacyPlanPurchaseBalance } from "../services/investmentAccounting.js";

test("legacy plan purchase applies the gift once before subtracting the plan price", function () {
  assert.equal(calculateLegacyPlanPurchaseBalance(100, 10, 30), 80);
});

test("legacy plan purchase without a gift subtracts only the plan price", function () {
  assert.equal(calculateLegacyPlanPurchaseBalance(100, 0, 30), 70);
});

test("legacy plan purchase handles a missing starting balance as zero", function () {
  assert.equal(calculateLegacyPlanPurchaseBalance(null, 0, 30), -30);
});
