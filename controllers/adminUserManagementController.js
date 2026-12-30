import { getPool } from "../database/pool.js";
import { createHash, randomBytes } from "node:crypto";
import { sendPasswordResetEmail, sendUserNotificationEmail, sendCustomEmail, mailFailureMessage } from "../services/mailer.js";
function flash(req, type, message) { req.session.flash = { [type]: message }; }
function back(req, res, type, message) { flash(req, type, message); return res.redirect("back"); }

export async function fetchUsers(req, res, next) {
  try {
    const [users] = await getPool().query("SELECT id, name, email, username, country, phone, status, account_bal, created_at FROM users ORDER BY id DESC");
    return res.json({ message: "Success", data: users, code: 200 });
  } catch (error) { next(error); }
}
export async function loginActivity(req, res, next) {
  try {
    const [[user]] = await getPool().query("SELECT id, name FROM users WHERE id = ?", [req.params.id]);
    if (!user) return res.status(404).render("errors/404", { title: "User not found" });
    const [activities] = await getPool().query("SELECT * FROM activities WHERE user = ? ORDER BY id DESC", [user.id]);
    return res.render("admin/Users/loginactivity", { title: user.name + " login activities", user, activities });
  } catch (error) { next(error); }
}
export async function clearActivity(req, res, next) {
  try {
    const [result] = await getPool().query("DELETE FROM activities WHERE user = ?", [req.params.id]);
    return back(req, res, result.affectedRows ? "success" : "message", result.affectedRows ? "Activity Cleared Successfully!" : "No Activity to clear!");
  } catch (error) { next(error); }
}
export async function addReferral(req, res, next) {
  const userId = Number(req.body.user_id), refId = Number(req.body.ref_id);
  if (!userId || !refId || userId === refId) return back(req, res, "error", "Choose two different valid users.");
  try {
    const connection = await getPool().getConnection();
    try {
      await connection.beginTransaction();
      const [[owner]] = await connection.query("SELECT id, name FROM users WHERE id = ? FOR UPDATE", [userId]);
      const [[referred]] = await connection.query("SELECT id, name, ref_by FROM users WHERE id = ? FOR UPDATE", [refId]);
      if (!owner || !referred) throw new Error("User not found.");
      if (referred.ref_by !== null) throw new Error("The selected user already has a referrer.");
      await connection.query("UPDATE users SET ref_by = ?, updated_at = NOW() WHERE id = ?", [owner.id, referred.id]);
      await connection.commit();
      return back(req, res, "success", referred.name + " is now referred by " + owner.name + ".");
    } catch (error) { try { await connection.rollback(); } catch {} throw error; }
    finally { connection.release(); }
  } catch (error) { next(error); }
}
export async function updateUser(req, res, next) {
  const fields = ["name", "email", "country", "username", "phone", "ref_link", "currency", "s_currency", "userupdate"];
  const updates = fields.filter(field => req.body[field] !== undefined);
  const userId = req.body.user_id || req.body.id;
  if (!userId || !updates.length) return back(req, res, "error", "No user details were provided.");
  try {
    const values = updates.map(field => req.body[field]);
    const assignments = updates.map(field => "`" + field + "` = ?");
    values.push(userId);
    const [result] = await getPool().query("UPDATE users SET " + assignments.join(", ") + ", updated_at = NOW() WHERE id = ?", values);
    if (!result.affectedRows) {
      const [[existingUser]] = await getPool().query("SELECT id FROM users WHERE id = ? LIMIT 1", [userId]);
      if (!existingUser) return back(req, res, "error", "User not found.");
    }
    return back(req, res, "success", "User details updated Successfully!");
  } catch (error) { next(error); }
}
const allowedFlags = {
  status: ["active", "blocked"], mem_plan_status: ["on", "off"], upgrade_fee_lock: ["on", "off"],
  withdrawal_fee_lock: ["on", "off"], commision_fee_lock: ["on", "off"], tradetype: ["Profit", "Loss"],
  signal_status: ["on", "off"], plan_status: ["on", "off"]
};
export async function setUserFlag(req, res, next) {
  const { field, value } = req.params;
  if (!allowedFlags[field] || !allowedFlags[field].includes(value)) return res.status(400).send("Invalid user setting.");
  try {
    const [result] = await getPool().query("UPDATE users SET `" + field + "` = ?, updated_at = NOW() WHERE id = ?", [value, req.params.id]);
    return back(req, res, result.affectedRows ? "success" : "message", result.affectedRows ? "Action Sucessful!" : "User not found.");
  } catch (error) { next(error); }
}
export async function verifyUserEmail(req, res, next) {
  try {
    const [result] = await getPool().query("UPDATE users SET email_verified_at = NOW(), updated_at = NOW() WHERE id = ?", [req.params.id]);
    return back(req, res, result.affectedRows ? "success" : "message", result.affectedRows ? "User Email have been verified" : "User not found.");
  } catch (error) { next(error); }
}
export async function clearUserAccount(req, res, next) {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [[user]] = await connection.query("SELECT id FROM users WHERE id = ? FOR UPDATE", [req.params.id]);
    if (!user) throw new Error("User not found.");
    const [[settings]] = await connection.query("SELECT currency FROM settings WHERE id = 1 LIMIT 1");
    await connection.query("DELETE FROM deposits WHERE user = ?", [user.id]);
    await connection.query("DELETE FROM withdrawals WHERE user = ?", [user.id]);
    await connection.query("UPDATE users SET account_bal = 0, roi = 0, bonus = 0, ref_bonus = 0, updated_at = NOW() WHERE id = ?", [user.id]);
    await connection.commit();
    return back(req, res, "success", "Account cleared to " + (settings?.currency || "") + " 0.00");
  } catch (error) { try { await connection.rollback(); } catch {} next(error); }
  finally { connection.release(); }
}


