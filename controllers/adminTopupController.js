import { getPool } from "../database/pool.js";

const buckets = new Map([
  ["balance", ["account_bal"]], ["Deposit", ["account_bal"]],
  ["Bonus", ["bonus", "account_bal"]], ["Ref_Bonus", ["ref_bonus", "account_bal"]],
  ["Profit", ["roi"]]
]);

export async function adminTopup(req, res, next) {
  const id = Number(req.body.user_id);
  const { type, t_type: direction } = req.body;
  const raw = String(req.body.amount ?? "").trim();
  const amount = Number(raw);
  const fields = buckets.get(type);
  const validId = Number.isSafeInteger(id) && id > 0;
  function finish(key, message) {
    req.session.flash = { [key]: message };
    return res.redirect(303, validId ? "/admin/dashboard/viewuser/" + id : "/admin/dashboard/manageusers");
  }
  if (!validId || !fields || !/^\d+(?:\.\d{1,2})?$/.test(raw) || amount <= 0 ||
      !Number.isSafeInteger(Math.round(amount * 100)) || !["Credit","Debit"].includes(direction) ||
      (type === "Deposit" && direction !== "Credit")) {
    return finish("error", "Check the user, operation and amount. Deposits are credit only.");
  }
  let db;
  try {
    db = await getPool().getConnection();
    await db.beginTransaction();
    const [[user]] = await db.query("SELECT * FROM users WHERE id=? FOR UPDATE", [id]);
    if (!user) {
      await db.rollback();
      req.session.flash = {error:"User not found."};
      return res.redirect(303, "/admin/dashboard/manageusers");
    }
    if (direction === "Debit" && fields.some(key => Number(user[key] ?? 0) < amount)) {
      await db.rollback();
      return finish("error", "Insufficient funds in the selected balance.");
    }
    const delta = direction === "Credit" ? amount : -amount;
    const changes = fields.map(key => key + "=COALESCE(" + key + ",0)+?");
    if (type === "Deposit") {
      await db.query("INSERT INTO deposits (user,amount,payment_mode,status,plan,created_at,updated_at) VALUES (?,?,'Express Deposit','Processed',?,NOW(),NOW())", [id,amount,req.body.user_pln || null]);
      changes.push("cstatus='Customer'");
    }
    await db.query("UPDATE users SET " + changes.join(",") + ",updated_at=NOW() WHERE id=?", [...fields.map(()=>delta),id]);
    const [[after]] = await db.query("SELECT account_bal,bonus,ref_bonus,roi FROM users WHERE id=?", [id]);
    if (fields.some(key => after[key] == null || Math.round(Number(after[key])*100) !== Math.round(Number(user[key] ?? 0)*100) + Math.round(delta*100))) {
      await db.rollback();
      return finish("error","Balance precision check failed. No change was saved.");
    }
    await db.query("INSERT INTO tp__transactions (user,plan,amount,type,created_at,updated_at) VALUES (?,?,?,?,NOW(),NOW())",
      [id,direction === "Credit" ? "Credit" : "Credit reversal",amount,type]);
    await db.commit();
    return finish("success", direction + " of " + amount.toFixed(2) + " recorded. " +
      (type === "Profit" ? "Profit / ROI" : "Account balance") + " is now " + Number(after[fields.at(-1)]).toFixed(2) + ".");
  } catch (error) {
    if (db) await db.rollback().catch(()=>{});
    return next(error);
  } finally { db?.release(); }
}
