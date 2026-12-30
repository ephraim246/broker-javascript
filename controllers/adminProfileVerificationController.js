import { getPool } from "../database/pool.js";

// Reconcile the profile status with the latest approved identity verification.
export async function verifyUserProfile(req,res,next) {
  const id=String(req.params.id || "");
  if(!/^[1-9]\d{0,19}$/.test(id)) return res.status(400).send("Invalid user.");
  try {
    const pool=getPool();
    await pool.query(
      "UPDATE users SET account_verify = 'Verified', updated_at = NOW() WHERE id = ? AND (SELECT status FROM kycs WHERE user_id = users.id ORDER BY id DESC LIMIT 1) = 'Verified'",
      [id]
    );
    const [[user]]=await pool.query("SELECT account_verify FROM users WHERE id = ? LIMIT 1",[id]);
    if(!user) return res.status(404).send("User not found.");
    req.session.flash=user.account_verify==="Verified"
      ? {success:"User profile is verified."}
      : {message:"Review and approve the user's identity verification application first."};
    return res.redirect(303,"/admin/dashboard/viewuser/"+id);
  } catch(error){ return next(error); }
}