export async function deleteManagedUser(req, res, next) {
  const userId = Number(req.params.id);
  if (!Number.isSafeInteger(userId) || userId <= 0) return res.status(400).send("Invalid user.");
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [[user]] = await connection.query("SELECT id, email FROM users WHERE id = ? FOR UPDATE", [userId]);
    if (!user) {
      await connection.rollback();
      return res.status(404).send("User not found.");
    }
    const exists = async function (table) {
      const [[row]] = await connection.query(
        "SELECT 1 AS found FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ? LIMIT 1",
        [table]
      );
      return Boolean(row);
    };
    const removeRows = async function (table, column) {
      if (await exists(table)) await connection.query("DELETE FROM `" + table + "` WHERE `" + column + "` = ?", [userId]);
    };

    if (await exists("user_bot_investments")) {
      if (await exists("bot_trading_history")) {
        await connection.query(
          "DELETE FROM bot_trading_history WHERE user_bot_investment_id IN (SELECT id FROM user_bot_investments WHERE user_id = ?)",
          [userId]
        );
      }
      await connection.query("DELETE FROM user_bot_investments WHERE user_id = ?", [userId]);
    }

    for (const [table, column] of [
      ["deposits", "user"], ["withdrawals", "user"], ["user_plans", "user"],
      ["loans", "user"], ["user_signals", "user"], ["user_copytradings", "user"],
      ["investments", "user"], ["tp__transactions", "user"], ["mt4_details", "client_id"],
      ["kycs", "user_id"], ["crypto_accounts", "user_id"], ["crypto_records", "user_id"],
      ["activities", "user"], ["notifications", "user_id"], ["agents", "agent"]
    ]) await removeRows(table, column);

    if (await exists("password_resets") && user.email) {
      await connection.query("DELETE FROM password_resets WHERE LOWER(email) = LOWER(?)", [user.email]);
    }

    if (await exists("personal_access_tokens")) {
      await connection.query(
        "DELETE FROM personal_access_tokens WHERE tokenable_id = ? AND tokenable_type IN (?, ?)",
        [userId, "App\\Models\\User", "App\\User"]
      );
    }
    await connection.query("DELETE FROM users WHERE id = ?", [userId]);
    await connection.commit();
    req.session.flash = { success: "User account and associated records deleted successfully." };
    return res.redirect("/admin/dashboard/manageusers");
  } catch (error) {
    await connection.rollback().catch(() => {});
    return next(error);
  } finally { connection.release(); }
}



export async function switchManagedUser(req, res, next) {
  const userId = Number(req.params.id);
  if (!Number.isSafeInteger(userId) || userId <= 0) return res.status(400).send("Invalid user.");
  try {
    const [[user]] = await getPool().query("SELECT id, status FROM users WHERE id = ? LIMIT 1", [userId]);
    if (!user) return res.status(404).send("User not found.");
    if (user.status !== "active") return back(req, res, "error", "Only active user accounts can be opened.");
    const adminId = req.session.adminId;
    req.session.regenerate(function (error) {
      if (error) return next(error);
      req.session.adminId = adminId;
      req.session.userId = user.id;
      req.session.impersonatingUserId = user.id;
      req.session.save(function (saveError) {
        if (saveError) return next(saveError);
        return res.redirect("/dashboard");
      });
    });
  } catch (error) { next(error); }
}

export function stopManagedUserImpersonation(req, res, next) {
  if (!req.session?.impersonatingUserId || !req.session?.adminId) {
    return res.redirect("/admin/dashboard");
  }
  const adminId = req.session.adminId;
  req.session.regenerate(function (error) {
    if (error) return next(error);
    req.session.adminId = adminId;
    req.session.save(function (saveError) {
      if (saveError) return next(saveError);
      return res.redirect("/admin/dashboard");
    });
  });
}

