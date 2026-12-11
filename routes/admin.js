import { Router } from "express";
import { requireAdmin } from "../middleware/adminAuth.js";
import { showAdminLogin, adminLogin, adminLogout } from "../controllers/adminAuthController.js";
import { dashboard, plans, activeInvestments, signals, activeSignals } from "../controllers/adminController.js";

const router = Router();
router.get("/adminlogin/remedy", showAdminLogin);
router.post("/adminlogin/login", adminLogin);
router.get("/admin/login", showAdminLogin);
router.post("/admin/login", adminLogin);
router.post("/adminlogin/logout", adminLogout);
router.get("/adminlogin/dashboard", (req, res) => req.session?.adminId ? res.redirect("/admin/dashboard") : res.redirect("/adminlogin/remedy"));
router.use("/admin", requireAdmin);
router.get("/admin/dashboard", dashboard);
router.get("/admin/dashboard/plans", plans);
router.get("/admin/dashboard/active-investments", activeInvestments);
router.get("/admin/dashboard/signals", signals);
router.get("/admin/dashboard/activesignals", activeSignals);
export default router;
