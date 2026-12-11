import { Router } from "express";
import { requireUser } from "../middleware/auth.js";
import { dashboard, profilePage, depositsPage, tradingHistoryPage, accountHistoryPage, page } from "../controllers/userController.js";
import { updateProfile, updateAccount, updatePassword, updateEmailPreferences, addUsername } from "../controllers/profileController.js";
import { getPool } from "../database/pool.js";
import { requestWithdrawalOtp, verifyWithdrawalCode, completeWithdrawal } from "../controllers/withdrawalController.js";
import { getDepositMethod, startDeposit, showPayment, saveDeposit, uploadDepositProof } from "../controllers/depositController.js";
import { joinTrade, joinInvestmentPlan, cancelInvestment } from "../controllers/investmentController.js";
import { transferToUser, applyForLoan, viewLoans } from "../controllers/transferLoanController.js";
import { userNotifications, showUserNotification, markUserNotificationRead, markAllUserNotificationsRead, deleteUserNotification, userUnreadCount } from "../controllers/notificationController.js";
import { submitKyc, uploadKycDocuments } from "../controllers/kycController.js";
import { assetBalancePage, swapHistory, assetPrice, exchangeCurrencies, cryptoBalance } from "../controllers/exchangeController.js";
import { saveTradingAccount, deleteTradingAccount, renewTradingAccount } from "../controllers/subscriptionController.js";
import { tradeMarkets, instrumentsByType, searchInstruments, singleInstrument, monitorTrade } from "../controllers/tradeController.js";
import { placeBid } from "../controllers/bidController.js";
import { buyNft } from "../controllers/buyController.js";
import { nftGallery, myNfts, showNft, createNftPage, mintNft, uploadNftImage, makeNftAvailable } from "../controllers/userNftController.js";

