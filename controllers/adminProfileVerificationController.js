import { getPool } from "../database/pool.js";

// Manual verification by an administrator after review.
export async function verifyUserProfile(req,res,next) {
  const id=String(req.params.id || "");
  if(!/^[1-9]\d{0,19}$/.test(id)) return res.status(400).send("Invalid user.");
  try {
    const pool=getPool();
    await pool.query(
      "UPDATE users SET account_verify = 'Verified', updated_at = NOW() WHERE id = ?",
      [id]
    );
    const [[user]]=await pool.query("SELECT account_verify FROM users WHERE id = ? LIMIT 1",[id]);
    if(!user) return res.status(404).send("User not found.");
    console.info("Manual profile verification", { adminId: req.admin?.id, userId: id });
    req.session.flash={success:"User profile is verified."};
    return res.redirect(303,"/admin/dashboard/viewuser/"+id);
  } catch(error){ return next(error); }
}
