import bcrypt from "bcryptjs";
import { getPool } from "../database/pool.js";
import { sendCustomEmail } from "../services/mailer.js";
function flash(req,type,message){req.session.flash={[type]:message}}
export async function blockAdmin(req,res,next){try{await getPool().query("UPDATE admins SET acnt_type_active='blocked',updated_at=NOW() WHERE id=?",[req.params.id]);flash(req,"success","Manager Blocked");res.redirect("back")}catch(e){next(e)}}
export async function unblockAdmin(req,res,next){try{await getPool().query("UPDATE admins SET acnt_type_active='active',updated_at=NOW() WHERE id=?",[req.params.id]);flash(req,"success","Manager Unblocked");res.redirect("back")}catch(e){next(e)}}
export async function deleteAdmin(req,res,next){try{if(Number(req.params.id)===Number(req.session.adminId)){flash(req,"message","You cannot delete your own admin account.");return res.redirect("back")}await getPool().query("DELETE FROM admins WHERE id=?",[req.params.id]);flash(req,"success","Manager has been deleted!");res.redirect("back")}catch(e){next(e)}}
export async function editAdmin(req,res,next){
  try {
    const {user_id,fname,l_name,email,phone,type}=req.body;
    if(!user_id || !fname || !l_name || !email || !/^\S+@\S+\.\S+$/.test(String(email).trim())) {
      flash(req,"error","Enter valid admin details.");
      return res.redirect("back");
    }
    await getPool().query(
      "UPDATE admins SET firstName=?,lastName=?,email=?,phone=?,type=?,updated_at=NOW() WHERE id=?",
      [String(fname).trim(),String(l_name).trim(),String(email).trim(),phone||null,type||null,user_id]
    );
    flash(req,"success","Account updated Successfully!");
    return res.redirect("back");
  } catch(error) {
    if(error.code==="ER_DUP_ENTRY") {
      flash(req,"error","That email is already in use.");
      return res.redirect("back");
    }
    return next(error);
  }
}
export async function saveAdmin(req,res,next){
  try {
    const {fname,l_name,email,phone,type,password,password_confirmation}=req.body;
    const cleanEmail=String(email||"").trim();
    if(!fname || !l_name || String(fname).length>255 || String(l_name).length>255 ||
       !/^\S+@\S+\.\S+$/.test(cleanEmail) || cleanEmail.length>255 ||
       String(password||"").length<8 || password!==password_confirmation) {
      flash(req,"error","Check the first name, last name, email and password. Password must contain at least 8 characters and both password fields must match.");
      return res.redirect("back");
    }
    const hash=await bcrypt.hash(password,12);
    await getPool().query(
      "INSERT INTO admins (firstName,lastName,email,phone,type,acnt_type_active,status,dashboard_style,password,created_at,updated_at) VALUES (?,?,?,?,?,'active','active','light',?,NOW(),NOW())",
      [String(fname).trim(),String(l_name).trim(),cleanEmail,phone||null,type||null,hash]
    );
    flash(req,"success","Manager added Sucessfull!y");
    return res.redirect("back");
  } catch(error) {
    if(error.code==="ER_DUP_ENTRY") {
      flash(req,"error","That email is already in use.");
      return res.redirect("back");
    }
    return next(error);
  }
}
export async function updateAdminPassword(req,res,next){try{const {old_password,password,password_confirmation}=req.body;if(!password||password.length<8||password!==password_confirmation){flash(req,"message","New passwords must match and contain at least 8 characters.");return res.redirect("back")}const [[admin]]=await getPool().query("SELECT password FROM admins WHERE id=?",[req.session.adminId]);if(!admin||!(await bcrypt.compare(old_password||"",admin.password))){flash(req,"message","Incorrect Old Password");return res.redirect("back")}const hash=await bcrypt.hash(password,12);await getPool().query("UPDATE admins SET password=?,updated_at=NOW() WHERE id=?",[hash,req.session.adminId]);flash(req,"success","Password Changed Sucessfully");res.redirect("back")}catch(e){next(e)}}
export async function updateAdminProfile(req,res,next){try{const {name,lname,phone,token}=req.body;await getPool().query("UPDATE admins SET firstName=?,lastName=?,phone=?,enable_2fa=?,updated_at=NOW() WHERE id=?",[name,lname,phone||null,token,req.session.adminId]);flash(req,"success","Action successful!.");res.redirect("back")}catch(e){next(e)}}
export async function changeAdminStyle(req,res,next){try{const style=["true","1","on"].includes(String(req.body.style).toLowerCase())?"dark":"light";await getPool().query("UPDATE admins SET dashboard_style=? WHERE id=?",[style,req.session.adminId]);res.json({success:"Changed",dashboard_style:style})}catch(e){next(e)}}


export async function sendAdminEmail(req, res, next) {
  const adminId = Number(req.body.user_id);
  const subject = String(req.body.subject || "").trim();
  const message = String(req.body.message || req.body["message "] || "").trim();
  if (!Number.isSafeInteger(adminId) || adminId <= 0 || !subject || subject.length > 255 || !message || message.length > 10000) {
    flash(req, "error", "Enter a valid manager, subject and message.");
    return res.redirect("back");
  }
  try {
    const [[recipient]] = await getPool().query(
      "SELECT id, firstName, lastName, email FROM admins WHERE id = ? LIMIT 1",
      [adminId]
    );
    if (!recipient) return res.status(404).send("Manager not found.");
    if (!recipient.email) {
      flash(req, "error", "This manager does not have an email address.");
      return res.redirect("back");
    }
    const name = [recipient.firstName, recipient.lastName].filter(Boolean).join(" ") || "Manager";
    await sendCustomEmail({ to: recipient.email, subject, message: "Hello " + name + ",\n\n" + message });
    flash(req, "success", "Your message was sent successfully!");
    return res.redirect("back");
  } catch (error) { return next(error); }
}

export async function listManagers(req, res, next) {
  try {
    const [admins] = await getPool().query(
      "SELECT id, firstName, lastName, email, phone, type, status, acnt_type_active FROM admins ORDER BY id DESC"
    );
    return res.render("admin/madmin", { title: "Managers List", admins, admin: req.admin });
  } catch (error) { return next(error); }
}
