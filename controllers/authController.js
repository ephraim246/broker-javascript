import { validRegistrationPassword } from "../public/js/registrationPolicy.js";
import bcrypt from "bcryptjs";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { getPool } from "../database/pool.js";
import { REGISTRATION_COUNTRIES } from "../data/countries.js";

const REGISTRATION_CURRENCIES = {
  USD:"$", EUR:"€", GBP:"£", JPY:"¥", CHF:"CHF", CAD:"$", AUD:"$", NZD:"$",
  CNY:"¥", HKD:"$", SGD:"$", KRW:"₩", INR:"₹", THB:"฿", MYR:"RM", PHP:"₱",
  IDR:"Rp", VND:"₫", ZAR:"R", NGN:"₦", EGP:"£", KES:"KSh", GHS:"₵",
  AED:"د.إ", SAR:"﷼", QAR:"﷼", KWD:"د.ك", BHD:"د.ب", ILS:"₪", TRY:"₺",
  NOK:"kr", SEK:"kr", DKK:"kr", PLN:"zł", CZK:"Kč", HUF:"Ft", RUB:"₽",
  UAH:"₴", BRL:"R$", MXN:"$", ARS:"$", CLP:"$", COP:"$", PEN:"S/.",
  BTC:"BTC", ETH:"ETH"
};
import { createEmailVerificationUrl, emailVerificationEnabled, isValidEmailVerificationLink } from "../services/emailVerification.js";
import { sendVerificationEmail, sendPasswordResetEmail, sendWelcomeEmail } from "../services/mailer.js";
import { isValidFortifyPassword } from "./profileController.js";
import { getSessionMaxAge } from "../services/sessionLifetime.js";
import { loginAttemptKey, loginThrottleStatus, recordFailedLogin, clearLoginAttempts } from "../services/loginRateLimiter.js";
import { captchaView, passesCaptcha } from "../services/recaptcha.js";

const verificationResendAttempts = new Map();

function redirectWithLoginFlash(req, res, next, message) {
  req.session.flash = { message };
  req.session.save(error => {
    if (error) return next(error);
    return res.redirect("/login");
  });
}

export async function isPasswordResetTokenValid(token, storedHash) {
  if (!token || !storedHash) return false;
  const stored = String(storedHash);
  if (/^[a-f0-9]{64}$/i.test(stored)) {
    const actual = createHash("sha256").update(String(token)).digest("hex");
    const expected = Buffer.from(stored, "hex");
    const supplied = Buffer.from(actual, "hex");
    return expected.length === supplied.length && timingSafeEqual(expected, supplied);
  }
  if (stored.startsWith("$2a$") || stored.startsWith("$2b$") || stored.startsWith("$2y$")) {
    const compatibleHash = stored.startsWith("$2y$") ? "$2a$" + stored.slice(4) : stored;
    return bcrypt.compare(String(token), compatibleHash);
  }
  return false;
}

export async function showLogin(req, res, next) {
  try {
    const [rows] = await getPool().query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    res.render("auth/login", { title: "Sign In", ...captchaView(rows[0]), settings: rows[0] || {}, formData: {} });
  } catch (error) { next(error); }
}

export async function login(req, res, next) {
  try {
    const loginIdentifier = String(req.body.email || "").trim();
    const password = String(req.body.password || "");
    const remember = ["on", "true", "1"].includes(String(req.body.remember || "").toLowerCase());
    const attemptKey = loginAttemptKey(loginIdentifier, req.ip);
    const throttle = loginThrottleStatus(attemptKey);
    if (!throttle.allowed) {
      return redirectWithLoginFlash(req, res, next, "Too many sign-in attempts. Please try again in " + throttle.retryAfterSeconds + " seconds.");
    }
    const [[config]] = await getPool().query("SELECT captcha,capt_sitekey,capt_secret FROM settings WHERE id=1");
    if (!config || !await passesCaptcha(config, req)) {
      return redirectWithLoginFlash(req, res, next, "Complete Google reCAPTCHA and try again.");
    }
    const [rows] = await getPool().query(
      "SELECT * FROM users WHERE LOWER(email) = LOWER(?) OR LOWER(username) = LOWER(?) LIMIT 1",
      [loginIdentifier, loginIdentifier]
    );
    const user = rows[0];
    if (!user || !(await bcrypt.compare(password, user.password))) {
      recordFailedLogin(attemptKey);
      return redirectWithLoginFlash(req, res, next, "The email/username or password is incorrect. Please check your details and try again.");
    }
    clearLoginAttempts(attemptKey);
    if (user.status !== "active") {
      return redirectWithLoginFlash(req, res, next, "Your account is not active. Please contact support.");
    }

    const [[settings]] = await getPool().query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    const mustVerifyEmail = emailVerificationEnabled(settings) && !user.email_verified_at;

    if (user.two_factor_secret) {
      req.session.regenerate(error => {
        if (error) return next(error);
        req.session.pendingTwoFactorUserId = user.id;
        req.session.pendingTwoFactorAt = Date.now();
        req.session.twoFactorAttempts = 0;
        req.session.twoFactorAttemptStartedAt = Date.now();
        req.session.twoFactorEmailPending = Boolean(mustVerifyEmail);
        req.session.pendingTwoFactorRemember = remember;
        return req.session.save(saveError => {
          if (saveError) return next(saveError);
          return res.redirect("/two-factor-challenge");
        });
      });
      return;
    }

    req.session.regenerate(error => {
      if (error) return next(error);
      req.session.userId = user.id;
      req.session.cookie.maxAge = getSessionMaxAge(remember);
      if (mustVerifyEmail) {
        req.session.flash = { message: "Please verify your email address before opening your dashboard." };
        return req.session.save(saveError => {
          if (saveError) return next(saveError);
          return res.redirect("/verify-email");
        });
      }
      return req.session.save(saveError => {
        if (saveError) return next(saveError);
        return res.redirect("/dashboard");
      });
    });
  } catch (error) { next(error); }
}