export async function sendManagedUserEmail(req, res, next) {
  const userId = Number(req.body.user_id);
  const subject = String(req.body.subject || "").trim();
  const message = String(req.body.message || "").trim();
  if (!Number.isSafeInteger(userId) || userId <= 0 || !subject || subject.length > 255 || !message || message.length > 10000) {
    return back(req, res, "error", "Enter a valid recipient, subject and message.");
  }
  try {
    const [[user]] = await getPool().query("SELECT id, name, email FROM users WHERE id = ? LIMIT 1", [userId]);
    if (!user) return res.status(404).send("User not found.");
    if (!user.email) return back(req, res, "error", "This user does not have an email address.");
    try {
      const result = await sendUserNotificationEmail({ to: user.email, name: user.name || "User", subject, message });
      if (!result.sent) return back(req, res, "error", "Email was not sent.");
    } catch (mailError) {
      console.error("Managed user email failed:", mailError.code || "UNKNOWN");
      return back(req, res, "error", mailFailureMessage(mailError));
    }
    const connection = await getPool().getConnection();
    try {
      await connection.beginTransaction();
      await connection.query(
        "INSERT INTO notifications (user_id, title, message, type, is_read, created_at, updated_at) VALUES (?, ?, ?, 'message', 0, NOW(), NOW())",
        [userId, subject, "You have received a new message: " + message]
      );
      const adminName = [req.admin?.firstName, req.admin?.lastName].filter(Boolean).join(" ") || req.admin?.email || "Administrator";
      await connection.query(
        "INSERT INTO notifications (admin_id, title, message, type, is_read, source_id, source_type, created_at, updated_at) VALUES (?, ?, ?, 'message', 0, ?, 'App\\Models\\User', NOW(), NOW())",
        [req.session.adminId, "Message Sent to User", "Admin " + adminName + " sent a message '" + subject + "' to user " + user.name + ".", userId]
      );
      await connection.commit();
    } catch (notificationError) {
      await connection.rollback().catch(() => {});
      throw notificationError;
    } finally {
      connection.release();
    }
    return back(req, res, "success", "Your email was accepted by the mail server.");
  } catch (error) { return next(error); }
}

export async function updateManagedTradingProgress(req, res, next) {
  const userId = Number(req.body.user_id);
  const progress = Number(req.body.progress);
  if (!Number.isSafeInteger(userId) || userId <= 0 || !Number.isFinite(progress) || progress < 0 || progress > 100) {
    return back(req, res, "error", "Trading signal strength must be between 0 and 100.");
  }
  try {
    const [result] = await getPool().query("UPDATE users SET progress = ?, updated_at = NOW() WHERE id = ?", [progress, userId]);
    if (!result.affectedRows) return res.status(404).send("User not found.");
    return back(req, res, "success", "Trading signal strength updated.");
  } catch (error) { return next(error); }
}

export async function sendManagedUserPasswordReset(req, res, next) {
  const userId = Number(req.params.id);
  if (!Number.isSafeInteger(userId) || userId <= 0) return res.status(400).send("Invalid user.");
  try {
    const [[user]] = await getPool().query("SELECT id, name, email FROM users WHERE id = ? LIMIT 1", [userId]);
    if (!user) return res.status(404).send("User not found.");
    const email = String(user.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return back(req, res, "error", "This user does not have a valid email address.");
    }
    const baseUrl = String(process.env.APP_URL || "").replace(/\/$/, "");
    if (!baseUrl) throw new Error("APP_URL must be configured to send password reset links.");
    const token = randomBytes(32).toString("hex");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const connection = await getPool().getConnection();
    try {
      await connection.beginTransaction();
      await connection.query("DELETE FROM password_resets WHERE LOWER(email) = LOWER(?)", [email]);
      await connection.query("INSERT INTO password_resets (email, token, created_at) VALUES (?, ?, NOW())", [email, tokenHash]);
      await connection.commit();
    } catch (error) {
      await connection.rollback().catch(() => {});
      throw error;
    } finally { connection.release(); }
    const [[settings]] = await getPool().query("SELECT site_name FROM settings WHERE id = 1 LIMIT 1");
    const resetUrl = baseUrl + "/reset-password?email=" + encodeURIComponent(email) + "&token=" + encodeURIComponent(token);
    try {
      await sendPasswordResetEmail(user, settings?.site_name || "Broker", resetUrl);
    } catch (mailError) {
      await getPool().query("DELETE FROM password_resets WHERE LOWER(email) = LOWER(?) AND token = ?", [email, tokenHash]);
      throw mailError;
    }
    return back(req, res, "success", "A secure password reset link was sent to the user's email address.");
  } catch (error) { next(error); }
}

export async function setRelatedStatus(req, res, next) {
  const config = {
    plan: { table: "user_plans", column: "active", values: ["yes", "no", "expired", "cancelled"] },
    loan: { table: "loans", column: "active", values: ["yes", "no", "active", "inactive"] },
    signal: { table: "user_signals", column: "status", values: ["ongoing", "completed", "cancelled", "yes", "no"] }
  };
  const item = config[req.params.kind], value = String(req.params.status);
  if (!item || !item.values.includes(value)) return res.status(400).send("Invalid status.");
  try {
    const [result] = await getPool().query("UPDATE `" + item.table + "` SET `" + item.column + "` = ?, updated_at = NOW() WHERE id = ?", [value, req.params.id]);
    return back(req, res, result.affectedRows ? "success" : "message", result.affectedRows ? (req.params.kind === "plan" ? "Plan Active state changed to " + value : req.params.kind === "loan" ? "Loan state changed to " + value : "Signal Status state changed to " + value) : "Record not found.");
  } catch (error) { next(error); }
}

