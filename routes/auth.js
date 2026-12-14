import { Router } from "express";
import { showLogin, login, showRegister, register, logout } from "../controllers/authController.js";
import { apiRegister } from "../controllers/apiAuthController.js";
import { getPool } from "../database/pool.js";
import { requireSanctum } from "../middleware/sanctum.js";
import { changeLanguage, switchLanguage, getCurrentLanguage } from "../controllers/languageController.js";
const router = Router();

router.post("/api/register", apiRegister);
router.post("/api/create-account", apiRegister);
router.get("/api/user", requireSanctum, function (req, res) {
  const user = { ...req.user };
  delete user.password;
  return res.json(user);
});
router.post("/language", changeLanguage);
router.get("/language/:locale", switchLanguage);
router.get("/language", getCurrentLanguage);
router.get("/login", showLogin);
router.post("/login", login);
router.get("/register", showRegister);
router.post("/register", register);
router.post("/logout", logout);
router.get("/ref/:username", (req, res) => {
  req.session.refBy = req.params.username;
  res.redirect("/register");
});
export default router;
