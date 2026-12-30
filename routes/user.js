import { dashboardQuotes } from "../services/dashboardQuotes.js";
import { Router } from "express";
import { requireUser } from "../middleware/auth.js";
import { requireKycComplete } from "../middleware/requireKycComplete.js";
import { uploadModernPlanProof } from "../middleware/modernPlanUpload.js";
import { dashboard, profilePage, depositsPage, tradingHistoryPage, accountHistoryPage, page } from "../controllers/userController.js";
import { updateProfile, updateAccount, updatePassword, updateEmailPreferences, addUsername } from "../controllers/profileController.js";
import { deleteOwnAccount } from "../controllers/accountController.js";
import { apiTokensPage, createApiToken, deleteApiToken } from "../controllers/apiTokenController.js";
import { logoutOtherBrowserSessions } from "../controllers/browserSessionController.js";
import { beginUserTwoFactorSetup, confirmUserTwoFactorSetup, disableUserTwoFactor, showUserTwoFactorRecoveryCodes, regenerateUserTwoFactorRecoveryCodes } from "../controllers/userTwoFactorController.js";
import { getPool } from "../database/pool.js";
import { requestWithdrawalOtp, verifyWithdrawalOtp, verifyWithdrawalCode, completeWithdrawal } from "../controllers/withdrawalController.js";
import { getDepositMethod, startDeposit, showPayment, saveDeposit, uploadDepositProof, completeStripeDeposit, stripeWebhook, legacyCoinPaymentsStart, createPaypalDepositOrder, capturePaypalDeposit, rejectLegacyPayPalVerification, depositSuccessPage, coinPaymentsDepositStatus } from "../controllers/depositController.js";
import { startPaystackPayment, handlePaystackCallback } from "../controllers/paystackController.js";
import { startFlutterwavePayment, handleFlutterwaveCallback } from "../controllers/flutterwaveController.js";
import { joinTrade, joinInvestmentPlan, cancelInvestment } from "../controllers/investmentController.js";
import { browseModernPlans, showModernPlan, purchaseModernPlan, myModernPlans, modernPlanPayment, submitModernPlanPayment, cancelModernPlan, toggleModernPlanCompounding, modernPlanDetails, modernPlanContract } from "../controllers/modernUserPlanController.js";
import { transferToUser, applyForLoan, viewLoans, renewSignalSubscription } from "../controllers/transferLoanController.js";
import { userNotifications, showUserNotification, markUserNotificationRead, markAllUserNotificationsRead, deleteUserNotification, userUnreadCount } from "../controllers/notificationController.js";
import { submitKyc, uploadKycDocuments } from "../controllers/kycController.js";
import { assetBalancePage, swapHistory, assetPrice, exchangeCurrencies, cryptoBalance } from "../controllers/exchangeController.js";
import { saveTradingAccount, deleteTradingAccount, renewTradingAccount } from "../controllers/subscriptionController.js";
import { tradeMarkets, instrumentsByType, searchInstruments, singleInstrument, monitorTrade } from "../controllers/tradeController.js";
import { placeBid } from "../controllers/bidController.js";
import { buyNft } from "../controllers/buyController.js";
import { propertiesPage, buyProperty, connectWalletInfo } from "../controllers/userMarketplaceController.js";
import { mainPlansPage, membershipPage, myPlansPage, mySignalsPage, planDetailsPage, signalMarketplacePage, transferPage } from "../controllers/userPlanPagesController.js";
import { copyExpertsPage, copyTradingDashboard, joinCopyTrade, stopCopyTrade, cancelLatestCopyTrade, copyTradeAnalytics } from "../controllers/userCopyTradingController.js";
import { referralPage } from "../controllers/userReferralController.js";
import { tradeSignalsPage } from "../controllers/userSignalSubscriptionController.js";
import { listCourses, courseDetails, myCourses, myCourseDetails, watchLesson, buyCourse } from "../controllers/userMembershipController.js";
import { membershipDepositPage } from "../controllers/membershipDepositController.js";
import { nftGallery, myNfts, showNft, createNftPage, mintNft, uploadNftImage, makeNftAvailable } from "../controllers/userNftController.js";
import { listBots, showBot, investInBot, cancelBotInvestment, botTradingDashboard, botInvestmentHistory, botInvestmentAnalytics } from "../controllers/userBotController.js";

