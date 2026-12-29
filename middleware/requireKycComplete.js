import { getPool } from "../database/pool.js";

export async function requireKycComplete(req, res, next) {
  try {
    const user = req.user;
    if (!user) return res.redirect("/login");
    const [[settings]] = await getPool().query(
      "SELECT enable_kyc_registration FROM settings WHERE id = 1 LIMIT 1"
    );
    if (String(settings?.enable_kyc_registration || "").toLowerCase() === "yes" &&
        String(user.account_verify || "") !== "Verified") {
      return res.redirect("/dashboard/verify-account");
    }
    return next();
  } catch (error) {
    return next(error);
  }
}