export async function showRegister(req, res, next) {
  try {
    const [rows] = await getPool().query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    res.render("auth/register", { title: "Create Account", settings: rows[0] || {}, currencies: REGISTRATION_CURRENCIES, countries: REGISTRATION_COUNTRIES, formData: {}, errors: {}, ...captchaView(rows[0]) });
  } catch (error) { next(error); }
}

export async function register(req, res, next) {
  let connection;
  let transactionStarted = false;

  try {
    const { name, username, email, phone, country, password, password_confirmation } = req.body;
    const normalizedName = String(name || "").trim();
    const normalizedUsername = String(username || "").trim();
    const normalizedEmail = String(email || "").trim().toLowerCase();
    const normalizedPhone = String(phone || "").trim();

    if (!normalizedName || !normalizedUsername || !normalizedEmail || !normalizedPhone ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) ||
        !validRegistrationPassword(password, password_confirmation) || !req.body.agree) {
      req.session.flash = { message: "Complete all required fields, enter a valid email, accept the terms, and enter matching passwords of at least 12 characters (max 72 bytes) with uppercase, lowercase, a number and a special character." };
      return res.redirect("/register");
    }

    if (!REGISTRATION_COUNTRIES.some(item => item.name === country) ||
        !Object.values(REGISTRATION_CURRENCIES).includes(req.body.currency)) {
      req.session.flash = { message: "Choose your country and currency." };
      return res.redirect("/register");
    }
    const [[settings]] = await getPool().query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    if (!settings || !await passesCaptcha(settings, req)) {
      req.session.flash = { message: "Complete Google reCAPTCHA and try again." };
      return res.redirect("/register");
    }
    connection = await getPool().getConnection();
    await connection.beginTransaction();
    transactionStarted = true;

    const [existing] = await connection.query(
      "SELECT id FROM users WHERE LOWER(email) = LOWER(?) OR LOWER(username) = LOWER(?) LIMIT 1",
      [normalizedEmail, normalizedUsername]
    );
    if (existing.length) {
      await connection.rollback();
      transactionStarted = false;
      req.session.flash = { message: "That email address or username is already registered." };
      return res.redirect("/register");
    }

    let referrerId = null;
    const refName = req.session.refBy || req.body.ref_by;
    if (refName) {
      const [sponsors] = await connection.query(
        "SELECT id FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1",
        [String(refName).trim()]
      );
      referrerId = sponsors[0]?.id || null;
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const currency = req.body.currency || req.body.s_currency || "$";
    const [created] = await connection.query(
      "INSERT INTO users (name, email, phone, username, country, ref_by, status, currency, password, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, NOW(), NOW())",
      [normalizedName, normalizedEmail, normalizedPhone, normalizedUsername, country || null, referrerId, currency, passwordHash]
    );
    await connection.query(
      "INSERT INTO crypto_accounts (user_id, created_at, updated_at) VALUES (?, NOW(), NOW())",
      [created.insertId]
    );

    await connection.commit();
    transactionStarted = false;

    const userId = created.insertId;
    delete req.session.refBy;

    try {
      await sendWelcomeEmail({ id: userId, name: normalizedName, email: normalizedEmail }, settings?.site_name || "Broker");
    } catch (welcomeError) {
      // The account is already committed; a mail-server outage must not undo registration.
      console.error("Registration welcome email failed:", welcomeError.message);
    }

    let verificationEmailSent = false;
    let verificationEmailError = null;
    if (emailVerificationEnabled(settings)) {
      try {
        const verificationUrl = createEmailVerificationUrl({ id: userId, email: normalizedEmail });
        await sendVerificationEmail({ id: userId, name: normalizedName, email: normalizedEmail }, settings?.site_name || "Broker", verificationUrl);
        verificationEmailSent = true;
      } catch (mailError) {
        verificationEmailError = mailError;
        console.error("Registration verification email failed:", mailError.message);
      }
    }

    req.session.regenerate(error => {
      if (error) return next(error);
      req.session.userId = userId;
      if (emailVerificationEnabled(settings)) {
        req.session.flash = verificationEmailSent
          ? { message: "Your account was created. Check your inbox for the secure verification link." }
          : { message: "Your account was created, but the verification email could not be sent. Check the mail settings or contact support, then try resending." };
        return req.session.save(saveError => {
          if (saveError) return next(saveError);
          return res.redirect("/verify-email");
        });
      }
      if (verificationEmailError) console.error(verificationEmailError);
      return req.session.save(saveError => {
        if (saveError) return next(saveError);
        return res.redirect("/dashboard");
      });
    });
  } catch (error) {
    if (connection && transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        error.rollbackError = rollbackError;
      }
    }
    next(error);
  } finally {
    if (connection) connection.release();
  }
}

