export function calculateLegacyPlanPurchaseBalance(currentBalance, gift, amount) {
  return Number(currentBalance || 0) + Number(gift || 0) - Number(amount || 0);
}
