export function calculateLegacyPlanPurchaseBalance(currentBalance, gift, amount) {
  return Number(currentBalance || 0) + Number(gift || 0) - Number(amount || 0);
}

export function calculateExpectedPlanReturn(plan, amount) {
  const rate = (Number(plan.min_return || 0) + Number(plan.max_return || 0)) / 2;
  return String(plan.return_type || "percentage") === "percentage"
    ? Number(amount) + Number(amount) * rate / 100
    : Number(amount) + rate;
}