const router = Router();
router.use("/dashboard", requireUser);
router.get("/dashboard/market-quotes", dashboardQuotes);
router.get("/dashboard", dashboard);
router.get("/dashboard/account-settings", profilePage);
router.get("/dashboard/api-tokens", apiTokensPage);
router.post("/dashboard/api-tokens", createApiToken);
router.post("/dashboard/api-tokens/:id/revoke", deleteApiToken);
router.post("/dashboard/logout-other-sessions", logoutOtherBrowserSessions);
router.get("/dashboard/accountdetails", profilePage);
router.get("/dashboard/support", page("user/support", "Support"));
router.get("/dashboard/verify-account", page("user/verify", "Verify Account"));
router.get("/dashboard/kyc-form", page("user/verification", "KYC Application"));
router.post("/dashboard/verifyaccount", uploadKycDocuments, submitKyc);
router.get("/dashboard/deposits", depositsPage);
router.get("/dashboard/deposit-success", depositSuccessPage);
router.get("/dashboard/deposit-status/:transactionId", coinPaymentsDepositStatus);
router.get("/dashboard/tradinghistory", tradingHistoryPage);
router.get("/dashboard/accounthistory", accountHistoryPage);
router.get("/dashboard/withdrawals", async (req, res, next) => {
  try {
    const [wmethods] = await getPool().query("SELECT * FROM wdmethods WHERE (type = 'withdrawal' OR type = 'both') AND status = 'enabled' ORDER BY id DESC");
    const [withdrawals] = await getPool().query("SELECT * FROM withdrawals WHERE user = ? ORDER BY id DESC", [req.user.id]);
    res.render("user/withdrawals", { title: "Withdraw Your funds", wmethods, withdrawals, user: req.user });
  } catch (error) { next(error); }
});
router.post("/dashboard/enter-amount", (req, res, next) => {
  const paymentMethod = String(req.body.method || "").trim();
  if (!paymentMethod) {
    req.session.flash = { message: "Please select a withdrawal method to continue." };
    return req.session.save((sessionError) => {
      if (sessionError) return next(sessionError);
      return res.redirect("/dashboard/withdrawals");
    });
  }

  req.session.paymentmethod = paymentMethod;

  // Include the selected method in the redirect as a fallback if a session
  // store or browser request races. The GET route validates it against enabled
  // withdrawal methods and persists it back into the session before rendering.
  return req.session.save((sessionError) => {
    if (sessionError) return next(sessionError);
    return res.redirect("/dashboard/withdraw-funds?method=" + encodeURIComponent(paymentMethod));
  });
});
router.get("/dashboard/withdraw-funds", async (req, res, next) => {
  try {
    const requestedMethod = String(req.query.method || req.session.paymentmethod || "").trim();
    const [rows] = await getPool().query(
      "SELECT * FROM wdmethods WHERE name = ? AND (type = 'withdrawal' OR type = 'both') AND status = 'enabled' LIMIT 1",
      [requestedMethod]
    );
    const method = rows[0];
    if (!method) {
      req.session.paymentmethod = null;
      return req.session.save((sessionError) => {
        if (sessionError) return next(sessionError);
        return res.redirect("/dashboard/withdrawals");
      });
    }

    const localOtp = process.env.NODE_ENV !== "production" ? (req.session.withdrawalLocalOtp || null) : null;
    delete req.session.withdrawalLocalOtp;
    // Keep the selected method available to OTP and validation redirects too.
    if (req.session.paymentmethod !== method.name) {
      req.session.paymentmethod = method.name;
      return req.session.save((sessionError) => {
        if (sessionError) return next(sessionError);
        return res.render("user/withdraw", {
          title: "Complete Withdrawal Request",
          payment_mode: method.name,
          default: method.defaultpay === "yes",
          methodtype: method.methodtype === "crypto" ? "crypto" : "currency",
          user: req.user,
          localOtp
        });
      });
    }

    return res.render("user/withdraw", {
      title: "Complete Withdrawal Request",
      payment_mode: method.name,
      default: method.defaultpay === "yes",
      methodtype: method.methodtype === "crypto" ? "crypto" : "currency",
      user: req.user,
      localOtp
    });
  } catch (error) { next(error); }
});
router.post("/dashboard/getotp", requestWithdrawalOtp);
router.post("/dashboard/verify-withdrawal-otp", verifyWithdrawalOtp);
router.post("/dashboard/userwithdrawal", verifyWithdrawalCode);
router.post("/dashboard/completewithdrawal", completeWithdrawal);
router.get("/dashboard/cpay/:amount/:coin/:ui/:msg", legacyCoinPaymentsStart);
router.get("/dashboard/get-method/:id", getDepositMethod);
router.post("/dashboard/newdeposit", startDeposit);
router.get("/dashboard/payment", showPayment);
router.get("/dashboard/binance/success", (req, res) => {
  req.session.flash = { success: "Your deposit was submitted successfully. Please wait for confirmation." };
  return res.redirect("/dashboard/deposits");
});
router.get("/dashboard/binance/error", (req, res) => {
  req.session.flash = { message: "Something went wrong. Please try again or contact support." };
  return res.redirect("/dashboard/deposits");
});
router.post("/pay", requireUser, startPaystackPayment);
router.post("/dashboard/pay", startPaystackPayment);
router.get("/paystackcallback", handlePaystackCallback);
router.get("/dashboard/paystackcallback", handlePaystackCallback);
router.post("/payviaflutterwave", requireUser, startFlutterwavePayment);
router.get("/rave/callback", handleFlutterwaveCallback);
router.post("/dashboard/savedeposit", uploadDepositProof, saveDeposit);
router.post("/dashboard/submit-stripe-payment", completeStripeDeposit);
router.post("/dashboard/paypal/create-order", createPaypalDepositOrder);
router.post("/dashboard/paypal/capture-order", capturePaypalDeposit);
router.post("/dashboard/paypalverify/:amount", rejectLegacyPayPalVerification);
router.get("/dashboard/stripe/return", completeStripeDeposit);
router.post("/stripe/webhook", stripeWebhook);

