import { randomUUID } from "node:crypto";
import { getPool } from "../database/pool.js";
import { sendDepositStatusEmail } from "../services/mailer.js";

const PAYSTACK_API="https://api.paystack.co";

async function paystackSecretKey() {
  if (process.env.PAYSTACK_SECRET_KEY) return process.env.PAYSTACK_SECRET_KEY;
  const [[settings]] = await getPool().query("SELECT paystack_secret_key FROM paystacks WHERE id = 1 LIMIT 1");
  return settings?.paystack_secret_key || "";
}
function baseUrl(req){return String(process.env.APP_URL||req.protocol+"://"+req.get("host")).replace(/\/$/,"")}
function paymentError(req,res,message,status=400){req.session.flash={message};return res.redirect("/dashboard/payment")}

export async function startPaystackPayment(req,res,next){
 try{
  const amount=Number(req.body.amount);
  if(!Number.isFinite(amount)||amount<1||amount>100000000||Math.abs(amount*100-Math.round(amount*100))>0.000001)return paymentError(req,res,"Enter a valid deposit amount with no more than two decimal places.");
  const [[user]]=await getPool().query("SELECT id,name,email,phone FROM users WHERE id=? LIMIT 1",[req.user.id]);
  const [[settings]]=await getPool().query("SELECT s_currency,currency FROM settings WHERE id=1 LIMIT 1");
  if(!user||!settings)throw new Error("User or platform settings could not be loaded.");
  const secretKey = await paystackSecretKey();
  if(!secretKey)throw new Error("Paystack is not configured. Save the secret key in Admin > Payment Settings or set PAYSTACK_SECRET_KEY.");
  const reference="brk_"+randomUUID().replace(/-/g,"");
  const response=await fetch(PAYSTACK_API+"/transaction/initialize",{method:"POST",headers:{authorization:"Bearer "+secretKey,"content-type":"application/json"},body:JSON.stringify({email:user.email,amount:Math.round(amount*100),currency:settings.s_currency||"NGN",reference,callback_url:baseUrl(req)+"/paystackcallback",metadata:{user_id:user.id,platform:"broker-javascript"}}),signal:AbortSignal.timeout(15000)});
  const body=await response.json().catch(()=>({}));
  if(!response.ok||!body.status||!body.data?.authorization_url)throw new Error(body.message||"Paystack could not initialize this payment.");
  return res.redirect(body.data.authorization_url);
 }catch(error){next(error)}
}