export async function updateUserFields(req,res,next){const allowed={numberoftrades:"numberoftrades",withdrawal_code:"withdrawal_code",user_withdrawalcode:"user_withdrawalcode",taxtype:"taxtype",taxamount:"taxamount",notify:"notify",notify_status:"notify_status",signal_status:"signal_status",user_signal:"user_signal",plan_status:"plan_status",user_plan_upgade:"user_plan_upgade",mem_plan_status:"mem_plan_status",upgrade_fee_lock:"upgrade_fee_lock",withdrawal_fee_lock:"withdrawal_fee_lock",commision_fee_lock:"commision_fee_lock"};const keys=Object.keys(allowed).filter(k=>req.body[k]!==undefined);if(!req.body.user_id||!keys.length)return back(req,res,"error","No user settings were supplied.");try{const values=keys.map(k=>req.body[k]);values.push(req.body.user_id);const [result]=await getPool().query("UPDATE users SET "+keys.map(k=>"`"+allowed[k]+"`=?").join(",")+",updated_at=NOW() WHERE id=?",values);return back(req,res,result.affectedRows?"success":"message",result.affectedRows?"User settings updated.":"User not found.")}catch(e){next(e)}}
export async function updateUserTradeMode(req,res,next){const mode=req.body.action;if(!["on","off"].includes(mode))return res.status(400).send("Invalid trade mode.");try{const [r]=await getPool().query("UPDATE users SET tradetype=?,updated_at=NOW() WHERE id=?",[mode==="on"?"Profit":"Loss",req.body.user_id]);return back(req,res,r.affectedRows?"success":"message","Action sucessful.")}catch(e){next(e)}}

export async function addManualTradeHistory(req, res, next) {
  const userId = Number(req.body.user_id);
  const amount = Number(req.body.amount);
  const leverage = Number(req.body.leverage);
  const asset = String(req.body.plan || "").trim();
  const outcome = String(req.body.type || "").trim().toUpperCase();
  const tradeSide = String(req.body.tradetype || "").trim();
  const duration = String(req.body.expire || "").trim();
  const durationMatch = duration.match(/^(\d{1,3})\s+(Minutes|Hours|Days)$/i);
  if (!Number.isSafeInteger(userId) || userId <= 0 || !Number.isFinite(amount) || amount <= 0 ||
      !Number.isInteger(leverage) || leverage < 10 || leverage > 100 ||
      !asset || asset.length > 100 || !["WIN", "LOSE"].includes(outcome) ||
      !["Buy", "Sell"].includes(tradeSide) || !durationMatch) {
    return back(req, res, "error", "Enter a valid amount, asset, leverage, expiry, result and trade side.");
  }
  const durationValue = Number(durationMatch[1]);
  const durationUnit = durationMatch[2].toLowerCase();
  const maxDuration = durationUnit === "minutes" ? 60 : durationUnit === "hours" ? 24 : 7;
  if (durationValue < 1 || durationValue > maxDuration) {
    return back(req, res, "error", "The selected trade expiry is outside the allowed range.");
  }
  const expiresAt = new Date();
  if (durationUnit === "minutes") expiresAt.setMinutes(expiresAt.getMinutes() + durationValue);
  else if (durationUnit === "hours") expiresAt.setHours(expiresAt.getHours() + durationValue);
  else expiresAt.setDate(expiresAt.getDate() + durationValue);
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [[user]] = await connection.query("SELECT id, name, account_bal, roi FROM users WHERE id = ? FOR UPDATE", [userId]);
    if (!user) throw new Error("User not found.");
    const outcomeAmount = leverage * amount * 0.01;
    if (outcome === "LOSE" && Number(user.account_bal || 0) < outcomeAmount) {
      throw new Error("The user's available balance is insufficient for this loss.");
    }
    const [planResult] = await connection.query(
      "INSERT INTO user_plans (plan, user, amount, active, assets, leverage, inv_duration, type, expire_date, activated_at, last_growth, created_at, updated_at) VALUES (1, ?, ?, 'expired', ?, ?, ?, ?, ?, NOW(), NOW(), NOW(), NOW())",
      [user.id, String(amount), asset, leverage, duration, tradeSide, expiresAt]
    );
    await connection.query(
      "INSERT INTO tp__transactions (user, plan, amount, type, leverage, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NOW(), NOW())",
      [user.id, asset, String(amount), tradeSide, leverage]
    );
    let notificationTitle, notificationMessage, notificationType;
    if (outcome === "WIN") {
      await connection.query("UPDATE users SET roi = COALESCE(roi, 0) + ?, updated_at = NOW() WHERE id = ?", [outcomeAmount, user.id]);
      await connection.query(
        "INSERT INTO tp__transactions (user, plan, amount, type, leverage, created_at, updated_at) VALUES (?, ?, ?, 'WIN', ?, NOW(), NOW())",
        [user.id, asset, String(outcomeAmount), leverage]
      );
      notificationTitle = "Trade Profit";
      notificationMessage = "You earned a profit of " + outcomeAmount.toFixed(2) + " from a " + asset + " trade with " + leverage + "x leverage.";
      notificationType = "success";
    } else {
      await connection.query("UPDATE users SET account_bal = account_bal - ?, updated_at = NOW() WHERE id = ?", [outcomeAmount, user.id]);
      await connection.query(
        "INSERT INTO tp__transactions (user, plan, amount, type, leverage, created_at, updated_at) VALUES (?, ?, ?, 'LOSE', ?, NOW(), NOW())",
        [user.id, asset, String(outcomeAmount), leverage]
      );
      notificationTitle = "Trade Loss";
      notificationMessage = "Your " + asset + " trade with " + leverage + "x leverage resulted in a loss of " + outcomeAmount.toFixed(2) + ".";
      notificationType = "danger";
    }
    await connection.query(
      "INSERT INTO notifications (user_id, title, message, type, is_read, source_id, source_type, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, 'user_plans', NOW(), NOW())",
      [user.id, notificationTitle, notificationMessage, notificationType, planResult.insertId]
    );
    const adminName = [req.admin?.firstName, req.admin?.lastName].filter(Boolean).join(" ") || req.admin?.email || "Administrator";
    await connection.query(
      "INSERT INTO notifications (admin_id, title, message, type, is_read, source_id, source_type, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, 'user_plans', NOW(), NOW())",
      [req.session.adminId, "Manual Trade Added", adminName + " added a " + outcome.toLowerCase() + " trade of " + amount + " " + asset + " with " + leverage + "x leverage for " + user.name + ".", outcome === "WIN" ? "success" : "warning", planResult.insertId]
    );
    await connection.commit();
    return back(req, res, "success", "Manual trade recorded successfully.");
  } catch (error) {
    await connection.rollback().catch(() => {});
    if (error.message === "User not found." || error.message.includes("insufficient")) return back(req, res, "error", error.message);
    return next(error);
  } finally { connection.release(); }
}

