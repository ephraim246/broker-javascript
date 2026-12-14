import { Router } from "express";
import {
  showLogin,
  login,
  showRegister,
  register,
  logout,
  showVerifyEmail,
  resendVerificationEmail,
  verifyEmail,
  showForgotPassword,
  requestPasswordReset,
  showResetPassword,
  resetPassword
} from "../controllers/authController.js";
import { apiRegister } from "../controllers/apiAuthController.js";
import { requireSanctum } from "../middleware/sanctum.js";
import { changeLanguage, switchLanguage, getCurrentLanguage } from "../controllers/languageController.js";
import { socialRedirect, socialCallback } from "../controllers/socialAuthController.js";
import { showUserTwoFactorChallenge, verifyUserTwoFactorChallenge } from "../controllers/userTwoFactorController.js";
import { showConfirmPassword, confirmPassword } from "../controllers/passwordConfirmationController.js";
import { requireUser } from "../middleware/auth.js";

const router = Router();

router.get("/auth/:social/redirect", socialRedirect);
router.get("/auth/:social/callback", socialCallback);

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

router.get("/email/verify/:id/:hash", verifyEmail);
router.get("/verify-email", showVerifyEmail);
router.post("/email/verification-notification", resendVerificationEmail);

router.get("/user/confirm-password", requireUser, showConfirmPassword);
router.post("/user/confirm-password", requireUser, confirmPassword);

router.get("/forgot-password", showForgotPassword);
router.post("/forgot-password", requestPasswordReset);
router.get("/reset-password", showResetPassword);
router.get("/reset-password/:token", showResetPassword);
router.post("/reset-password", resetPassword);

router.get("/two-factor-challenge", showUserTwoFactorChallenge);
router.post("/two-factor-challenge", verifyUserTwoFactorChallenge);

router.get("/login", showLogin);
router.post("/login", login);
router.get("/register", showRegister);
router.post("/register", register);
router.post("/logout", logout);

export default router;
