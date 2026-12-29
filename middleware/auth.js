import { emailVerificationEnabled } from "../services/emailVerification.js";

export async function requireUser(req, res, next) {
  try {
    const userId = req.session?.userId;
    if (!userId) {
      if (req.get("accept")?.includes("application/json")) {
        return res.status(401).json({ success: false, message: "Your login session has expired. Refresh the page and sign in again." });
      }
      return res.redirect("/login");
    }

    const { getPool } = await import("../database/pool.js");
    const [rows] = await getPool().query("SELECT * FROM users WHERE id = ? LIMIT 1", [userId]);
    const user = rows[0];
    if (!user || user.status !== "active") {
      req.session.destroy(() => {});
      if (req.get("accept")?.includes("application/json")) {
        return res.status(401).json({ success: false, message: "This account is no longer active. Please contact support." });
      }
      return res.redirect("/login");
    }

    const [[settings]] = await getPool().query("SELECT enable_verification FROM settings WHERE id = 1 LIMIT 1");
    if (emailVerificationEnabled(settings) && !user.email_verified_at) {
      return res.redirect("/verify-email");
    }

    req.user = user;
    res.locals.user = user;
    res.locals.impersonatingUserId = req.session.impersonatingUserId || null;
    next();
  } catch (error) {
    next(error);
  }
}