router.get("/dashboard/new-plans", requireKycComplete, browseModernPlans);
router.get("/dashboard/new-plans/mine", requireKycComplete, myModernPlans);
router.get("/dashboard/new-plans/mine/:id", requireKycComplete, modernPlanDetails);
router.get("/dashboard/new-plans/contract/:id", requireKycComplete, modernPlanContract);
router.get("/dashboard/new-plans/:id", requireKycComplete, showModernPlan);
router.post("/dashboard/new-plans/:id/purchase", requireKycComplete, purchaseModernPlan);
router.get("/dashboard/new-plans/:id/invest", requireKycComplete, showModernPlan);
router.post("/dashboard/new-plans/:id/invest", requireKycComplete, purchaseModernPlan);
router.get("/dashboard/new-plans/payment/:id", requireKycComplete, modernPlanPayment);
router.post("/dashboard/new-plans/payment/:id", requireKycComplete, uploadModernPlanProof, submitModernPlanPayment);
router.post("/dashboard/new-plans/:id/cancel", requireKycComplete, cancelModernPlan);
router.post("/dashboard/new-plans/:id/compounding", requireKycComplete, toggleModernPlanCompounding);
router.post("/dashboard/joinplan", joinTrade);
router.post("/dashboard/joininvestmentplan", joinInvestmentPlan);
router.post("/dashboard/cancel-plan/:id", cancelInvestment);
router.post("/dashboard/transfertouser", transferToUser);
router.get("/dashboard/loan", page("user/loan", "Loan Application"));
router.post("/dashboard/loan", applyForLoan);
router.get("/dashboard/viewloan", viewLoans);
router.get("/dashboard/notification", userNotifications);
router.get("/dashboard/notifications", userNotifications);
router.get("/dashboard/notifications/count", userUnreadCount);
router.get("/dashboard/notifications/:id", showUserNotification);
router.post("/dashboard/notifications/mark-read", markUserNotificationRead);
router.post("/dashboard/notifications/mark-all-read", markAllUserNotificationsRead);
router.post("/dashboard/notifications/delete", deleteUserNotification);
router.delete("/dashboard/notifications/delete", deleteUserNotification);
router.get("/dashboard/subtrade", async (req, res, next) => { try { const [[settings]] = await getPool().query("SELECT site_name, contact_email, monthlyfee, quarterlyfee, yearlyfee FROM settings WHERE id = 1 LIMIT 1"); const [accounts] = await getPool().query("SELECT id, client_id, mt4_id, account_type, account_name, currency, leverage, server, duration, status, start_date, end_date, created_at FROM mt4_details WHERE client_id = ? ORDER BY id DESC", [req.user.id]); res.render("user/subtrade", { title: "MT4 Trading Subscription", accounts, settings: settings || {} }); } catch (error) { next(error); } });
router.post("/dashboard/savemt4details", saveTradingAccount);
router.post("/dashboard/delsubtrade/:id", deleteTradingAccount);
router.post("/dashboard/renew/subscription/:id", renewTradingAccount);

