import fs from "node:fs";
import path from "node:path";
import { withdrawalRefundBalanceColumn } from "../services/withdrawalAccounting.js";
import { getPool } from "../database/pool.js";
import { sendDepositStatusEmail, sendUserNotificationEmail } from "../services/mailer.js";
function flash(req, key, value) { req.session.flash = { [key]: value }; }

export async function processWithdrawalPage(req, res, next) {
  try {
    const [[withdrawal]] = await getPool().query(
      "SELECT w.*, u.name AS user_name, u.email AS user_email, u.currency, u.bank_name, u.account_name, u.account_number, u.swift_code, u.btc_address, u.eth_address, u.ltc_address, u.usdt_address FROM withdrawals w LEFT JOIN users u ON u.id = w.user WHERE w.id = ? LIMIT 1",
      [req.params.id]
    );
    if (!withdrawal) return res.status(404).render("errors/404", { title: "Withdrawal not found" });
    const [[method]] = await getPool().query("SELECT * FROM wdmethods WHERE name = ? LIMIT 1", [withdrawal.payment_mode]);
    return res.render("admin/Withdrawals/pwithrdawal", { title: "Process withdrawal request", withdrawal, method, user: { name: withdrawal.user_name, email: withdrawal.user_email } });
  } catch (error) { next(error); }
}

export async function decideWithdrawal(req, res, next) {
  const id = Number(req.body.id);
  const action = String(req.body.action || "");
  const connection = await getPool().getConnection();
  let emailNotice = null;
  try {
    await connection.beginTransaction();
    const [[withdrawal]] = await connection.query("SELECT * FROM withdrawals WHERE id = ? FOR UPDATE", [id]);
    if (!withdrawal) {
      await connection.rollback();
      flash(req, "message", "Withdrawal request not found.");
      return res.redirect("/admin/dashboard/mwithdrawals");
    }
    if (!["Pending", "pending"].includes(String(withdrawal.status))) {
      await connection.rollback();
      flash(req, "message", "This withdrawal has already been reviewed.");
      return res.redirect("/admin/dashboard/mwithdrawals");
    }
    const [[user]] = await connection.query("SELECT * FROM users WHERE id = ? FOR UPDATE", [withdrawal.user]);
    const [[settings]] = await connection.query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    if (!user || !settings) throw new Error("The withdrawal account or settings could not be found.");

    if (action === "Paid") {
      await connection.query("UPDATE withdrawals SET status = 'Processed', updated_at = NOW() WHERE id = ?", [id]);
      if (settings.deduction_option === "AdminApprove") {
        await connection.query("UPDATE users SET roi = COALESCE(roi,0) - ?, updated_at = NOW() WHERE id = ?", [Number(withdrawal.to_deduct || withdrawal.amount), user.id]);
      }
      const approvedMessage = "Your withdrawal request of " + (user.currency || "") + withdrawal.amount + " has been approved and processed. Confirm the funds have been sent to your selected account.";
      await connection.query(
        "INSERT INTO notifications (user_id, admin_id, title, message, type, is_read, created_at, updated_at) VALUES (?, NULL, 'Withdrawal Approved', ?, 'success', 0, NOW(), NOW())",
        [user.id, approvedMessage]
      );
      await connection.query(
        "INSERT INTO notifications (user_id, admin_id, title, message, type, is_read, created_at, updated_at) VALUES (NULL, ?, 'Withdrawal Processed', ?, 'success', 0, NOW(), NOW())",
        [req.session.adminId || null, "Withdrawal request of " + (user.currency || "") + withdrawal.amount + " for " + user.name + " has been processed."]
      );
      emailNotice = {
        to: user.email,
        subject: "Successful Withdrawal",
        text: "Your withdrawal request of " + (user.currency || "") + withdrawal.amount + " has been approved and funds have been sent to your selected account."
      };
      flash(req, "success", "Withdrawal marked as processed. Confirm that the funds were sent outside this system.");
    } else if (action === "Reject") {
      const refundBalanceColumn = withdrawalRefundBalanceColumn(settings.deduction_option);
      if (refundBalanceColumn === "account_bal") {
        await connection.query("UPDATE users SET account_bal = COALESCE(account_bal,0) + ?, updated_at = NOW() WHERE id = ?", [Number(withdrawal.to_deduct || withdrawal.amount), user.id]);
      }
      await connection.query("UPDATE withdrawals SET status = 'Rejected', updated_at = NOW() WHERE id = ?", [id]);
      const rejectionMessage = String(req.body.reason || "").trim() || "Your withdrawal request of " + (user.currency || "") + withdrawal.amount + " has been rejected.";
      await connection.query(
        "INSERT INTO notifications (user_id, admin_id, title, message, type, is_read, created_at, updated_at) VALUES (?, NULL, 'Withdrawal Rejected', ?, 'danger', 0, NOW(), NOW())",
        [user.id, rejectionMessage]
      );
      await connection.query(
        "INSERT INTO notifications (user_id, admin_id, title, message, type, is_read, created_at, updated_at) VALUES (NULL, ?, 'Withdrawal Rejected', ?, 'warning', 0, NOW(), NOW())",
        [req.session.adminId || null, "Withdrawal request of " + (user.currency || "") + withdrawal.amount + " for " + user.name + " has been rejected."]
      );
      if (String(req.body.emailsend || "") === "true") {
        emailNotice = {
          to: user.email,
          subject: String(req.body.subject || "Withdrawal Request Rejected"),
          text: rejectionMessage
        };
      }
      flash(req, "success", "Withdrawal rejected and the original configured balance adjustment was applied.");
    } else {
      await connection.rollback();
      flash(req, "message", "Choose Paid or Reject.");
      return res.redirect("/admin/dashboard/mwithdrawals");
    }
    await connection.commit();
    if (emailNotice?.to) {
      try { await sendUserNotificationEmail({ to: emailNotice.to, subject: emailNotice.subject, message: emailNotice.text }); }
      catch (mailError) { console.error("Withdrawal decision email failed:", mailError.message); }
    }
    return res.redirect("/admin/dashboard/mwithdrawals");
  } catch (error) {
    try { await connection.rollback(); } catch {}
    next(error);
  } finally { connection.release(); }
}