export async function addUserPlanHistory(req,res,next){const amount=Number(req.body.amount);if(!req.body.user_id||!Number.isFinite(amount)||amount<0||!req.body.plan||!req.body.type)return res.status(400).send("Valid user, plan, amount and transaction type are required.");const c=await getPool().getConnection();try{await c.beginTransaction();const [[user]]=await c.query("SELECT id,roi FROM users WHERE id=? FOR UPDATE",[req.body.user_id]);if(!user)throw new Error("User not found.");await c.query("INSERT INTO tp__transactions (user,plan,amount,type,created_at,updated_at) VALUES (?,?,?,?,NOW(),NOW())",[user.id,req.body.plan,amount,req.body.type]);if(req.body.type==="ROI")await c.query("UPDATE users SET roi=roi+?,updated_at=NOW() WHERE id=?",[amount,user.id]);await c.commit();return back(req,res,"success","Action Sucessful!")}catch(e){await c.rollback().catch(()=>{});next(e)}finally{c.release()}}
export async function createManagedUser(req,res,next){
  try {
    const {name,username,email,password,password_confirmation}=req.body;
    const cleanName=String(name||"").trim();
    const cleanUsername=String(username||"").trim();
    const mail=String(email||"").trim().toLowerCase();
    if(!cleanName || cleanName.length>255 || !cleanUsername ||
       !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail) || mail.length>255 ||
       typeof password!=="string" || password.length<8 || password!==password_confirmation) {
      return back(req,res,"error","Enter a name, unique username, valid email and matching password of at least 8 characters.");
    }
    const bcrypt=(await import("bcryptjs")).default;
    const hash=await bcrypt.hash(password,12);
    const [[settings]]=await getPool().query("SELECT site_address FROM settings WHERE id=1 LIMIT 1");
    const refLink=settings?.site_address?String(settings.site_address).replace(/\/$/,"")+"/ref/"+encodeURIComponent(cleanUsername):null;
    await getPool().query(
      "INSERT INTO users (name,username,email,password,ref_link,created_at,updated_at) VALUES (?,?,?,?,?,NOW(),NOW())",
      [cleanName,cleanUsername,mail,hash,refLink]
    );
    return back(req,res,"success","User created Sucessfully!");
  } catch(error) {
    if(error.code==="ER_DUP_ENTRY") return back(req,res,"error","Email or username already exists.");
    return next(error);
  }
}

export async function notifyManagedUser(req, res, next) {
  const userId = Number(req.body.user_id);
  const message = String(req.body.notify || "").trim();
  const status = String(req.body.notifystatus || "").trim();
  if (!Number.isInteger(userId) || userId <= 0 || !message) {
    return back(req, res, "error", "Select a user and enter a notification message.");
  }
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [[user]] = await connection.query("SELECT id, name FROM users WHERE id = ? FOR UPDATE", [userId]);
    if (!user) {
      await connection.rollback();
      return back(req, res, "error", "User not found.");
    }
    await connection.query(
      "UPDATE users SET notify = ?, notify_status = ?, updated_at = NOW() WHERE id = ?",
      [message, status || null, userId]
    );
    await connection.query(
      "INSERT INTO notifications (user_id, admin_id, title, message, type, is_read, created_at, updated_at) VALUES (?, ?, ?, ?, 'info', 0, NOW(), NOW())",
      [userId, req.session.adminId || null, "Notification", message]
    );
    const adminName = [req.admin?.firstName, req.admin?.lastName].filter(Boolean).join(" ") || req.admin?.email || "Administrator";
    await connection.query(
      "INSERT INTO notifications (admin_id, title, message, type, is_read, source_id, source_type, created_at, updated_at) VALUES (?, ?, ?, 'info', 0, ?, 'App\\Models\\User', NOW(), NOW())",
      [req.session.adminId, "User Plan Upgrade Updated", "Admin " + adminName + " updated notification for user " + user.name + ".", userId]
    );
    await connection.commit();
    return back(req, res, "success", "User notification Successfully!");
  } catch (error) {
    await connection.rollback().catch(() => {});
    next(error);
  } finally {
    connection.release();
  }
}


