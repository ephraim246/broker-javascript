import { isEmailEnabled } from "../services/emailPreference.js";
import { normalizeSmartsuppKey } from "../services/smartsupp.js";
import { captchaView } from "../services/recaptcha.js";
import multer from "multer";
import fs from "node:fs/promises";
import { sanitizeSiteImage, storeSiteImage } from "../services/siteAssets.js";
import { getPool } from "../database/pool.js";

const parseAppAssets = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 500 * 1024, files: 2, fields: 24, fieldSize: 65535, parts: 26 }
}).fields([{name:"logo",maxCount:1},{name:"favicon",maxCount:1}]);

export function uploadAppAssets(req, res, next) {
  return parseAppAssets(req, res, error => {
    if (!error) return next();
    req.session.flash = {error: error.code === "LIMIT_FILE_SIZE" ? "Each image must be 500 KB or smaller." : "The settings upload was invalid. Select one image per field."};
    return res.redirect(303, "/admin/settings/app?tab=info");
  });
}

const bool=(v)=>["1","true","yes","on"].includes(String(v).toLowerCase())?1:0;
function flash(req,type,message){req.session.flash={[type]:message}}
export async function showAppSettings(req,res,next){try{const [[settings]]=await getPool().query("SELECT * FROM settings WHERE id=1");if(settings)settings.s_currency=settings.s_currency||settings.scurrency||settings.currency;const [[admin]]=await getPool().query("SELECT dashboard_style FROM admins WHERE id=? LIMIT 1",[req.session.adminId]);const dark=admin?.dashboard_style!=="light";res.render("admin/Settings/AppSettings/show",{title:"Website information settings",emailEnabled:isEmailEnabled(settings),settings:settings||{},timezones:Intl.supportedValuesOf("timeZone"),text:dark?"light":"dark",bg:dark?"dark":"light",errors:[]})}catch(e){next(e)}}
export async function updateWebInfo(req, res, next) {
  const finish = (type, message) => {
    flash(req, type, message);
    return res.redirect(303, "/admin/settings/app?tab=info");
  };
  const created = [];
  let committed = false;
  let stage = "read settings";
  try {
    const [[current]] = await getPool().query("SELECT * FROM settings WHERE id=1");
    if (!current) return res.status(404).send("Settings not found");
    // Only fields actually present on this form may be changed. Missing fields
    // (including credentials and settings managed by other tabs) are preserved.
    const lengths = {newupdate:191,site_name:191,description:65535,keywords:191,timezone:191,site_title:191,install_type:20,site_address:191,welcome_message:65535,whatsapp:255,twak:24,tido:255};
    const fields = [], values = [];
    if (Object.hasOwn(req.body, "smartsupp_key")) {
      const raw = req.body.smartsupp_key;
      const key = normalizeSmartsuppKey(raw);
      if (typeof raw !== "string" || (raw.trim() && !key)) return finish("error", "Enter only your Smartsupp chat key (letters, numbers, underscores or hyphens).");
      fields.push("smartsupp_key"); values.push(key || null);
    }
    for (const [name, max] of Object.entries(lengths)) {
      if (!Object.hasOwn(req.body, name)) continue;
      if (typeof req.body[name] !== "string" || Buffer.byteLength(req.body[name], "utf8") > max) {
        return finish("error", "Invalid or too long value for " + name.replaceAll("_", " ") + ".");
      }
      const value = req.body[name].trim();
      if (["site_name", "site_title", "site_address"].includes(name) && !value) return finish("error", "Website name, title and URL are required.");
      if (name === "site_address") {
        try {
          const url = new URL(value);
          if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error();
        } catch { return finish("error", "Enter a valid website URL beginning with https:// or http://."); }
      }
      fields.push(name); values.push(value);
    }
    // Preserve the existing value when the optional numeric field is empty.
    if (req.body.trading_winrate !== undefined && req.body.trading_winrate !== "") {
      if (typeof req.body.trading_winrate !== "string" || !/^\d{1,3}$/.test(req.body.trading_winrate) || Number(req.body.trading_winrate) < 1 || Number(req.body.trading_winrate) > 100) {
        return finish("error", "Trading win rate must be a whole percentage between 1 and 100.");
      }
      fields.push("trading_winrate"); values.push(Number(req.body.trading_winrate));
    }
    // Validate both images in memory before writing either one to public disk.
    const sanitized = [];
    for (const kind of ["logo", "favicon"]) {
      const uploaded = req.files?.[kind]?.[0];
      if (!uploaded) continue;
      try { sanitized.push([kind, await sanitizeSiteImage(uploaded.buffer, kind)]); }
      catch (error) { return finish("error", (kind === "logo" ? "Logo: " : "Favicon: ") + error.message); }
    }
    for (const [kind, image] of sanitized) {
      stage = "write " + kind;
      const stored = await storeSiteImage(image, kind);
      created.push(stored.fullPath);
      fields.push(kind); values.push(stored.stored);
    }
    stage = "save settings";
    if (fields.length) await getPool().query("UPDATE settings SET " + fields.map(k=>k+"=?").join(",") + ",updated_at=NOW() WHERE id=1", values);
    committed = true;
    return finish("success", "Website settings saved.");
  } catch (error) {
    if (!committed) await Promise.allSettled(created.map(file=>fs.unlink(file)));
    const code = String(error?.code || "UNKNOWN").replace(/[^A-Z0-9_]/g, "").slice(0, 64) || "UNKNOWN";
    console.error("Website settings update failed:", stage, code);
    const image = stage.startsWith("write ") ? stage.slice(6) : "";
    if (image && ["EACCES", "EPERM", "EROFS"].includes(code)) return finish("error", "The " + image + " upload directory is not writable by the application. Check service permissions (" + code + ").");
    if (image && ["ENOSPC", "EDQUOT"].includes(code)) return finish("error", "The server has insufficient disk space to store the " + image + ".");
    return finish("error", "Website settings could not be saved (" + stage + ", " + code + "). Check server logs.");
  }
}
export async function updatePreferences(req,res,next) {
  try {
    if (req.body.captcha === "true") {
      const [[config]]=await getPool().query("SELECT capt_sitekey,capt_secret FROM settings WHERE id=1");
      if(!captchaView(config).captchaSiteKey) return res.status(422).json({message:"Save both Google reCAPTCHA keys before enabling verification."});
    }
    const fields={contact_email:"contact_email",currency:"currency",s_currency:"s_currency",weekend_trade:"weekend_trade",location:"location",trade_mode:"trade_mode",enable_verification:"enail_verify",google_translate:"googlet",enable_kyc:"enable_kyc",enable_kyc_registration:"enable_kyc_registration",captcha:"captcha",enable_with:"withdraw",enable_social_login:"social",enable_annoc:"annouc",redirect_url:"redirect_url",should_cancel_plan:"should_cancel_plan"};
    const sets=[],values=[];
    for(const [column,key] of Object.entries(fields)){
      if (!Object.hasOwn(req.body,key)) continue;
      if(typeof req.body[key] !== "string") return res.status(422).json({message:"Invalid preference value."});
      sets.push(column+"=?"); values.push(req.body[key]);
    }
    if (Object.hasOwn(req.body,"return_capital")) {
      sets.push("return_capital=?"); values.push(bool(req.body.return_capital));
    }
    let emailEnabled;
    if (Object.hasOwn(req.body,"email_enabled")) {
      if (!["true","false"].includes(req.body.email_enabled)) return res.status(422).json({message:"Select On or Off for outgoing email."});
      emailEnabled=req.body.email_enabled==="true";
      sets.push("email_enabled=?"); values.push(emailEnabled?1:0);
    }
    if(sets.length) await getPool().query("UPDATE settings SET "+sets.join(",")+",updated_at=NOW() WHERE id=1",values);
    return res.json({status:200,success:"Settings saved successfully.",emailEnabled});
  } catch(e){next(e)}
}
export async function updateEmailSettings(req,res,next){try{const fields={mail_server:"server",emailfrom:"emailfrom",emailfromname:"emailfromname",smtp_host:"smtp_host",smtp_port:"smtp_port",smtp_encrypt:"smtp_encrypt",smtp_user:"smtp_user",smtp_password:"smtp_password",google_id:"google_id",google_secret:"google_secret",google_redirect:"google_redirect",capt_secret:"capt_secret",capt_sitekey:"capt_sitekey"};
  const values=Object.values(fields).map(key=>req.body[key]??null);
  const assignments=Object.keys(fields).map(key=>{
    if(key==="smtp_password"){
      // Never send a previously stored password to a different server.
      return "smtp_password=COALESCE(NULLIF(?,''),IF(smtp_host <=> ? AND smtp_user <=> ?,smtp_password,NULL))";
    }
    if(key==="google_secret" || key==="capt_secret") return key+"=COALESCE(NULLIF(?,''),"+key+")";
    return key+"=?";
  });
  // MySQL evaluates UPDATE assignments left to right. Check the old host first.
  const index=Object.keys(fields).indexOf("smtp_password");
  assignments.unshift(assignments.splice(index,1)[0]);
  values.unshift(values.splice(index,1)[0],req.body.smtp_host??null,req.body.smtp_user??null);
  await getPool().query("UPDATE settings SET "+assignments.join(",")+",updated_at=NOW() WHERE id=1",values);
  res.json({status:200,success:"Email settings saved successfully."})}catch(e){next(e)}}
