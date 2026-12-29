import bcrypt from "bcryptjs";
import { getPool } from "../database/pool.js";

async function tableExists(connection, tableName) {
  const [rows] = await connection.query(
    "SELECT COUNT(*) AS total FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?",
    [tableName]
  );
  return Number(rows[0]?.total || 0) > 0;
}

export async function deleteOwnAccount(req, res, next) {
  let connection;
  let transactionStarted = false;

  try {
    const password = String(req.body.current_password || "");
    if (!password) {
      req.session.flash = { message: "Enter your current password to permanently delete your account." };
      return res.redirect("/dashboard/account-settings");
    }

    const [[user]] = await getPool().query(
      "SELECT id, password FROM users WHERE id = ? LIMIT 1",
      [req.user.id]
    );
    if (!user || !(await bcrypt.compare(password, user.password))) {
      req.session.flash = { message: "The password you entered is incorrect. Your account was not deleted." };
      return res.redirect("/dashboard/account-settings");
    }

    connection = await getPool().getConnection();
    await connection.beginTransaction();
    transactionStarted = true;

    // Match the Laravel DeleteUser action: remove the user's direct financial
    // records and investment-plan rows before deleting the account itself.
    for (const table of ["deposits", "withdrawals", "user_plans"]) {
      if (await tableExists(connection, table)) {
        await connection.query(`DELETE FROM ${table} WHERE user = ?`, [req.user.id]);
      }
    }

    if (await tableExists(connection, "agents")) {
      await connection.query("DELETE FROM agents WHERE agent = ?", [req.user.id]);
    }

    if (await tableExists(connection, "javascript_sessions")) {
      await connection.query("DELETE FROM javascript_sessions WHERE user_id = ?", [req.user.id]);
    }

    if (await tableExists(connection, "sessions")) {
      await connection.query("DELETE FROM sessions WHERE user_id = ?", [req.user.id]);
    }

    if (await tableExists(connection, "personal_access_tokens")) {
      await connection.query(
        "DELETE FROM personal_access_tokens WHERE tokenable_id = ? AND tokenable_type IN ('App\\\\Models\\\\User', 'User')",
        [req.user.id]
      );
    }

    const [deleted] = await connection.query("DELETE FROM users WHERE id = ?", [req.user.id]);
    if (deleted.affectedRows !== 1) {
      throw new Error("The account could not be deleted because it was not found.");
    }

    await connection.commit();
    transactionStarted = false;

    req.session.destroy(function (sessionError) {
      if (sessionError) return next(sessionError);
      res.clearCookie("connect.sid");
      return res.redirect("/");
    });
  } catch (error) {
    if (connection && transactionStarted) {
      try { await connection.rollback(); } catch (rollbackError) { error.rollbackError = rollbackError; }
    }
    next(error);
  } finally {
    if (connection) connection.release();
  }
}
