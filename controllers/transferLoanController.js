import bcrypt from "bcryptjs";
import { getPool } from "../database/pool.js";
import { sendUserNotificationEmail } from "../services/mailer.js";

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
    try {
      await sendUserNotificationEmail({
        to: receiver.email,
        name: receiver.name,
        subject: "Credit Alert",
        message: "You just received " + (settings.currency || "") + amount + " from " + sender.name + " and your account balance is now " + (settings.currency || "") + (Number(receiver.account_bal || 0) + amount) + "."
      });
    } catch (mailError) {
      console.error("Funds transfer notification email failed:", mailError.message);
    }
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
    try {
      const [[settings]] = await getPool().query("SELECT contact_email, site_name, currency FROM settings WHERE id = 1 LIMIT 1");
      if (settings?.contact_email) {
        await sendUserNotificationEmail({
          to: settings.contact_email,
          name: "Administrator",
          subject: "Loan Application by " + req.user.name,
          message: req.user.name + " (" + req.user.email + ") applied for a loan of " +
            (settings.currency || "") + amount + ". Purpose: " + purpose +
            ". Requested duration: " + duration + ". Facility: " + facility + "."
        });
      }
    } catch (mailError) {
      console.error("Loan application notification email failed:", mailError.message);
    }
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

export async function renewSignalSubscription(req,res,next){
 const connection=await getPool().getConnection();
 try{
  const [[settings]]=await connection.query("SELECT merchant_key FROM settings WHERE id=1 LIMIT 1");
  if(!settings?.merchant_key)throw new Error("Signal provider is not configured.");
  const headers={accept:"application/json",token:settings.merchant_key};
  const base="https://app.getonlinetrader.pro/api/v1";
  const [subResponse,settingsResponse]=await Promise.all([
   fetch(base+"/subscription?id="+encodeURIComponent(req.user.id),{headers,signal:AbortSignal.timeout(12000)}),
   fetch(base+"/signal-settings",{headers,signal:AbortSignal.timeout(12000)})
  ]);
  const [subBody,settingsBody]=await Promise.all([subResponse.json(),settingsResponse.json()]);
  if(!subResponse.ok||!settingsResponse.ok||subBody.error||settingsBody.error)throw new Error("Unable to retrieve your signal subscription details.");
  const sub=subBody.data;
  const fees=settingsBody.data?.settings;
  if(!sub||!fees)throw new Error("Signal subscription details are incomplete.");
  const amount=Number(sub.subscription==="Monthly"?fees.signal_monthly_fee:sub.subscription==="Quarterly"?fees.signal_quartly_fee:fees.signal_yearly_fee);
  if(!Number.isFinite(amount)||amount<0)throw new Error("Signal renewal fee is invalid.");
  await connection.beginTransaction();
  const [[user]]=await connection.query("SELECT id,account_bal FROM users WHERE id=? FOR UPDATE",[req.user.id]);
  if(!user||Number(user.account_bal)<amount){await connection.rollback();req.session.flash={message:"Insufficient funds to renew your signal subscription."};return res.redirect("/dashboard/trade-signals")}
  const renewResponse=await fetch(base+"/renew-subscription",{method:"POST",headers:{...headers,"content-type":"application/json"},body:JSON.stringify({id:user.id}),signal:AbortSignal.timeout(15000)});
  const renewBody=await renewResponse.json().catch(()=>({}));
  if(!renewResponse.ok||renewBody.error){await connection.rollback();throw new Error(renewBody.message||"The signal provider could not renew your subscription.")}
  await connection.query("UPDATE users SET account_bal=account_bal-?,updated_at=NOW() WHERE id=?",[amount,user.id]);
  await connection.query("INSERT INTO tp__transactions (user,plan,amount,type,created_at,updated_at) VALUES (?,?,?,'Signal Subscription Renewal',NOW(),NOW())",[user.id,"Signal subscription renewal",amount]);
  await connection.commit();
  req.session.flash={success:"Your signal subscription has been renewed successfully."};
  return res.redirect("/dashboard/trade-signals");
 }catch(error){await connection.rollback().catch(()=>{});next(error)}finally{connection.release()}
}