export async function listWithdrawals(req, res, next) {
  try {
    const [withdrawals] = await getPool().query(
      "SELECT w.*, u.name AS user_name, u.email AS user_email, u.currency FROM withdrawals w LEFT JOIN users u ON u.id = w.user ORDER BY w.id DESC"
    );
    return res.render("admin/Withdrawals/mwithdrawals", { title: "Manage Withdrawals", withdrawals });
  } catch (error) { next(error); }
}

export async function listDeposits(req, res, next) {
  try {
    const [deposits] = await getPool().query(
      "SELECT d.*, u.name AS user_name, u.email AS user_email, u.currency FROM deposits d LEFT JOIN users u ON u.id = d.user ORDER BY d.id DESC"
    );
    return res.render("admin/Deposits/mdeposits", { title: "Manage Deposits", deposits });
  } catch (error) { next(error); }
}

export async function deleteDeposit(req, res, next) {
  try {
    const [[deposit]] = await getPool().query("SELECT payment_mode, proof, status FROM deposits WHERE id = ? LIMIT 1", [req.params.id]);
    if (deposit && ["processing", "approved", "processed"].includes(String(deposit.status || "").toLowerCase())) {
      flash(req, "message", "Processing, approved, and previously processed deposits are financial records and cannot be deleted.");
      return res.redirect("/admin/dashboard/mdeposits");
    }
    if (deposit && String(deposit.payment_mode || "").toLowerCase() === "stripe" &&
        String(deposit.proof || "") === "Credit Card" &&
        String(deposit.status || "").toLowerCase() === "pending") {
      flash(req, "message", "A pending Stripe payment cannot be deleted while the customer may still complete checkout.");
      return res.redirect("/admin/dashboard/mdeposits");
    }
    const [result] = await getPool().query("DELETE FROM deposits WHERE id = ?", [req.params.id]);
    flash(req, result.affectedRows ? "success" : "message", result.affectedRows ? "Deposit history deleted." : "Deposit not found.");
    return res.redirect("/admin/dashboard/mdeposits");
  } catch (error) { next(error); }
}

const PROVIDER="https://app.getonlinetrader.pro/api/v1";

async function callEarnings(action,path,data,req){
 const [[license]]=await getPool().query("SELECT purchase_code FROM settings_conts WHERE id=1 LIMIT 1");
 if (process.env.NODE_ENV !== "production" && (!license?.purchase_code || license.purchase_code === "LOCAL-DEVELOPMENT")) {
  return { localDevelopment: true };
 }
 if(!license?.purchase_code)throw new Error("The earnings service license is not configured.");
 const url=new URL(PROVIDER+path);
 for(const [key,value] of Object.entries(data))if(value!==undefined&&value!==null)url.searchParams.set(key,String(value));
 const response=await fetch(url,{headers:{accept:"application/json",licenseKey:license.purchase_code,websiteUrl:req.get("host"),action},signal:AbortSignal.timeout(15000)});
 const body=await response.json().catch(()=>({message:"Invalid response from earnings service."}));
 if(!response.ok||body.error)throw new Error(body.message||"Earnings service rejected the deposit.");
 return body;
}

