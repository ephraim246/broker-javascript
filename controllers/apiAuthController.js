import bcrypt from "bcryptjs";
import { getPool } from "../database/pool.js";

export async function apiRegister(req, res, next) {
  let connection;
  let transactionStarted = false;

  try {
    const { name, email, username, phone, country, password } = req.body;
    const normalizedName = String(name || "").trim();
    const normalizedEmail = String(email || "").trim().toLowerCase();
    const normalizedUsername = String(username || "").trim();
    const normalizedPhone = String(phone || "").trim();
    const normalizedCountry = String(country || "").trim();

    if (
      !normalizedName ||
      !normalizedUsername ||
      !normalizedPhone ||
      !normalizedCountry ||
      !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(normalizedEmail) ||
      typeof password !== "string" ||
      password.length < 8
    ) {
      return res.status(422).json({
        message: "Valid name, email, username, phone, country and password (at least 8 characters) are required.",
        status_code: 422
      });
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
      return res.status(409).json({
        message: "Email or username is already registered.",
        status_code: 409
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const [created] = await connection.query(
      "INSERT INTO users (name, email, username, phone, country, status, password, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'active', ?, NOW(), NOW())",
      [normalizedName, normalizedEmail, normalizedUsername, normalizedPhone, normalizedCountry, passwordHash]
    );

    await connection.query(
      "INSERT INTO crypto_accounts (user_id, created_at, updated_at) VALUES (?, NOW(), NOW())",
      [created.insertId]
    );

    await connection.commit();
    transactionStarted = false;

    return res.status(200).json({
      message: "Registration is successful.",
      status_code: 200
    });
  } catch (error) {
    if (connection && transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        error.rollbackError = rollbackError;
      }
    }

    if (error.code === "ER_NO_SUCH_TABLE" || error.code === "ER_BAD_FIELD_ERROR") {
      return res.status(500).json({
        message: "The configured database schema is missing a required registration table or column.",
        status_code: 500
      });
    }

    return next(error);
  } finally {
    if (connection) connection.release();
  }
}