export async function showVerifyEmail(req, res, next) {
  try {
    if (!req.session?.userId) return res.redirect("/login");
    const [[user]] = await getPool().query("SELECT id, name, email, email_verified_at FROM users WHERE id = ? LIMIT 1", [req.session.userId]);
    if (!user) return res.redirect("/login");
    const [[settings]] = await getPool().query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    if (!emailVerificationEnabled(settings) || user.email_verified_at) return res.redirect("/dashboard");
    return res.render("auth/verify-email", { title: "Verify Your Email Address", settings: settings || {}, user });
  } catch (error) { next(error); }
}

export async function resendVerificationEmail(req, res, next) {
  try {
    if (!req.session?.userId) return res.redirect("/login");
    const [[user]] = await getPool().query("SELECT id, name, email, email_verified_at FROM users WHERE id = ? LIMIT 1", [req.session.userId]);
    if (!user) return res.redirect("/login");
    if (user.email_verified_at) return res.redirect("/dashboard");

    const now = Date.now();
    const key = String(user.id) + ":" + String(req.ip || "unknown");
    const attempts = verificationResendAttempts.get(key) || { startedAt: now, count: 0 };
    if (now - attempts.startedAt >= 60_000) {
      attempts.startedAt = now;
      attempts.count = 0;
    }
    if (attempts.count >= 6) {
      req.session.flash = { message: "Too many verification emails requested. Please wait one minute before trying again." };
      return res.redirect("/verify-email");
    }
    attempts.count += 1;
    verificationResendAttempts.set(key, attempts);

    const [[settings]] = await getPool().query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    if (!emailVerificationEnabled(settings)) return res.redirect("/dashboard");
    const verificationUrl = createEmailVerificationUrl(user);
    await sendVerificationEmail(user, settings?.site_name || "Broker", verificationUrl);
    req.session.flash = { success: "A new verification link has been sent. It expires in 60 minutes." };
    return res.redirect("/verify-email");
  } catch (error) {
    console.error("Resending verification email failed:", error.message);
    req.session.flash = { message: "The verification email could not be sent. Please try again later or contact support." };
    return res.redirect("/verify-email");
  }
}

export async function verifyEmail(req, res, next) {
  try {
    const [[user]] = await getPool().query("SELECT id, email, email_verified_at FROM users WHERE id = ? LIMIT 1", [req.params.id]);
    if (!user) return res.status(404).send("This verification link is invalid or has expired.");

    let valid = false;
    try {
      valid = isValidEmailVerificationLink(user, req.params, req.query);
    } catch (signatureError) {
      return res.status(503).send("Email verification is not configured correctly. Please contact support.");
    }
    if (!valid) return res.status(403).send("This verification link is invalid or has expired.");

    if (!user.email_verified_at) {
      await getPool().query(
        "UPDATE users SET email_verified_at = NOW(), updated_at = NOW() WHERE id = ? AND email = ? AND email_verified_at IS NULL",
        [user.id, user.email]
      );
    }

    req.session.flash = { success: "Your email address has been verified. You can now sign in and continue." };
    if (String(req.session.userId || "") === String(user.id)) return res.redirect("/dashboard");
    return res.redirect("/login");
  } catch (error) { next(error); }
}

export function logout(req, res, next) {
  req.session.destroy(error => {
    if (error) return next(error);
    res.clearCookie("connect.sid");
    res.redirect("/login");
  });
}


export async function showForgotPassword(req, res, next) {
  try {
    const [[settings]] = await getPool().query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    return res.render("auth/forgot-password", { title: "Forgot Password", settings: settings || {}, formData: {}, errors: {} });
  } catch (error) { next(error); }
}