async function creditReferralTree(connection,userId,amount,settings){
 let parentId=userId;
 const seen=new Set([Number(userId)]);
 for(let level=0;level<6;level++){
  const [[current]]=await connection.query("SELECT ref_by FROM users WHERE id=? LIMIT 1",[parentId]);
  const ancestorId=Number(current?.ref_by||0);
  if(!ancestorId||seen.has(ancestorId))break;
  seen.add(ancestorId);
  const percentage=level===0?0:Number(settings["referral_commission"+level]||0);
  const commission=amount*percentage/100;
  if(commission>0){
   await connection.query("UPDATE users SET account_bal=COALESCE(account_bal,0)+?,ref_bonus=COALESCE(ref_bonus,0)+?,updated_at=NOW() WHERE id=?",[commission,commission,ancestorId]);
   await connection.query("INSERT INTO tp__transactions (user,plan,amount,type,created_at,updated_at) VALUES (?,'Credit',?,'Ref_bonus',NOW(),NOW())",[ancestorId,commission]);
  }
  parentId=ancestorId;
 }
}


export async function markDepositProcessing(req, res, next) {
  const id = Number(req.params.id);
  const connection = await getPool().getConnection();

  try {
    await connection.beginTransaction();

    const [[deposit]] = await connection.query(
      "SELECT * FROM deposits WHERE id = ? FOR UPDATE",
      [id]
    );

    if (!deposit) {
      await connection.rollback();
      flash(req, "message", "Deposit not found.");
      return res.redirect("/admin/dashboard/mdeposits");
    }

    if (String(deposit.payment_mode || "").toLowerCase() === "stripe" &&
        String(deposit.proof || "") === "Credit Card") {
      await connection.rollback();
      flash(req, "message", "Stripe card deposits are verified automatically. Manual processing is disabled.");
      return res.redirect("/admin/dashboard/mdeposits");
    }

    if (String(deposit.status || "").toLowerCase() !== "pending") {
      await connection.rollback();
      flash(req, "message", "Only pending deposits can be moved to Processing.");
      return res.redirect("/admin/dashboard/mdeposits");
    }

    await connection.query(
      "UPDATE deposits SET status = 'Processing', updated_at = NOW() WHERE id = ?",
      [id]
    );

    await connection.commit();
    flash(req, "success", "Deposit marked as Processing. No client balance was credited.");
    return res.redirect("/admin/dashboard/mdeposits");

  } catch (error) {
    try { await connection.rollback(); } catch {}
    next(error);
  } finally {
    connection.release();
  }
}

