import dotenv from "dotenv";
dotenv.config();

import bcrypt from "bcryptjs";
import { getPool } from "../database/pool.js";

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("This local admin bootstrap is disabled in production.");
  }
  const firstName = String(process.env.LOCAL_ADMIN_FIRST_NAME || "").trim();
  const lastName = String(process.env.LOCAL_ADMIN_LAST_NAME || "").trim();
  const email = String(process.env.LOCAL_ADMIN_EMAIL || "").trim().toLowerCase();
  const password = String(process.env.LOCAL_ADMIN_PASSWORD || "");
  if (!firstName || !lastName || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email) || password.length < 12) {
    throw new Error("Set LOCAL_ADMIN_FIRST_NAME, LOCAL_ADMIN_LAST_NAME, LOCAL_ADMIN_EMAIL and a LOCAL_ADMIN_PASSWORD of at least 12 characters in your local .env file.");
  }
  const pool = getPool();
  try {
    const [[existing]] = await pool.query("SELECT id FROM admins WHERE email = ? LIMIT 1", [email]);
    if (existing) throw new Error("An administrator with this email already exists. No changes were made.");
    const hash = await bcrypt.hash(password, 12);
    await pool.query(
      "INSERT INTO admins (firstName, lastName, email, password, status, type, enable_2fa, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', 'admin', 'disabled', NOW(), NOW())",
      [firstName, lastName, email, hash]
    );
    console.log("Local administrator created. Remove LOCAL_ADMIN_PASSWORD from .env after confirming you can sign in.");
  } finally {
    await pool.end();
  }
}

main().catch(function (error) {
  console.error(error.message);
  process.exitCode = 1;
});
