import test from "node:test";
import assert from "node:assert/strict";
import { calculateLegacyPlanPurchaseBalance, calculateExpectedPlanReturn } from "../services/investmentAccounting.js";

test("legacy plan purchase applies the gift once before subtracting the plan price", function () {
  assert.equal(calculateLegacyPlanPurchaseBalance(100, 10, 30), 80);
});

test("legacy plan purchase without a gift subtracts only the plan price", function () {
  assert.equal(calculateLegacyPlanPurchaseBalance(100, 0, 30), 70);
});

test("legacy plan purchase handles a missing starting balance as zero", function () {
  assert.equal(calculateLegacyPlanPurchaseBalance(null, 0, 30), -30);
});


test("percentage-based plans calculate return from the investment amount", function () {
  assert.equal(calculateExpectedPlanReturn({ min_return: 10, max_return: 20, return_type: "percentage" }, 100), 115);
});

test("fixed-amount plans add the configured fixed return instead of the plan price", function () {
  assert.equal(calculateExpectedPlanReturn({ min_return: 20, max_return: 40, return_type: "fixed_amount", price: 999 }, 100), 130);
});
