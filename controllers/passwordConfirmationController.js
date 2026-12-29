import bcrypt from "bcryptjs";
import { getPool } from "../database/pool.js";

export async function showConfirmPassword(req, res, next) {
  try {
    const [[settings]] = await getPool().query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    return res.render("auth/confirm-password", { title: "Confirm Password", settings: settings || {} });
  } catch (error) { next(error); }
}

export async function confirmPassword(req, res, next) {
  try {
    const password = String(req.body.password || "");
    const [[user]] = await getPool().query("SELECT password FROM users WHERE id = ? LIMIT 1", [req.user.id]);
    if (!user || !(await bcrypt.compare(password, user.password))) {
      req.session.flash = { message: "The password you entered is incorrect." };
      return res.redirect("/user/confirm-password");
    }
    req.session.passwordConfirmedAt = Date.now();
    req.session.flash = { success: "Your password has been confirmed." };
    const intended = String(req.session.passwordConfirmationRedirect || "/dashboard");
    delete req.session.passwordConfirmationRedirect;
    return res.redirect(intended.startsWith("/") && !intended.startsWith("//") ? intended : "/dashboard");
  } catch (error) { next(error); }
}
