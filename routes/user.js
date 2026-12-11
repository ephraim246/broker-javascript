import { Router } from "express";
import { requireUser } from "../middleware/auth.js";
import { dashboard, profilePage, depositsPage, tradingHistoryPage, accountHistoryPage, page } from "../controllers/userController.js";
import { updateProfile, updateAccount, updatePassword, updateEmailPreferences } from "../controllers/profileController.js";
import { getPool } from "../database/pool.js";

const router = Router();
router.use("/dashboard", requireUser);
router.get("/dashboard", dashboard);
router.get("/dashboard/account-settings", profilePage);
router.get("/dashboard/accountdetails", page("user.updateacct", "Update account details"));
router.get("/dashboard/support", page("user.support", "Support"));
router.get("/dashboard/deposits", depositsPage);
router.get("/dashboard/tradinghistory", tradingHistoryPage);
router.get("/dashboard/accounthistory", accountHistoryPage);
router.get("/dashboard/withdrawals", page("user.withdrawals", "Withdrawals"));
router.get("/dashboard/notification", page("user.notification", "Notifications"));
router.get("/dashboard/properties", async (req, res, next) => {
  try {
    const [properties] = await getPool().query("SELECT * FROM properties");
    const [owned] = await getPool().query("SELECT plan FROM tp__transactions WHERE user = ? AND type = 'Property'", [req.user.id]);
    res.render("user.properties", { title: "Tesla Marketplace", properties, purchased: owned.map(row => row.plan) });
  } catch (error) { next(error); }
});
router.post("/dashboard/profileinfo", updateProfile);
router.put("/dashboard/updateacct", updateAccount);
router.put("/dashboard/updatepass", updatePassword);
router.put("/dashboard/update-email-preference", updateEmailPreferences);
export default router;