// Remove individual user-owned records using a fixed table allowlist.
export async function deleteManagedRecord(req, res, next) {
  const config = {
    plan: { table: "user_plans", label: "User plan" },
    signal: { table: "user_signals", label: "User signal" },
    loan: { table: "loans", label: "User loan" }
  };
  const item = config[req.params.kind];
  const id = Number(req.params.id);
  if (!item || !Number.isSafeInteger(id) || id <= 0) return res.status(400).send("Invalid record.");
  try {
    const [result] = await getPool().query("DELETE FROM "+item.table+" WHERE id = ?", [id]);
    return back(req, res, result.affectedRows ? "success" : "message", result.affectedRows ? item.label+" deleted successfully." : item.label+" not found.");
  } catch (error) { next(error); }
}


export async function updateManagedUpgradeStatus(req, res, next) {
  const kind = req.params.kind;
  const userId = Number(req.body.user_id);
  const isPlan = kind === "plan";
  if (!isPlan && kind !== "signal") return res.status(400).send("Invalid upgrade type.");
  const status = String(isPlan ? req.body.planstatus : req.body.signal_status || "").trim();
  const selected = String(isPlan ? req.body.user_plan || "" : req.body.user_signal || "").trim();
  if (!Number.isSafeInteger(userId) || userId <= 0 || !status || !selected) return res.status(400).send("User, status and selected upgrade are required.");
  const statusField = isPlan ? "plan_status" : "signal_status";
  const valueField = isPlan ? "user_plan_upgade" : "user_signal";
  const title = isPlan ? "Plan Status" : "Signal Status";
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [[user]] = await connection.query("SELECT id FROM users WHERE id = ? FOR UPDATE", [userId]);
    if (!user) { await connection.rollback(); return back(req, res, "error", "User not found."); }
    await connection.query("UPDATE users SET " + statusField + " = ?, " + valueField + " = ?, updated_at = NOW() WHERE id = ?", [status, selected, userId]);
    await connection.query("INSERT INTO notifications (user_id, admin_id, title, message, type, is_read, created_at, updated_at) VALUES (?, ?, ?, ?, 'info', 0, NOW(), NOW())", [userId, req.session.adminId || null, title, status]);
    const [[admin]] = await connection.query("SELECT firstName, lastName, email FROM admins WHERE id = ? LIMIT 1", [req.session.adminId]);
    const adminName = [admin?.firstName, admin?.lastName].filter(Boolean).join(" ") || admin?.email || "Administrator";
    const [[userInfo]] = await connection.query("SELECT name FROM users WHERE id = ? LIMIT 1", [userId]);
    await connection.query(
      "INSERT INTO notifications (admin_id, title, message, type, is_read, source_id, source_type, created_at, updated_at) VALUES (?, ?, ?, 'info', 0, ?, 'App\\Models\\User', NOW(), NOW())",
      [req.session.adminId, isPlan ? "User Plan Status Updated" : "User Signal Status Updated", "Admin " + adminName + " updated " + (isPlan ? "plan" : "signal") + " status for user " + (userInfo?.name || userId) + " to " + status + ".", userId]
    );
    await connection.commit();
    return back(req, res, "success", isPlan ? "User notification updated Successfully!" : "User Upgrade Signal updated Successfully!");
  } catch (error) { await connection.rollback().catch(() => {}); next(error); }
  finally { connection.release(); }
}


export async function addUserSignalHistory(req, res, next) {
  const userId = Number(req.body.user_id);
  const amount = Number(req.body.amount);
  const leverage = Number(req.body.leverage);
  const asset = String(req.body.asset || "").trim();
  const expiration = String(req.body.expire || "").trim();
  const orderType = String(req.body.order_type || "").trim();
  const durationMatch = expiration.match(/^(\d{1,3})\s+(Minutes|Hours|Days)$/i);
  if (!Number.isInteger(userId) || userId < 1 || !Number.isFinite(amount) || amount <= 0 ||
      !Number.isInteger(leverage) || leverage < 10 || leverage > 100 || !asset || asset.length > 100 ||
      !durationMatch || !["Buy", "Sell"].includes(orderType)) {
    return back(req, res, "error", "Enter valid user, amount, leverage, asset, expiration and order type.");
  }
  const durationValue = Number(durationMatch[1]);
  const durationUnit = durationMatch[2].toLowerCase();
  const maxDuration = durationUnit === "minutes" ? 60 : durationUnit === "hours" ? 24 : 7;
  if (durationValue < 1 || durationValue > maxDuration) {
    return back(req, res, "error", "The selected signal expiry is outside the allowed range.");
  }
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [[user]] = await connection.query("SELECT id,signals FROM users WHERE id=? FOR UPDATE", [userId]);
    if (!user) {
      await connection.rollback();
      return res.status(404).send("User not found.");
    }
    if (!user.signals) {
      await connection.rollback();
      return back(req, res, "error", "This user does not have an assigned signal.");
    }
    const [[signal]] = await connection.query("SELECT id FROM signals WHERE name=? LIMIT 1", [user.signals]);
    if (!signal) {
      await connection.rollback();
      return back(req, res, "error", "The user's assigned signal could not be found.");
    }
    await connection.query(
      "INSERT INTO user_signals (signals, user, amount, asset, expiration, status, leverage, order_type, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'ongoing', ?, ?, NOW(), NOW())",
      [signal.id, user.id, amount, asset, expiration, String(leverage), orderType]
    );
    await connection.commit();
    return back(req, res, "success", "Signal Created Sucessful!");
  } catch (error) {
    await connection.rollback().catch(() => {});
    return next(error);
  } finally {
    connection.release();
  }
}