export async function requestPasswordReset(req, res, next) {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      req.session.flash = { message: "Enter a valid email address." };
      return res.redirect("/forgot-password");
    }

    const [[user]] = await getPool().query(
      "SELECT id, name, email FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1",
      [email]
    );

    // Keep the response identical whether or not the account exists.
    if (user) {
      const [[recentRequest]] = await getPool().query(
        "SELECT email FROM password_resets WHERE LOWER(email) = LOWER(?) AND created_at >= DATE_SUB(NOW(), INTERVAL 60 SECOND) LIMIT 1",
        [user.email]
      );
      if (!recentRequest) {
        const token = randomBytes(32).toString("hex");
        const tokenHash = await bcrypt.hash(token, 12);
        await getPool().query("DELETE FROM password_resets WHERE LOWER(email) = LOWER(?)", [user.email]);
        await getPool().query(
          "INSERT INTO password_resets (email, token, created_at) VALUES (?, ?, NOW())",
          [user.email, tokenHash]
        );

        const [[settings]] = await getPool().query("SELECT site_name FROM settings WHERE id = 1 LIMIT 1");
        const rawBaseUrl = String(process.env.APP_URL || "");
        const baseUrl = rawBaseUrl.endsWith("/") ? rawBaseUrl.slice(0, -1) : rawBaseUrl;
        if (!baseUrl) throw new Error("APP_URL must be configured to send password reset links.");
        const resetUrl = baseUrl + "/reset-password/" + encodeURIComponent(token) + "?email=" + encodeURIComponent(user.email);
        try {
          await sendPasswordResetEmail(user, settings?.site_name || "Broker", resetUrl);
        } catch (mailError) {
          await getPool().query("DELETE FROM password_resets WHERE LOWER(email) = LOWER(?)", [user.email]);
          throw mailError;
        }
      }
    }

    req.session.flash = { success: "If an account matches that email address, a password reset link will be sent shortly." };
    return res.redirect("/forgot-password");
  } catch (error) { next(error); }
}

export async function showResetPassword(req, res, next) {
  try {
    const email = String(req.query.email || "").trim().toLowerCase();
    const token = String(req.params.token || req.query.token || "");
    if (!email || !/^[a-f0-9]{64}$/i.test(token)) {
      req.session.flash = { message: "This password reset link is invalid or has expired." };
      return res.redirect("/forgot-password");
    }
    const [[stored]] = await getPool().query(
      "SELECT email, token FROM password_resets WHERE LOWER(email) = LOWER(?) AND created_at >= DATE_SUB(NOW(), INTERVAL 60 MINUTE) LIMIT 1",
      [email]
    );
    if (!stored || !(await isPasswordResetTokenValid(token, stored.token))) {
      req.session.flash = { message: "This password reset link is invalid or has expired." };
      return res.redirect("/forgot-password");
    }
    const [[settings]] = await getPool().query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    return res.render("auth/reset-password", { title: "Reset Password", settings: settings || {}, email, token, errors: {} });
  } catch (error) { next(error); }
}

export async function resetPassword(req, res, next) {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const token = String(req.body.token || "");
    const password = String(req.body.password || "");
    const confirmation = String(req.body.password_confirmation || "");
    if (!isValidFortifyPassword(password) || password !== confirmation) {
      req.session.flash = { message: "Passwords must match, contain at least 8 characters, and include uppercase, lowercase, and a number." };
      return res.redirect("/reset-password/" + encodeURIComponent(token) + "?email=" + encodeURIComponent(email));
    }
    if (!/^[a-f0-9]{64}$/i.test(token)) {
      req.session.flash = { message: "This password reset link is invalid or has expired." };
      return res.redirect("/forgot-password");
    }

    const connection = await getPool().getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.query(
        "SELECT email, token FROM password_resets WHERE LOWER(email) = LOWER(?) AND created_at >= DATE_SUB(NOW(), INTERVAL 60 MINUTE) LIMIT 1 FOR UPDATE",
        [email]
      );
      const stored = rows[0];
      if (!stored || !(await isPasswordResetTokenValid(token, stored.token))) {
        await connection.rollback();
        req.session.flash = { message: "This password reset link is invalid or has expired." };
        return res.redirect("/forgot-password");
      }
      const passwordHash = await bcrypt.hash(password, 12);
      await connection.query("UPDATE users SET password = ?, updated_at = NOW() WHERE LOWER(email) = LOWER(?)", [passwordHash, email]);
      await connection.query("DELETE FROM password_resets WHERE LOWER(email) = LOWER(?)", [email]);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    req.session.flash = { success: "Your password has been reset. Please sign in." };
    return res.redirect("/login");
  } catch (error) { next(error); }
}
