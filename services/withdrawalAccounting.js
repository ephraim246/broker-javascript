// A user-request withdrawal is initially debited from account_bal.
// Rejections must return the same amount to that same balance.
export function withdrawalRefundBalanceColumn(deductionOption) {
  return deductionOption === "userRequest" ? "account_bal" : null;
}

export function shouldConsumeWithdrawalOtp(sendOtpEmail) {
  return sendOtpEmail === "Yes";
}