export async function listManagedUsers(req, res, next) {
  try {
    const search = String(req.query.search || "").trim().slice(0, 120);
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const perPage = 20;
    const where = search ? "WHERE name LIKE ? OR username LIKE ? OR email LIKE ? OR phone LIKE ?" : "";
    const params = search ? Array(4).fill("%" + search + "%") : [];
    const [[count]] = await getPool().query("SELECT COUNT(*) total FROM users " + where, params);
    const [users] = await getPool().query(
      "SELECT id,name,username,email,phone,status,created_at FROM users " + where + " ORDER BY id DESC LIMIT ? OFFSET ?",
      [...params, perPage, (page - 1) * perPage]
    );
    res.render("admin/Users/users", { title: "Manage Users", users, search, page, perPage, total: Number(count.total || 0), totalPages: Math.max(1, Math.ceil(Number(count.total || 0) / perPage)) });
  } catch (error) { next(error); }
}


export async function showManagedUser(req, res, next) {
  try {
    const [[user]] = await getPool().query("SELECT * FROM users WHERE id=? LIMIT 1", [req.params.id]);
    if (!user) return res.status(404).render("errors/404", { title: "User not found" });
    const [pl] = await getPool().query("SELECT id, name FROM plans ORDER BY id DESC");
    res.render("admin/Users/userdetails", { title: "Manage " + user.name, user, pl });
  } catch (error) { next(error); }
}


export async function showReferralPage(req, res, next) {
  try {
    const [[user]] = await getPool().query("SELECT id,name FROM users WHERE id=? LIMIT 1", [req.params.id]);
    if (!user) return res.status(404).render("errors/404", { title: "User not found" });
    const [ref] = await getPool().query("SELECT id,name,username FROM users WHERE ref_by IS NULL AND id<>? ORDER BY name", [user.id]);
    res.render("admin/Users/referral", { title: "Add referral", user, ref });
  } catch (error) { next(error); }
}

export async function showUserInvestments(req,res,next){
  try{
    const [[user]]=await getPool().query("SELECT id,name,email,currency FROM users WHERE id=? LIMIT 1",[req.params.id]);
    if(!user)return res.status(404).render("errors/404",{title:"User not found"});
    const [plans]=await getPool().query(
      "SELECT i.*, p.name AS plan_name FROM investments i LEFT JOIN plans p ON p.id=i.plan WHERE i.user=? ORDER BY i.id DESC",
      [user.id]
    );
    return res.render("admin/Users/user_investments",{title:user.name+" investment plans",user,plans});
  }catch(error){next(error)}
}


export async function showUserPlansForUserAdmin(req, res, next) {
  try {
    const userId = Number(req.params.id);
    if (!Number.isSafeInteger(userId) || userId < 1) return res.status(400).send("Invalid user ID.");
    const [[user]] = await getPool().query("SELECT id, name, email, currency FROM users WHERE id = ? LIMIT 1", [userId]);
    if (!user) return res.status(404).render("errors/404", { title: "User not found" });
    const [plans] = await getPool().query("SELECT * FROM user_plans WHERE user = ? ORDER BY id DESC", [userId]);
    return res.render("admin/Users/user_plans", { title: user.name + " Clients Trades", user, plans });
  } catch (error) {
    return next(error);
  }
}

async function settleUserPlan(req, res, next, outcome) {
  const planId = Number(req.params.id);
  if (!Number.isSafeInteger(planId) || planId < 1) return res.status(400).send("Invalid trade ID.");
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [[plan]] = await connection.query("SELECT * FROM user_plans WHERE id = ? LIMIT 1 FOR UPDATE", [planId]);
    if (!plan) {
      await connection.rollback();
      return back(req, res, "error", "Trade not found.");
    }
    if (String(plan.active || "").toLowerCase() !== "yes" || Number(plan.profit_earned || 0) !== 0) {
      await connection.rollback();
      return back(req, res, "error", "This trade is not active or has already been settled.");
    }
    const amount = Number(plan.amount);
    const leverage = Number(plan.leverage);
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(leverage) || leverage < 1 || leverage > 100) {
      await connection.rollback();
      return back(req, res, "error", "The trade amount or leverage is invalid.");
    }
    const [[user]] = await connection.query("SELECT id, account_bal, roi FROM users WHERE id = ? LIMIT 1 FOR UPDATE", [plan.user]);
    if (!user) {
      await connection.rollback();
      return back(req, res, "error", "Trade owner not found.");
    }
    const outcomeAmount = amount * leverage / 100;
    const balanceCredit = outcome === "WIN" ? amount : amount * (100 - leverage) / 100;
    const profitEarned = outcome === "WIN" ? outcomeAmount : -outcomeAmount;
    if (outcome === "WIN") {
      await connection.query(
        "UPDATE users SET account_bal = COALESCE(account_bal,0) + ?, roi = COALESCE(roi,0) + ?, updated_at = NOW() WHERE id = ?",
        [balanceCredit, outcomeAmount, user.id]
      );
    } else {
      await connection.query(
        "UPDATE users SET account_bal = COALESCE(account_bal,0) + ?, updated_at = NOW() WHERE id = ?",
        [balanceCredit, user.id]
      );
    }
    await connection.query(
      "INSERT INTO tp__transactions (user, plan, amount, type, leverage, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NOW(), NOW())",
      [user.id, plan.assets || "Trade", String(outcomeAmount), outcome, leverage]
    );
    await connection.query(
      "UPDATE user_plans SET active = 'expired', profit_earned = ?, updated_at = NOW() WHERE id = ? AND active = 'yes'",
      [String(profitEarned), planId]
    );
    await connection.query(
      "INSERT INTO notifications (user_id, admin_id, title, message, type, is_read, created_at, updated_at) VALUES (?, ?, ?, ?, 'info', 0, NOW(), NOW())",
      [user.id, req.session.adminId || null, "Trade settled", "Your " + (plan.assets || "trade") + " trade was marked as " + outcome + "."]
    );
    await connection.commit();
    return back(req, res, "success", "Trade has been marked as " + (outcome === "WIN" ? "profit" : "loss") + " successfully.");
  } catch (error) {
    try { await connection.rollback(); } catch {}
    return next(error);
  } finally {
    connection.release();
  }
}