const router = Router();
router.use("/dashboard", requireUser);
router.get("/dashboard", dashboard);
router.get("/dashboard/account-settings", profilePage);
router.get("/dashboard/accountdetails", profilePage);
router.get("/dashboard/support", page("user.support", "Support"));
router.get("/dashboard/verify-account", page("user.verifyaccount", "Verify Account"));
router.post("/dashboard/verifyaccount", uploadKycDocuments, submitKyc);
router.get("/dashboard/deposits", depositsPage);
router.get("/dashboard/tradinghistory", tradingHistoryPage);
router.get("/dashboard/accounthistory", accountHistoryPage);
router.get("/dashboard/withdrawals", async (req, res, next) => {
  try {
    const [wmethods] = await getPool().query("SELECT * FROM wdmethods WHERE (type = 'withdrawal' OR type = 'both') AND status = 'enabled' ORDER BY id DESC");
    const [withdrawals] = await getPool().query("SELECT * FROM withdrawals WHERE user = ? ORDER BY id DESC", [req.user.id]);
    res.render("user/withdrawals", { title: "Withdraw Your funds", wmethods, withdrawals });
  } catch (error) { next(error); }
});
router.post("/dashboard/enter-amount", (req, res) => {
  req.session.paymentmethod = req.body.method;
  res.redirect("/dashboard/withdraw-funds");
});
router.get("/dashboard/withdraw-funds", async (req, res, next) => {
  try {
    const [rows] = await getPool().query("SELECT * FROM wdmethods WHERE name = ? LIMIT 1", [req.session.paymentmethod || ""]);
    const method = rows[0];
    if (!method) return res.redirect("/dashboard/withdrawals");
    res.render("user/withdraw", { title: "Complete Withdrawal Request", payment_mode: req.session.paymentmethod, default: method.defaultpay === "yes", methodtype: method.methodtype === "crypto" ? "crypto" : "currency" });
  } catch (error) { next(error); }
});
router.get("/dashboard/getotp", requestWithdrawalOtp);
router.post("/dashboard/userwithdrawal", verifyWithdrawalCode);
router.post("/dashboard/completewithdrawal", completeWithdrawal);
router.get("/dashboard/get-method/:id", getDepositMethod);
router.post("/dashboard/newdeposit", startDeposit);
router.get("/dashboard/payment", showPayment);
router.post("/dashboard/savedeposit", uploadDepositProof, saveDeposit);
router.post("/dashboard/submit-stripe-payment", (req, res) => { req.session.flash = { message: "Stripe payments are not enabled until the Stripe integration and webhook verification are ported. No payment was processed." }; res.status(501).json({ error: "Stripe integration unavailable" }); });
router.post("/dashboard/joinplan", joinTrade);
router.post("/dashboard/joininvestmentplan", joinInvestmentPlan);
router.get("/dashboard/cancel-plan/:id", cancelInvestment);
router.post("/dashboard/transfertouser", transferToUser);
router.get("/dashboard/loan", page("user.loan", "Loan Application"));
router.post("/dashboard/loan", applyForLoan);
router.get("/dashboard/viewloan", viewLoans);
router.get("/dashboard/notification", userNotifications);
router.get("/dashboard/notifications", userNotifications);
router.get("/dashboard/notifications/count", userUnreadCount);
router.get("/dashboard/notifications/:id", showUserNotification);
router.post("/dashboard/notifications/mark-read", markUserNotificationRead);
router.post("/dashboard/notifications/mark-all-read", markAllUserNotificationsRead);
router.post("/dashboard/notifications/delete", deleteUserNotification);
router.get("/dashboard/subtrade", async (req, res, next) => { try { const [accounts] = await getPool().query("SELECT * FROM mt4_details WHERE client_id = ? ORDER BY id DESC", [req.user.id]); res.render("user.subtrade", { title: "MT4 Trading Subscription", accounts }); } catch (error) { next(error); } });
router.post("/dashboard/savemt4details", saveTradingAccount);
router.get("/dashboard/delsubtrade/:id", deleteTradingAccount);
router.get("/dashboard/renew/subscription/:id", renewTradingAccount);
router.get("/dashboard/nfts", nftGallery);
router.get("/dashboard/nfts/create", createNftPage);
router.post("/dashboard/nfts", uploadNftImage, mintNft);
router.get("/dashboard/nfts/my", myNfts);
router.get("/dashboard/nfts/:id", showNft);
router.post("/dashboard/nfts/:id/sell", makeNftAvailable);
router.post("/dashboard/nfts/:nftId/bid", placeBid);
router.post("/dashboard/nfts/:nftId/buy", buyNft);
router.get("/dashboard/trade", tradeMarkets);
router.get("/dashboard/trade/search", searchInstruments);
router.get("/dashboard/trade/type/:type", instrumentsByType);
router.get("/dashboard/trade/:id", singleInstrument);
router.get("/dashboard/trade/monitor/:tradeId", monitorTrade);
router.get("/dashboard/asset-balance", assetBalancePage);
router.get("/dashboard/swap-history", swapHistory);
router.get("/dashboard/asset-price/:base/:quote/:amount", assetPrice);
router.post("/dashboard/exchange", exchangeCurrencies);
router.get("/dashboard/balances/:coin", cryptoBalance);
router.get("/dashboard/properties", async (req, res, next) => {
  try {
    const [properties] = await getPool().query("SELECT * FROM properties");
    const [owned] = await getPool().query("SELECT plan FROM tp__transactions WHERE user = ? AND type = 'Property'", [req.user.id]);
    res.render("user.properties", { title: "Tesla Marketplace", properties, purchased: owned.map(row => row.plan) });
  } catch (error) { next(error); }
});
router.post("/dashboard/addusername", addUsername);
router.post("/dashboard/profileinfo", updateProfile);
router.put("/dashboard/updateacct", updateAccount);
router.put("/dashboard/updatepass", updatePassword);
router.put("/dashboard/update-email-preference", updateEmailPreferences);
export default router;
