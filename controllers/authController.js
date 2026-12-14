import bcrypt from "bcryptjs";
import { getPool } from "../database/pool.js";
import { createEmailVerificationUrl, emailVerificationEnabled, isValidEmailVerificationLink } from "../services/emailVerification.js";
import { sendVerificationEmail } from "../services/mailer.js";

const verificationResendAttempts = new Map();

export async function showLogin(req, res, next) {
  try {
    const [rows] = await getPool().query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    res.render("auth/login", { title: "Sign In", settings: rows[0] || {}, formData: {} });
  } catch (error) { next(error); }
}

export async function login(req, res, next) {
  try {
    const loginIdentifier = String(req.body.email || "").trim();
    const password = String(req.body.password || "");
    const [rows] = await getPool().query(
      "SELECT * FROM users WHERE LOWER(email) = LOWER(?) OR LOWER(username) = LOWER(?) LIMIT 1",
      [loginIdentifier, loginIdentifier]
    );
    const user = rows[0];
    if (!user || !(await bcrypt.compare(password, user.password))) {
      req.session.flash = { message: "The provided credentials do not match our records." };
      return res.redirect("/login");
    }
    if (user.status !== "active") {
      req.session.flash = { message: "Your account is not active. Please contact support." };
      return res.redirect("/login");
    }

    const [[settings]] = await getPool().query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    const mustVerifyEmail = emailVerificationEnabled(settings) && !user.email_verified_at;

    req.session.regenerate(error => {
      if (error) return next(error);
      req.session.userId = user.id;
      if (mustVerifyEmail) {
        req.session.flash = { message: "Please verify your email address before opening your dashboard." };
        return res.redirect("/verify-email");
      }
      return res.redirect("/dashboard");
    });
  } catch (error) { next(error); }
}

export async function showRegister(req, res, next) {
  try {
    const [rows] = await getPool().query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    res.render("auth/register", { title: "Create Account", settings: rows[0] || {}, formData: {} });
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
        !password || password.length < 8 || password !== password_confirmation || !req.body.agree) {
      req.session.flash = { message: "Complete all required fields, enter a valid email, accept the terms, and enter matching passwords of at least 8 characters." };
      return res.redirect("/register");
    }

    connection = await getPool().getConnection();

    const [[settings]] = await connection.query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    if (settings?.captcha === "true") {
      req.session.flash = { message: "Registration requires CAPTCHA verification, which has not yet been connected in this JavaScript version." };
      return res.redirect("/register");
    }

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
        return res.redirect("/verify-email");
      }
      if (verificationEmailError) console.error(verificationEmailError);
      return res.redirect("/dashboard");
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