export async function markUserPlanProfit(req, res, next) {
  return settleUserPlan(req, res, next, "WIN");
}

export async function markUserPlanLoss(req, res, next) {
  return settleUserPlan(req, res, next, "LOSE");
}

export async function sendBulkUserEmail(req, res, next) {
  const category = String(req.body.category || "");
  const subject = String(req.body.subject || "").trim();
  const message = String(req.body.message || "").trim();
  const greeting = String(req.body.greet || "Hello").trim().slice(0, 40);
  const title = String(req.body.title || "Investor").trim().slice(0, 80);
  if (!["All", "No active plans", "No deposit", "Select Users"].includes(category) || !subject || subject.length > 255 || !message || message.length > 10000) return back(req, res, "error", "Choose a recipient group and enter a subject and message.");
  try {
    let sql = "SELECT u.id, u.name, u.email FROM users u WHERE u.email IS NOT NULL AND u.email <> ''";
    const params = [];
    if (category === "No active plans") sql += " AND NOT EXISTS (SELECT 1 FROM user_plans up WHERE up.user = u.id AND up.active <> 'yes')";
    else if (category === "No deposit") sql += " AND NOT EXISTS (SELECT 1 FROM deposits d WHERE d.user = u.id)";
    else if (category === "Select Users") {
      const ids = Array.isArray(req.body.users) ? req.body.users : [req.body.users];
      const validIds = [...new Set(ids.map(Number).filter(function (id) { return Number.isSafeInteger(id) && id > 0; }))];
      if (!validIds.length) return back(req, res, "error", "Select at least one valid user.");
      sql += " AND u.id IN (" + validIds.map(function () { return "?"; }).join(",") + ")";
      params.push(...validIds);
    }
    sql += " ORDER BY u.id ASC";
    const [recipients] = await getPool().query(sql, params);
    let sent = 0, failed = 0;
    for (const recipient of recipients) {
      try {
        await sendCustomEmail({ to: recipient.email, subject, message: greeting + " " + (title || "Investor") + " " + (recipient.name || "there") + ",\n\n" + message });
        sent++;
      } catch (mailError) {
        failed++;
        console.error("Bulk email delivery failed for user " + recipient.id + ":", mailError.message);
      }
    }
    return back(req, res, failed ? "message" : "success", "Bulk email complete: " + sent + " sent, " + failed + " failed.");
  } catch (error) { return next(error); }
}


export async function createUserWithdrawalTaskCode(req, res, next) {
  const userId = Number(req.params.id);
  const expiresHours = Number(req.body.expires_hours || 24);
  if (!Number.isSafeInteger(userId) || userId <= 0 || !Number.isInteger(expiresHours) || expiresHours < 1 || expiresHours > 168) {
    return back(req, res, "error", "Choose a valid user and expiry period.");
  }
  try {
    const [[user]] = await getPool().query("SELECT id, name FROM users WHERE id = ? LIMIT 1", [userId]);
    if (!user) return back(req, res, "error", "User not found.");
    const code = randomBytes(5).toString("hex").toUpperCase();
    const codeHash = createHash("sha256").update(code).digest("hex");
    await getPool().query(
      "INSERT INTO withdrawal_task_codes (user_id, code_hash, expires_at, created_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? HOUR), NOW())",
      [userId, codeHash, expiresHours]
    );
    const taskCodeNotice = "Task Code for " + user.name + ": " + code + " (expires in " + expiresHours + " hours). Give this code to the user. It can be used once.";
    req.session.flash = { success: taskCodeNotice };
    return req.session.save(function (saveError) {
      if (saveError) return next(saveError);
      return res.redirect("/admin/dashboard/viewuser/" + userId);
    });
  } catch (error) {
    console.error("Withdrawal Task Code generation failed:", error);
    req.session.flash = { message: process.env.NODE_ENV === "production" ? "Task Code could not be generated. Please contact support." : "Task Code could not be generated: " + error.message };
    return req.session.save(function () {
      return res.redirect("/admin/dashboard/viewuser/" + userId);
    });
  }
}
