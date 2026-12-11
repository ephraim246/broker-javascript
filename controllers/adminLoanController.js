import { getPool } from "../database/pool.js";

export async function listLoanApplications(req,res,next){
 try{
  const [plans]=await getPool().query("SELECT l.*,u.name AS user_name,u.email AS user_email,u.currency FROM loans l LEFT JOIN users u ON u.id=l.user ORDER BY l.id DESC");
  const [[settings]]=await getPool().query("SELECT currency FROM settings WHERE id=1 LIMIT 1");
  return res.render("admin/Plans/loans",{title:"Active Loans",plans,settings:settings||{}});
 }catch(error){next(error)}
}
export async function updateLoanStatus(req,res,next){
 const allowed=new Set(["Pending","Approved","Rejected","Active","Completed"]);
 const status=String(req.params.status||"");
 if(!allowed.has(status)){req.session.flash={message:"Invalid loan status."};return res.redirect("/admin/dashboard/active-loans")}
 try{
  const [result]=await getPool().query("UPDATE loans SET active=?,updated_at=NOW() WHERE id=?",[status,req.params.id]);
  req.session.flash=result.affectedRows?{success:"Loan state changed to "+status}:{message:"Loan not found."};
  return res.redirect("/admin/dashboard/active-loans");
 }catch(error){next(error)}
}
export async function deleteLoanApplication(req,res,next){
 try{
  const [result]=await getPool().query("DELETE FROM loans WHERE id=?",[req.params.id]);
  req.session.flash=result.affectedRows?{success:"Loan application deleted."}:{message:"Loan not found."};
  return res.redirect("/admin/dashboard/active-loans");
 }catch(error){next(error)}
}