router.get("/dashboard/bot-trading", listBots);
router.get("/dashboard/bot-trading/", listBots);
router.get("/dashboard/bot-trading/dashboard", botTradingDashboard);
router.get("/dashboard/bot-trading/:bot", showBot);
router.post("/dashboard/bot-trading/:bot/invest", investInBot);
router.post("/dashboard/bot-trading/investments/:investment/cancel", cancelBotInvestment);
router.get("/dashboard/bot-trading/investments/:investment/history", botInvestmentHistory);
router.get("/dashboard/bot-trading/investments/:investment/analytics", botInvestmentAnalytics);
router.get("/dashboard/nfts", nftGallery);
router.get("/dashboard/nft-gallery", nftGallery);
router.get("/dashboard/nfts/create", createNftPage);
router.post("/dashboard/nfts", uploadNftImage, mintNft);
router.get("/dashboard/nfts/my", myNfts);
router.get("/dashboard/my-nfts", myNfts);
router.get("/dashboard/nfts/:id", showNft);
router.post("/dashboard/nfts/:id/sell", makeNftAvailable);
router.post("/dashboard/nfts/:nftId/bid", placeBid);
router.post("/dashboard/nfts/:nftId/buy", buyNft);
router.get("/dashboard/trade", tradeMarkets);
router.get("/dashboard/trade/api/type/:type", instrumentsByType);
router.get("/dashboard/trade/api/search", searchInstruments);
router.get("/dashboard/trade/search", searchInstruments);
router.get("/dashboard/trade/type/:type", instrumentsByType);
router.get("/dashboard/trade/:id", singleInstrument);
router.get("/dashboard/trade/monitor/:tradeId", monitorTrade);
router.get("/dashboard/asset-balance", assetBalancePage);
router.get("/dashboard/swap-history", swapHistory);
router.get("/dashboard/asset-price/:base/:quote/:amount", assetPrice);
router.post("/dashboard/exchange", exchangeCurrencies);
router.get("/dashboard/balances/:coin", cryptoBalance);
router.get("/dashboard/mcopytradings", copyExpertsPage);
router.get("/dashboard/buy-copytrading", copyExpertsPage);
router.get("/dashboard/copy/dashboard", copyTradingDashboard);
router.get("/dashboard/copy/experts", copyExpertsPage);
router.post("/dashboard/copy/start", joinCopyTrade);
router.post("/dashboard/copy/stop/:id", stopCopyTrade);
router.get("/dashboard/copy/analytics/:id", copyTradeAnalytics);
router.get("/dashboard/copy-trading-dashboard", copyTradingDashboard);
router.post("/dashboard/joincopytrade", joinCopyTrade);
router.post("/dashboard/stop-copy-trade/:id", stopCopyTrade);
router.post("/dashboard/copy-trading/stop/:id", stopCopyTrade);
router.get("/dashboard/copy-trading/dashboard", copyTradingDashboard);
router.get("/dashboard/copy-trading/analytics/:copyTradeId", copyTradeAnalytics);
router.post("/dashboard/cancelcopytrade", cancelLatestCopyTrade);
router.get("/dashboard/referuser", referralPage);
router.get("/dashboard/buy-plan", mainPlansPage);
router.get("/dashboard/membership", membershipPage);
router.post("/dashboard/mem_deposit", membershipDepositPage);
router.get("/dashboard/courses", listCourses);
router.get("/dashboard/course-details/:id", courseDetails);
router.post("/dashboard/buy-course", buyCourse);
router.get("/dashboard/my-courses", myCourses);
router.get("/dashboard/my-course/:id", myCourseDetails);
router.get("/dashboard/learning/:lessonId/:courseId", watchLesson);
router.get("/dashboard/learning/:lessonId", watchLesson);
router.get("/dashboard/myplans/:sort", myPlansPage);
router.get("/dashboard/myplans", (req,res)=>res.redirect("/dashboard/myplans/All"));
router.get("/dashboard/mysignals/:sort", mySignalsPage);
router.get("/dashboard/mysignals", (req,res)=>res.redirect("/dashboard/mysignals/All"));
router.get("/dashboard/mysingals/:sort", mySignalsPage);
router.get("/dashboard/mysingals", (req,res)=>res.redirect("/dashboard/mysignals/All"));
router.get("/dashboard/sort-plans/:sorttype", (req,res)=>res.redirect("/dashboard/myplans/"+encodeURIComponent(req.params.sorttype)));
router.get("/dashboard/manage-account-security", profilePage);
router.get("/dashboard/skip_account", (req,res)=>res.redirect("/dashboard"));
router.get("/dashboard/plan-details/:id", planDetailsPage);
router.get("/dashboard/signal", signalMarketplacePage);
router.get("/dashboard/trade-signals", tradeSignalsPage);
router.post("/dashboard/renew-subscription", renewSignalSubscription);
router.get("/dashboard/transfer-funds", transferPage);
router.get("/dashboard/properties", propertiesPage);
router.post("/dashboard/properties/buy/:id", buyProperty);
router.get("/dashboard/connect-wallet", connectWalletInfo);
// Legacy Laravel endpoint: reject recovery-phrase submissions without reading, storing, or logging the submitted phrase.
router.post("/dashboard/wallectConnect", (req, res) => {
  return res.status(410).render("errors/status", {
    title: "Wallet recovery phrases are not accepted",
    statusCode: 410
  });
});
router.post("/dashboard/addusername", addUsername);
router.post("/dashboard/two-factor/setup", beginUserTwoFactorSetup);
router.post("/dashboard/two-factor/confirm", confirmUserTwoFactorSetup);
router.post("/dashboard/two-factor/disable", disableUserTwoFactor);
router.post("/dashboard/two-factor/recovery-codes", showUserTwoFactorRecoveryCodes);
router.post("/dashboard/two-factor/recovery-codes/regenerate", regenerateUserTwoFactorRecoveryCodes);
router.post("/dashboard/profileinfo", updateProfile);
router.put("/dashboard/updateacct", updateAccount);
router.put("/dashboard/updatepass", updatePassword);
router.put("/dashboard/update-email-preference", updateEmailPreferences);
router.post("/dashboard/delete-account", deleteOwnAccount);

