import bcrypt from "bcryptjs";
import { getPool } from "../database/pool.js";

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
    req.session.regenerate(error => {
      if (error) return next(error);
      req.session.userId = user.id;
      res.redirect("/dashboard");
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
        !password || password.length < 8 || password !== password_confirmation || !req.body.agree) {
      req.session.flash = { message: "Complete all required fields, accept the terms, and enter matching passwords of at least 8 characters." };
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
    req.session.regenerate(error => {
      if (error) return next(error);
      req.session.userId = userId;
      res.redirect("/dashboard");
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

export function logout(req, res, next) {
  req.session.destroy(error => {
    if (error) return next(error);
    res.clearCookie("connect.sid");
    res.redirect("/login");
  });
}
