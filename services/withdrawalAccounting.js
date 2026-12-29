// Laravel's userRequest flow debits account_bal when the request is submitted.
// Its rejection handler mistakenly credits roi instead of account_bal. The JavaScript
// migration deliberately fixes that accounting bug by refunding the original balance.
// AdminApprove withdrawals are not debited at request time; approval deducts to_deduct
// from roi, matching the original Laravel controller. Rejection needs no refund.
export function withdrawalRefundBalanceColumn(deductionOption) {
  return deductionOption === "userRequest" ? "account_bal" : null;
}

export function shouldConsumeWithdrawalOtp(sendOtpEmail) {
  return sendOtpEmail === "Yes";
}

export function isWithdrawalOtpValid({ expected, supplied, expiresAt, now = Date.now() }) {
  return Boolean(expected && supplied && String(expected) === String(supplied) &&
    Number.isFinite(Number(expiresAt)) && Number(expiresAt) > now);
}