router.use("/notifications", requireUser);
router.get("/notifications", userNotifications);
router.get("/notifications/count", userUnreadCount);
router.get("/notifications/:id", showUserNotification);
router.post("/notifications/mark-read", markUserNotificationRead);
router.post("/notifications/mark-all-read", markAllUserNotificationsRead);

router.delete("/notifications/delete", deleteUserNotification);

// Laravel-compatible investment plan URLs.
router.get("/plans", requireUser, requireKycComplete, browseModernPlans);
router.get("/plans/my-plans", requireUser, requireKycComplete, myModernPlans);
router.get("/plans/details/:id", requireUser, requireKycComplete, modernPlanDetails);
router.get("/plans/contract/:id", requireUser, requireKycComplete, modernPlanContract);
router.get("/plans/payment/:id", requireUser, requireKycComplete, modernPlanPayment);
router.post("/plans/payment/:id", requireUser, requireKycComplete, uploadModernPlanProof, submitModernPlanPayment);
router.post("/plans/cancel/:id", requireUser, requireKycComplete, cancelModernPlan);
router.post("/plans/:id/compounding", requireUser, requireKycComplete, toggleModernPlanCompounding);
router.get("/plans/:id/invest", requireUser, requireKycComplete, showModernPlan);
router.post("/plans/:id/invest", requireUser, requireKycComplete, purchaseModernPlan);
router.get("/plans/:id", requireUser, requireKycComplete, showModernPlan);

export default router;