export async function processDeposit(req,res,next){
 const id=Number(req.params.id);
 try{
  const [[deposit]]=await getPool().query("SELECT * FROM deposits WHERE id=? LIMIT 1",[id]);
  if(!deposit){req.session.flash={message:"Deposit not found."};return res.redirect("/admin/dashboard/mdeposits")}
  if(String(deposit.payment_mode||"").toLowerCase()==="stripe" && String(deposit.proof||"")==="Credit Card"){
   req.session.flash={message:"Stripe card deposits are verified automatically by Stripe. Do not approve them manually."};
   return res.redirect("/admin/dashboard/mdeposits");
  }
  if(!["pending","processing"].includes(String(deposit.status || "").toLowerCase())){req.session.flash={message:"This deposit has already been reviewed."};return res.redirect("/admin/dashboard/mdeposits")}
  const [[settings]]=await getPool().query("SELECT * FROM settings WHERE id=1 LIMIT 1");
  if(!settings)throw new Error("Platform settings not found.");
  const connection=await getPool().getConnection();
  try{
   await connection.beginTransaction();
   const [[locked]]=await connection.query("SELECT * FROM deposits WHERE id=? FOR UPDATE",[id]);
   if(!locked||!["pending","processing"].includes(String(locked.status || "").toLowerCase())){await connection.rollback();req.session.flash={message:"Deposit has already been processed."};return res.redirect("/admin/dashboard/mdeposits")}
   const [[user]]=await connection.query("SELECT * FROM users WHERE id=? FOR UPDATE",[locked.user]);
   if(!user)throw new Error("Deposit owner not found.");
   // Keep the deposit row locked while the external licensed service runs, preventing
   // two admins from crediting the same pending deposit at the same time.
   await callEarnings("earnings","/process-deposit",{referral_commission:settings.referral_commission,amount:locked.amount,account_bal:user.account_bal,depositBonus:settings.deposit_bonus},req);
   const amount=Number(locked.amount);
   if(!Number.isFinite(amount)||amount<=0)throw new Error("Deposit amount is invalid.");
   await connection.query("UPDATE deposits SET status='Approved',updated_at=NOW() WHERE id=?",[id]);

   await connection.query(
    "INSERT INTO notifications (user_id, admin_id, title, message, type, is_read, created_at, updated_at) VALUES (?, NULL, 'Deposit Approved', ?, 'success', 0, NOW(), NOW())",
    [user.id, "Your deposit of " + (user.currency || settings.currency || "") + amount.toLocaleString() + " has been approved and credited to your account."]
   );
   if(!locked.signals){
    await connection.query("UPDATE users SET account_bal=COALESCE(account_bal,0)+?,cstatus='Customer',updated_at=NOW() WHERE id=?",[amount,user.id]);
   }
   await connection.query("UPDATE users SET cstatus='Customer',signals=COALESCE(?,signals),signal_status='off',plan_status='off',updated_at=NOW() WHERE id=?",[locked.signals||null,user.id]);
   if(user.ref_by){
    const commission=amount*Number(settings.referral_commission||0)/100;
    if(commission>0){
     await connection.query("UPDATE users SET account_bal=COALESCE(account_bal,0)+?,ref_bonus=COALESCE(ref_bonus,0)+?,updated_at=NOW() WHERE id=?",[commission,commission,user.ref_by]);
     await connection.query("INSERT INTO tp__transactions (user,plan,amount,type,created_at,updated_at) VALUES (?,'Credit',?,'Ref_bonus',NOW(),NOW())",[user.ref_by,commission]);
    }
    await creditReferralTree(connection,user.id,amount,settings);
   }
   if(locked.mem_plan_id)await connection.query("UPDATE users SET mem_plan_id=? WHERE id=?",[locked.mem_plan_id,user.id]);
   await connection.commit();
  }catch(error){await connection.rollback();throw error}finally{connection.release()}
  const [[depositOwner]] = await getPool().query("SELECT name,email,currency FROM users WHERE id = ? LIMIT 1", [deposit.user]);
  if (depositOwner?.email) {
   try {
    await sendDepositStatusEmail({
     to: depositOwner.email,
     name: depositOwner.name,
     amount: deposit.amount,
     currency: depositOwner.currency || settings.currency || "",
     reference: deposit.txn_id || deposit.id,
     siteName: settings.site_name || "Broker"
    });
   } catch (mailError) {
    console.error("Deposit confirmation email failed:", mailError.message);
   }
  }
  req.session.flash={success:"Deposit approved and account credited successfully."};
  return res.redirect("/admin/dashboard/mdeposits");
 }catch(error){next(error)}
}


export async function viewDepositImage(req,res,next){
 try{
  const [[deposit]]=await getPool().query("SELECT * FROM deposits WHERE id=? LIMIT 1",[req.params.id]);
  if(!deposit)return res.status(404).send("Deposit not found.");
  return res.render("admin/Deposits/depositimg",{title:"View Deposit Screenshot",deposit,proofUrl:"/admin/dashboard/deposit-proof/"+encodeURIComponent(deposit.id)});
 }catch(error){next(error)}
}

export async function viewDepositProof(req,res,next){
 try{
  const [[deposit]]=await getPool().query("SELECT proof FROM deposits WHERE id=? LIMIT 1",[req.params.id]);
  if(!deposit)return res.status(404).send("Deposit not found.");
  const stored=String(deposit.proof||"");
  let root,filePath;
  if(stored.startsWith("deposit-proofs/")){
   root=path.resolve("storage/private/deposit-proofs");
   filePath=path.resolve(root,path.basename(stored));
  }else if(stored.startsWith("uploads/")){
   root=path.resolve("public/uploads");
   filePath=path.resolve("public",stored);
  }else return res.status(404).send("Deposit proof not found.");
  if(!filePath.startsWith(root+path.sep)||!fs.existsSync(filePath))return res.status(404).send("Deposit proof not found.");
  return res.sendFile(filePath,function(error){if(error)next(error)});
 }catch(error){next(error)}
}