export async function showReferralSettings(req,res,next){try{const [[settings]]=await getPool().query("SELECT * FROM settings WHERE id=1");res.render("admin/Settings/ReferralSettings/show",{title:"Referral settings",settings})}catch(e){next(e)}}
export async function updateReferralSettings(req,res,next){try{const fields={referral_commission:"ref_commission",referral_commission1:"ref_commission1",referral_commission2:"ref_commission2",referral_commission3:"ref_commission3",referral_commission4:"ref_commission4",referral_commission5:"ref_commission5"};const vals=Object.values(fields).map(k=>Number(req.body[k]||0));if(vals.some(v=>!Number.isFinite(v)||v<0)){req.session.flash={message:"Referral values must be non-negative numbers."};return res.redirect("back")}await getPool().query("UPDATE settings SET "+Object.keys(fields).map(k=>k+"=?").join(",")+",updated_at=NOW() WHERE id=?",[...vals,Number(req.body.id)||1]);req.session.flash={success:"Referral settings saved."};return res.redirect("back")}catch(e){next(e)}}
export async function updateOtherBonus(req,res,next){try{const deposit=Number(req.body.deposit_bonus),signup=Number(req.body.signup_bonus);if(!Number.isFinite(deposit)||deposit<0||!Number.isFinite(signup)||signup<0){req.session.flash={message:"Bonus amounts must be non-negative."};return res.redirect("back")}await getPool().query("UPDATE settings SET deposit_bonus=?,signup_bonus=?,updated_at=NOW() WHERE id=?",[deposit,signup,Number(req.body.id)||1]);req.session.flash={success:"Bonus settings saved."};return res.redirect("back")}catch(e){next(e)}}
export async function showSubscriptionSettings(req,res,next){try{const [[settings]]=await getPool().query("SELECT * FROM settings WHERE id=1");res.render("admin/Settings/SubscriptionSettings/show",{title:"Subscription settings",settings})}catch(e){next(e)}}
export async function updateSubscriptionSettings(req,res,next){try{const vals=[Number(req.body.monthlyfee),Number(req.body.quaterlyfee),Number(req.body.yearlyfee)];if(vals.some(v=>!Number.isFinite(v)||v<0)){req.session.flash={message:"Subscription fees must be valid non-negative numbers."};return res.redirect("back")}await getPool().query("UPDATE settings SET monthlyfee=?,quarterlyfee=?,yearlyfee=?,updated_at=NOW() WHERE id=?",[...vals,Number(req.body.id)||1]);req.session.flash={success:"Subscription settings saved."};return res.redirect("back")}catch(e){next(e)}}
export async function updatePaymentPreferences(req,res,next){try{await getPool().query("UPDATE settings SET withdrawal_option=?,deposit_option=?,auto_merchant_option=?,deduction_option=?,credit_card_provider=?,updated_at=NOW() WHERE id=1",[req.body.withdrawal_option,req.body.deposit_option,req.body.merchat,req.body.deduction_option,req.body.credit_card_provider]);await getPool().query("UPDATE settings_conts SET minamt=? WHERE id=1",[req.body.minamt]);req.session.flash={success:"Payment options saved."};return res.redirect("back")}catch(e){next(e)}}
export async function updateGatewaySettings(req, res, next) {
  try {
    const [[currentSettings]] = await getPool().query("SELECT s_s_k, pp_cs FROM settings WHERE id=1 LIMIT 1");
    const [[currentPaystack]] = await getPool().query("SELECT paystack_secret_key FROM paystacks WHERE id=1 LIMIT 1");
    const [[currentMore]] = await getPool().query("SELECT flw_secret_key, flw_secret_hash, bnc_api_key, bnc_secret_key FROM settings_conts WHERE id=1 LIMIT 1");
    await getPool().query(
      "UPDATE settings SET s_s_k=?,s_p_k=?,pp_ci=?,pp_cs=?,updated_at=NOW() WHERE id=1",
      [req.body.s_s_k || currentSettings?.s_s_k || "", req.body.s_p_k, req.body.pp_ci, req.body.pp_cs || currentSettings?.pp_cs || ""]
    );
    await getPool().query(
      "UPDATE paystacks SET paystack_public_key=?,paystack_secret_key=?,paystack_url=?,paystack_email=? WHERE id=1",
      [req.body.paystack_public_key, req.body.paystack_secret_key || currentPaystack?.paystack_secret_key || "", req.body.paystack_url, req.body.paystack_email]
    );
    await getPool().query(
      "UPDATE settings_conts SET flw_public_key=?,flw_secret_key=?,flw_secret_hash=?,bnc_api_key=?,bnc_secret_key=? WHERE id=1",
      [req.body.flw_public_key, req.body.flw_secret_key || currentMore?.flw_secret_key || "", req.body.flw_secret_hash || currentMore?.flw_secret_hash || "", req.body.bnc_api_key || currentMore?.bnc_api_key || "", req.body.bnc_secret_key || currentMore?.bnc_secret_key || ""]
    );
    req.session.flash = { success: "Gateway settings updated." };
    return res.redirect("back");
  } catch (error) { next(error); }
}