export async function handlePaystackCallback(req,res,next){
 const reference=String(req.query.reference||"").trim();
 if(!/^brk_[a-f0-9]{32}$/i.test(reference))return paymentError(req,res,"Paystack payment reference is invalid.");
 try{
  const secretKey = await paystackSecretKey();
  if(!secretKey)throw new Error("Paystack is not configured.");
  const response=await fetch(PAYSTACK_API+"/transaction/verify/"+encodeURIComponent(reference),{headers:{authorization:"Bearer "+secretKey,accept:"application/json"},signal:AbortSignal.timeout(15000)});
  const body=await response.json().catch(()=>({}));
  if(!response.ok||!body.status||body.data?.status!=="success")return paymentError(req,res,"Paystack could not confirm a successful payment.");
  const payment=body.data;
  if (String(payment.reference || "") !== reference) throw new Error("Paystack returned a different payment reference.");
  const userId=Number(payment.metadata?.user_id||req.user?.id);
  const amount=Number(payment.amount)/100;
  if(!Number.isSafeInteger(userId)||!Number.isFinite(amount)||amount<=0)throw new Error("Verified payment details are invalid.");
  const [[settings]]=await getPool().query("SELECT currency,s_currency,site_name,contact_email,deposit_bonus,referral_commission,referral_commission1,referral_commission2,referral_commission3,referral_commission4,referral_commission5 FROM settings WHERE id=1 LIMIT 1");
  if(!settings)throw new Error("Platform settings could not be loaded.");
  if(String(payment.currency||"").toUpperCase()!==String(settings.s_currency||"NGN").toUpperCase())throw new Error("The verified payment currency does not match the platform currency.");
  const connection=await getPool().getConnection();
  const lockName="paystack-deposit:"+reference;
  let lockAcquired=false;
  try{
   const [[lock]]=await connection.query("SELECT GET_LOCK(?, 15) AS acquired",[lockName]);
   lockAcquired=Number(lock?.acquired)===1;
   if(!lockAcquired)throw new Error("This Paystack payment is already being processed. Please retry.");
   await connection.beginTransaction();
   const [[already]]=await connection.query("SELECT id FROM deposits WHERE txn_id=? LIMIT 1 FOR UPDATE",[reference]);
   if(already){await connection.commit();req.session.depositResult={status:"Successful",amount,currency:payment.currency,reference,message:"This payment has already been credited."};return res.redirect("/dashboard/deposit-success")}
   const [[user]]=await connection.query("SELECT id,email,account_bal,bonus,ref_by FROM users WHERE id=? FOR UPDATE",[userId]);
   if(!user||String(user.email).toLowerCase()!==String(payment.customer?.email||"").toLowerCase())throw new Error("The verified payment does not match a platform user.");
   const bonus=amount*Number(settings.deposit_bonus||0)/100;
   await connection.query("INSERT INTO deposits (amount,txn_id,payment_mode,status,proof,plan,user,created_at,updated_at) VALUES (?,?, 'Paystack','Processed','Credit Card','0',?,NOW(),NOW())",[amount,reference,user.id]);
   await connection.query("UPDATE users SET account_bal=COALESCE(account_bal,0)+?,bonus=COALESCE(bonus,0)+?,cstatus='Customer',updated_at=NOW() WHERE id=?",[amount+bonus,bonus,user.id]);
   if(bonus>0)await connection.query("INSERT INTO tp__transactions (user,plan,amount,type,created_at,updated_at) VALUES (?,?,?,'Bonus',NOW(),NOW())",[user.id,"Deposit Bonus for "+(settings.currency||"")+amount+" deposited",bonus]);
   if(user.ref_by){
    const commission=amount*Number(settings.referral_commission||0)/100;
    if(commission>0){
     await connection.query("UPDATE users SET account_bal=COALESCE(account_bal,0)+?,ref_bonus=COALESCE(ref_bonus,0)+?,updated_at=NOW() WHERE id=?",[commission,commission,user.ref_by]);
     await connection.query("INSERT INTO tp__transactions (user,plan,amount,type,created_at,updated_at) VALUES (?,'Credit',?,'Ref_bonus',NOW(),NOW())",[user.ref_by,commission]);
    }
    let parent=user.ref_by;const seen=new Set([Number(user.id),Number(parent)]);
    for(let level=1;level<=5&&parent;level++){
     const [[ancestor]]=await connection.query("SELECT id,ref_by FROM users WHERE id=? LIMIT 1",[parent]);
     if(!ancestor||!ancestor.ref_by||seen.has(Number(ancestor.ref_by)))break;
     const ancestorId=Number(ancestor.ref_by);seen.add(ancestorId);
     const pct=Number(settings["referral_commission"+level]||0);const reward=amount*pct/100;
     if(reward>0){await connection.query("UPDATE users SET account_bal=COALESCE(account_bal,0)+?,ref_bonus=COALESCE(ref_bonus,0)+?,updated_at=NOW() WHERE id=?",[reward,reward,ancestorId]);await connection.query("INSERT INTO tp__transactions (user,plan,amount,type,created_at,updated_at) VALUES (?,'Credit',?,'Ref_bonus',NOW(),NOW())",[ancestorId,reward])}
     parent=ancestorId;
    }
   }
   await connection.commit();
  }catch(error){await connection.rollback();throw error}finally{if(lockAcquired){try{await connection.query("SELECT RELEASE_LOCK(?)",[lockName])}catch{}}connection.release()}
  const [[owner]] = await getPool().query("SELECT name,email,currency FROM users WHERE id=? LIMIT 1", [userId]);
  if (owner?.email) {
   try {
    await sendDepositStatusEmail({to:owner.email,name:owner.name,amount,currency:owner.currency||settings.currency||"",reference,siteName:settings.site_name||"Broker"});
    if (settings.contact_email) await sendDepositStatusEmail({to:settings.contact_email,name:owner.name,amount,currency:owner.currency||settings.currency||"",reference,siteName:settings.site_name||"Broker",forAdmin:true});
   } catch (mailError) { console.error("Paystack deposit confirmation email failed:", mailError.message); }
  }
  req.session.depositResult={status:"Successful",amount,currency:payment.currency,reference,message:"Your Paystack payment was verified and credited to your account."};
  return res.redirect("/dashboard/deposit-success");
 }catch(error){next(error)}
}
