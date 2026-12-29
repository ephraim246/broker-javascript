import bcrypt from "bcryptjs";
import QRCode from "qrcode";
import {getPool} from "../database/pool.js";
import {getSessionMaxAge} from "../services/sessionLifetime.js";
import {newSecret,newRecoveryCodes,seal,unseal,verifyCode,useRecoveryCode} from "../services/twoFactor.js";
function expired(s){return !s.pendingTwoFactorAt||Date.now()-s.pendingTwoFactorAt>300000;}
export async function beginUserTwoFactorSetup(req,res,next){try{const [[u]]=await getPool().query("SELECT password,two_factor_secret FROM users WHERE id=?",[req.user.id]);if(!u||!(await bcrypt.compare(String(req.body.current_password||""),u.password))){req.session.flash={message:"Your current password is incorrect."};return res.redirect("/dashboard/account-settings");}if(u.two_factor_secret){req.session.flash={message:"Two-factor authentication is already enabled."};return res.redirect("/dashboard/account-settings");}const secret=newSecret(),issuer=String(process.env.TWO_FACTOR_ISSUER||"Broker"),label=encodeURIComponent(issuer+":"+req.user.email),uri="otpauth://totp/"+label+"?secret="+secret+"&issuer="+encodeURIComponent(issuer)+"&algorithm=SHA1&digits=6&period=30";req.session.pendingUserTwoFactorSecret=secret;req.session.pendingUserTwoFactorAt=Date.now();const qrCode=await QRCode.toDataURL(uri,{width:220,margin:2});return res.render("user/two-factor-setup",{title:"Set Up Two-Factor Authentication",secret,qrCode});}catch(e){next(e);}}
export async function confirmUserTwoFactorSetup(req,res,next){try{const secret=req.session.pendingUserTwoFactorSecret;if(!secret||!req.session.pendingUserTwoFactorAt||Date.now()-req.session.pendingUserTwoFactorAt>300000){delete req.session.pendingUserTwoFactorSecret;delete req.session.pendingUserTwoFactorAt;req.session.flash={message:"Two-factor setup expired. Start again."};return res.redirect("/dashboard/account-settings");}if(!verifyCode(secret,req.body.code)){req.session.flash={message:"The authenticator code is incorrect or setup expired. Try again."};return res.redirect("/dashboard/account-settings");}const codes=newRecoveryCodes();await getPool().query("UPDATE users SET two_factor_secret=?,two_factor_recovery_codes=?,updated_at=NOW() WHERE id=?",[seal(secret),seal(codes),req.user.id]);delete req.session.pendingUserTwoFactorSecret;delete req.session.pendingUserTwoFactorAt;return res.render("user/two-factor-recovery",{title:"Save Your Recovery Codes",codes});}catch(e){next(e);}}
export async function disableUserTwoFactor(req,res,next){try{const [[u]]=await getPool().query("SELECT password,two_factor_secret FROM users WHERE id=?",[req.user.id]);if(!u?.two_factor_secret||!(await bcrypt.compare(String(req.body.current_password||""),u.password))){req.session.flash={message:"Password incorrect or two-factor authentication is not enabled."};return res.redirect("/dashboard/account-settings");}await getPool().query("UPDATE users SET two_factor_secret=NULL,two_factor_recovery_codes=NULL,updated_at=NOW() WHERE id=?",[req.user.id]);req.session.flash={success:"Two-factor authentication disabled."};return res.redirect("/dashboard/account-settings");}catch(e){next(e);}}
export async function showUserTwoFactorChallenge(req,res,next){try{if(!req.session.pendingTwoFactorUserId||expired(req.session)){delete req.session.pendingTwoFactorUserId;return res.redirect("/login");}return res.render("auth/user-two-factor-challenge",{title:"Two-Factor Verification"});}catch(e){next(e);}}
export async function verifyUserTwoFactorChallenge(req,res,next){try{const id=req.session.pendingTwoFactorUserId;if(!id||expired(req.session)){delete req.session.pendingTwoFactorUserId;return res.redirect("/login");}const attemptNow=Date.now();if(!req.session.twoFactorAttemptStartedAt||attemptNow-req.session.twoFactorAttemptStartedAt>=60000){req.session.twoFactorAttemptStartedAt=attemptNow;req.session.twoFactorAttempts=0;}req.session.twoFactorAttempts=(req.session.twoFactorAttempts||0)+1;if(req.session.twoFactorAttempts>5){req.session.flash={message:"Too many verification attempts. Wait one minute before trying again."};return res.redirect("/two-factor-challenge");}const [[u]]=await getPool().query("SELECT id,two_factor_secret,two_factor_recovery_codes FROM users WHERE id=? AND status='active'",[id]);if(!u?.two_factor_secret)return res.redirect("/login");const code=String(req.body.code||"").trim();let ok=false;if(/^\d{6}$/.test(code))ok=verifyCode(unseal(u.two_factor_secret),code);else if(u.two_factor_recovery_codes){const remaining=useRecoveryCode(unseal(u.two_factor_recovery_codes),code);if(remaining){await getPool().query("UPDATE users SET two_factor_recovery_codes=? WHERE id=?",[seal(remaining),id]);ok=true;}}if(!ok){req.session.flash={message:"Incorrect authenticator or recovery code."};return res.redirect("/two-factor-challenge");}const pendingEmail=req.session.twoFactorEmailPending;const remember=Boolean(req.session.pendingTwoFactorRemember);req.session.regenerate(err=>{if(err)return next(err);req.session.userId=u.id;req.session.cookie.maxAge=getSessionMaxAge(remember);if(pendingEmail){req.session.flash={message:"Please verify your email address before continuing."};return res.redirect("/verify-email");}return res.redirect("/dashboard");});}catch(e){next(e);}}

export async function showUserTwoFactorRecoveryCodes(req,res,next){
 try{
  const [[user]]=await getPool().query("SELECT password,two_factor_secret,two_factor_recovery_codes FROM users WHERE id=? LIMIT 1",[req.user.id]);
  if(!user?.two_factor_secret||!user.two_factor_recovery_codes||!(await bcrypt.compare(String(req.body.current_password||""),user.password))){
   req.session.flash={message:"Your password is incorrect or recovery codes are unavailable."};
   return res.redirect("/dashboard/account-settings");
  }
  const codes=unseal(user.two_factor_recovery_codes);
  if(!Array.isArray(codes))throw new Error("Stored recovery codes are invalid.");
  return res.render("user/two-factor-recovery",{title:"Your Recovery Codes",codes,existing:true});
 }catch(error){next(error);}
}

export async function regenerateUserTwoFactorRecoveryCodes(req,res,next){
 try{
  const [[user]]=await getPool().query("SELECT password,two_factor_secret FROM users WHERE id=? LIMIT 1",[req.user.id]);
  if(!user?.two_factor_secret||!(await bcrypt.compare(String(req.body.current_password||""),user.password))){
   req.session.flash={message:"Your password is incorrect or two-factor authentication is not enabled."};
   return res.redirect("/dashboard/account-settings");
  }
  const codes=newRecoveryCodes();
  await getPool().query("UPDATE users SET two_factor_recovery_codes=?,updated_at=NOW() WHERE id=?",[seal(codes),req.user.id]);
  return res.render("user/two-factor-recovery",{title:"New Recovery Codes",codes});
 }catch(error){next(error);}
}