export async function updateTransferSettings(req,res,next){try{await getPool().query("UPDATE settings_conts SET use_transfer=?,min_transfer=?,transfer_charges=? WHERE id=1",[req.body.usertransfer,req.body.min_transfer,req.body.charges]);req.session.flash={success:"Transfer settings updated."};return res.redirect("back")}catch(e){next(e)}}

export async function showTermsPolicy(req, res, next) {
  try {
    const [[terms]] = await getPool().query("SELECT * FROM terms_privacies WHERE id = 1 LIMIT 1");
    return res.render("admin/Settings/FrontendSettings/privacy", {
      title: "Privacy Policy",
      terms: terms || { description: "", useterms: "yes" }
    });
  } catch (error) {
    return next(error);
  }
}

export async function saveTermsPolicy(req, res, next) {
  try {
    const description = String(req.body.termsprivacy || "");
    const useTerms = req.body.terms === "no" ? "no" : "yes";
    await getPool().query(
      "INSERT INTO terms_privacies (id, description, useterms, created_at, updated_at) VALUES (1, ?, ?, NOW(), NOW()) ON DUPLICATE KEY UPDATE description = VALUES(description), useterms = VALUES(useterms), updated_at = NOW()",
      [description, useTerms]
    );
    req.session.flash = { success: "Terms and Privacy Policy Updated Successfully!" };
    return res.redirect("/admin/dashboard/privacy-policy");
  } catch (error) {
    return next(error);
  }
}
