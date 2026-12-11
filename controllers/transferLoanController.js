import bcrypt from "bcryptjs";
import { getPool } from "../database/pool.js";

export async function transferToUser(req, res, next) {
  const amount = Number(req.body.amount);
  const recipient = String(req.body.email || "").trim();
  if (!Number.isFinite(amount) || amount <= 0 || !recipient) {
    return res.status(400).json({ status: 419, message: "Enter a valid recipient and amount." });
  }
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [[sender]] = await connection.query("SELECT * FROM users WHERE id = ? FOR UPDATE", [req.user.id]);
    const [[receiver]] = await connection.query("SELECT * FROM users WHERE email = ? OR username = ? LIMIT 1 FOR UPDATE", [recipient, recipient]);
    const [[settings]] = await connection.query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    const [[settingsCont]] = await connection.query("SELECT * FROM settings_conts WHERE id = 1 LIMIT 1");
    if (!sender || !receiver) {
      await connection.rollback();
      return res.status(419).json({ status: 419, message: "No user with this email address exists." });
    }
    const validPassword = await bcrypt.compare(String(req.body.password || ""), sender.password);
    if (!validPassword) {
      await connection.rollback();
      return res.status(419).json({ status: 419, message: "Incorrect Password" });
    }
    if (sender.id === receiver.id) {
      await connection.rollback();
      return res.status(419).json({ status: 419, message: "You cannot send funds to yourself" });
    }
    if (receiver.status !== "active") {
      await connection.rollback();
      return res.status(419).json({ status: 419, message: "The recipient account is not active." });
    }
    const fee = amount * Number(settingsCont?.transfer_charges || 0) / 100;
    const debit = amount + fee;
    if (Number(sender.account_bal || 0) < debit) {
      await connection.rollback();
      return res.status(419).json({ status: 419, message: "Insufficient Funds" });
    }
    await connection.query("UPDATE users SET account_bal = account_bal - ?, updated_at = NOW() WHERE id = ?", [debit, sender.id]);
    await connection.query("UPDATE users SET account_bal = account_bal + ?, updated_at = NOW() WHERE id = ?", [amount, receiver.id]);
    await connection.query("INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, ?, ?, 'Fund Transfer', NOW(), NOW()), (?, ?, ?, 'Fund Transfer', NOW(), NOW())", [
      sender.id, "Transferred to " + receiver.name, amount,
      receiver.id, "Received from " + sender.name, amount
    ]);
    await connection.commit();
    return res.json({ status: 200, message: "Transfer Completed, Refreshing page" });
  } catch (error) {
    try { await connection.rollback(); } catch {}
    next(error);
  } finally { connection.release(); }
}

export async function applyForLoan(req, res, next) {
  try {
    const amount = Number(req.body.amount);
    const income = Number(req.body.income);
    const purpose = String(req.body.purpose || "").trim();
    const duration = String(req.body.duration || "").trim();
    const facility = String(req.body.facility || "").trim();
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(income) || income < 0 || !purpose || !duration || !facility) {
      req.session.flash = { message: "Complete all loan application fields with valid amounts." };
      return res.redirect("/dashboard/loan");
    }
    await getPool().query(
      "INSERT INTO loans (user, amount, income, purpose, duration, facility, active, inv_duration, activated_at, last_growth, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'Pending', ?, NOW(), NOW(), NOW(), NOW())",
      [req.user.id, amount, income, purpose, duration, facility, duration]
    );
    req.session.flash = { success: "You have successfully applied for a loan. Your loan is currently pending." };
    return res.redirect("/dashboard/viewloan");
  } catch (error) { next(error); }
}

export async function viewLoans(req, res, next) {
  try {
    const [loans] = await getPool().query("SELECT * FROM loans WHERE user = ? ORDER BY id DESC", [req.user.id]);
    return res.render("user/loans", { title: "Applied Loans", loans });
  } catch (error) { next(error); }
}
