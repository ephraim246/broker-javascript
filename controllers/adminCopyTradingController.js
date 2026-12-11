import { getPool } from "../database/pool.js";

export async function listCopyExperts(req,res,next){try{
 const [experts]=await getPool().query("SELECT c.*, COUNT(u.id) copiers, SUM(u.active='yes') active_copiers_count FROM copytradings c LEFT JOIN user_copytradings u ON u.cptrading=c.id GROUP BY c.id ORDER BY c.created_at DESC");
 res.render("admin.copy.index",{title:"Manage Expert Traders",experts});
}catch(e){next(e)}}
export function createCopyExpertPage(req,res){res.render("admin.copy.create",{title:"Add New Expert Trader"});}
export async function createCopyExpert(req,res,next){try{
 const {name,rating,equity,total_profit,win_rate,total_trades,price,tag,description,status}=req.body;
 if(!name||!Number.isInteger(Number(rating))||Number(rating)<1||Number(rating)>5||Number(price)<=0||!["active","inactive"].includes(status)){req.session.flash={message:"Enter valid expert trader details."};return res.redirect("back")}
 await getPool().query("INSERT INTO copytradings (name,rating,equity,total_profit,win_rate,total_trades,price,tag,description,status,photo,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,NOW(),NOW())",[name,Number(rating),Number(equity)||0,Number(total_profit)||0,Number(win_rate)||0,Number(total_trades)||0,Number(price),tag||null,description||null,status,req.file?.filename||null]);
 req.session.flash={success:"Expert trader added."};res.redirect("/admin/copy");
}catch(e){next(e)}}
export async function updateCopyExpert(req,res,next){try{
 const {id,name,rating,equity,total_profit,win_rate,total_trades,price,tag,description,status}=req.body;
 await getPool().query("UPDATE copytradings SET name=?,rating=?,equity=?,total_profit=?,win_rate=?,total_trades=?,price=?,tag=?,description=?,status=?,updated_at=NOW() WHERE id=?",[name,Number(rating),Number(equity)||0,Number(total_profit)||0,Number(win_rate)||0,Number(total_trades)||0,Number(price),tag||null,description||null,status,id]);
 req.session.flash={success:"Expert trader updated."};res.redirect("/admin/copy");
}catch(e){next(e)}}
export async function deleteCopyExpert(req,res,next){try{
 const connection=await getPool().getConnection();
 try{await connection.beginTransaction();const [[count]]=await connection.query("SELECT COUNT(*) total FROM user_copytradings WHERE cptrading=? AND active='yes'",[req.params.id]);if(Number(count.total)>0){await connection.rollback();req.session.flash={message:"Cannot delete an expert with active copiers."};return res.redirect("back")}await connection.query("DELETE FROM user_copytradings WHERE cptrading=?",[req.params.id]);await connection.query("DELETE FROM copytradings WHERE id=?",[req.params.id]);await connection.commit();req.session.flash={success:"Expert trader deleted."};res.redirect("/admin/copy");}
 catch(e){await connection.rollback();throw e}finally{connection.release()}
}catch(e){next(e)}}
export async function activeCopyTrades(req,res,next){try{const [copyTrades]=await getPool().query("SELECT u.*,c.name expert_name,usr.name user_name FROM user_copytradings u LEFT JOIN copytradings c ON c.id=u.cptrading LEFT JOIN users usr ON usr.id=u.user WHERE u.active='yes' ORDER BY u.created_at DESC");res.render("admin.copy.active-trades",{title:"Active Copy Trades",copyTrades})}catch(e){next(e)}}
export async function copyTradingStats(req,res,next){try{const [[stats]]=await getPool().query("SELECT (SELECT COUNT(*) FROM copytradings) total_experts,(SELECT COUNT(*) FROM copytradings WHERE status='active') active_experts,(SELECT COUNT(*) FROM user_copytradings) total_copy_trades,(SELECT COUNT(*) FROM user_copytradings WHERE active='yes') active_copy_trades,(SELECT COALESCE(SUM(price),0) FROM user_copytradings WHERE active='yes') total_invested,(SELECT COALESCE(SUM(total_profit),0) FROM user_copytradings WHERE active='yes') total_profit,(SELECT COUNT(DISTINCT user) FROM user_copytradings WHERE active='yes') total_users_copying");res.render("admin.copy.statistics",{title:"Copy Trading Statistics",stats})}catch(e){next(e)}}
