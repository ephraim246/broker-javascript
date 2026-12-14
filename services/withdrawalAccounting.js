// A user-request withdrawal is initially debited from account_bal.
// Rejections must return the same amount to that same balance.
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
