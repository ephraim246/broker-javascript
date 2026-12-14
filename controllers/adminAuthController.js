import bcrypt from "bcryptjs";
import { getPool } from "../database/pool.js";

export async function showAdminLogin(req, res, next) {
  try {
    const [rows] = await getPool().query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    res.render("auth/adminlogin", { title: "Admin Login", settings: rows[0] || {} });
  } catch (error) { next(error); }
}

export async function adminLogin(req, res, next) {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    if (!email || !password) {
      req.session.flash = { message: "Enter your email and password." };
      return res.redirect("/adminlogin/remedy");
    }
    const [rows] = await getPool().query("SELECT * FROM admins WHERE email = ? AND status = 'active' LIMIT 1", [email]);
    const admin = rows[0];
    if (!admin || !(await bcrypt.compare(password, admin.password))) {
      req.session.flash = { message: "The provided credentials do not match our records." };
      return res.redirect("/adminlogin/remedy");
    }
    if (admin.enable_2fa === "enabled") {
      const { randomInt } = await import("node:crypto");
      const code = String(randomInt(10000, 100000));
      await getPool().query("UPDATE admins SET token_2fa=?,pass_2fa='false' WHERE id=?",[code,admin.id]);
      const [settingsRows] = await getPool().query("SELECT site_name FROM settings WHERE id=1 LIMIT 1");
      if(!process.env.SMTP_HOST||!process.env.SMTP_USER||!process.env.SMTP_PASS){
        req.session.flash={message:"Two-factor email is not configured. Contact the administrator."};
        return res.redirect("/adminlogin/remedy");
      }
      const nodemailer=(await import("nodemailer")).default;
      const mailer=nodemailer.createTransport({host:process.env.SMTP_HOST,port:Number(process.env.SMTP_PORT||587),secure:String(process.env.SMTP_SECURE||"false")==="true",auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASS}});
      await mailer.sendMail({from:process.env.SMTP_FROM||process.env.SMTP_USER,to:admin.email,subject:"Admin Two Factor Code",text:"Your "+(settingsRows[0]?.site_name||"admin")+" verification code is "+code+". Do not share this code."});
      req.session.regenerate(error=>{
        if(error)return next(error);
        req.session.pendingAdminId=admin.id;
        req.session.pendingAdminAt=Date.now();
        req.session.twoFactorAttempts=0;
        res.redirect("/admin/two-factor");
      });
      return;
    }
    req.session.adminId = admin.id;
    req.session.regenerate(error => {
      if (error) return next(error);
      req.session.adminId = admin.id;
      res.redirect("/admin/dashboard");
    });
  } catch (error) { next(error); }
}

export function adminLogout(req, res, next) {
  req.session.destroy(error => {
    if (error) return next(error);
    res.clearCookie("connect.sid");
    res.redirect("/adminlogin/remedy");
  });
}

export async function showAdminTwoFactor(req,res,next){
  try{
    if(!req.session?.pendingAdminId)return res.redirect("/adminlogin/remedy");
    const [rows]=await getPool().query("SELECT id FROM settings WHERE id=1 LIMIT 1");
    return res.render("auth/two_factor",{title:"Admin Two-Factor Authentication",settings:rows[0]||{}});
  }catch(error){next(error)}
}

export async function verifyAdminTwoFactor(req,res,next){
  try{
    const adminId=req.session?.pendingAdminId;
    const code=String(req.body.twofa||"").trim();
    if(!adminId)return res.redirect("/adminlogin/remedy");
    if(!req.session.pendingAdminAt || Date.now()-req.session.pendingAdminAt>10*60*1000){
      req.session.pendingAdminId=null;
      req.session.pendingAdminAt=null;
      req.session.flash={message:"Your verification code expired. Please sign in again."};
      return res.redirect("/adminlogin/remedy");
    }
    req.session.twoFactorAttempts=(req.session.twoFactorAttempts||0)+1;
    if(req.session.twoFactorAttempts>5){
      req.session.pendingAdminId=null;
      req.session.flash={message:"Too many incorrect attempts. Please sign in again."};
      return res.redirect("/adminlogin/remedy");
    }
    if(!/^\d{5}$/.test(code)){
      req.session.flash={message:"Enter the verification code."};
      return res.redirect("/admin/two-factor");
    }
    const [rows]=await getPool().query("SELECT id,email,token_2fa,enable_2fa FROM admins WHERE id=? AND status='active' LIMIT 1",[adminId]);
    const admin=rows[0];
    if(!admin||admin.enable_2fa!=="enabled"||String(admin.token_2fa||"")!==code){
      req.session.flash={message:"Incorrect verification code."};
      return res.redirect("/admin/two-factor");
    }
    const minutes=Math.max(5,Number(process.env.ADMIN_SESSION_MINUTES||120));
    await getPool().query("UPDATE admins SET token_2fa_expiry=DATE_ADD(NOW(),INTERVAL ? MINUTE),pass_2fa='true' WHERE id=?",[minutes,admin.id]);
    req.session.regenerate(error=>{
      if(error)return next(error);
      req.session.adminId=admin.id;
      req.session.pendingAdminId=null;
      req.session.pendingAdminAt=null;
      req.session.twoFactorAttempts=0;
      res.redirect("/admin/dashboard");
    });
  }catch(error){next(error)}
}
