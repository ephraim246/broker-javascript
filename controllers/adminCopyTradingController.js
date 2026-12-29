import { getPool } from "../database/pool.js";
import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import { randomBytes } from "node:crypto";

const photoDirectory = path.resolve("public/uploads/copy-experts");
fs.mkdirSync(photoDirectory, { recursive: true });
const photoStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, photoDirectory),
  filename: (_req, file, cb) => cb(null, Date.now() + "_" + randomBytes(8).toString("hex") + path.extname(file.originalname).toLowerCase())
});
export const uploadCopyExpertPhoto = multer({
  storage: photoStorage,
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const valid = ["image/jpeg", "image/png", "image/gif"].includes(file.mimetype);
    cb(valid ? null : new Error("Upload a JPG, PNG or GIF image."), valid);
  }
}).single("photo");

function removeCopyExpertPhoto(photo) {
  if (!photo) return;
  fs.unlink(path.join(photoDirectory, path.basename(String(photo))), () => {});
}

export async function listCopyExperts(req,res,next){try{
 const [experts]=await getPool().query("SELECT c.*, COUNT(u.id) copiers, SUM(u.active='yes') active_copiers_count FROM copytradings c LEFT JOIN user_copytradings u ON u.cptrading=c.id GROUP BY c.id ORDER BY c.created_at DESC");
 res.render("admin/copy/index",{title:"Manage Expert Traders",experts});
}catch(e){next(e)}}
export function createCopyExpertPage(req,res){res.render("admin/copy/create",{title:"Add New Expert Trader"});}
export async function editCopyExpertPage(req,res,next){try{const [[expert]]=await getPool().query("SELECT c.*, (SELECT COUNT(*) FROM user_copytradings u WHERE u.cptrading=c.id AND u.active='yes') active_copiers_count, (SELECT COUNT(*) FROM user_copytradings u WHERE u.cptrading=c.id) total_copiers, (SELECT COALESCE(SUM(u.amount),0) FROM user_copytradings u WHERE u.cptrading=c.id) copy_volume FROM copytradings c WHERE c.id=?",[req.params.id]);if(!expert)return res.status(404).send("Expert trader not found.");res.render("admin/copy/edit",{title:"Edit Expert Trader",expert});}catch(e){next(e)}}
export async function createCopyExpert(req,res,next){try{
 const {name,rating,followers,equity,total_profit,win_rate,total_trades,price,tag,description,status}=req.body;
 if(!name||!Number.isInteger(Number(rating))||Number(rating)<1||Number(rating)>5||!Number.isFinite(Number(price))||Number(price)<1||!Number.isFinite(Number(followers))||Number(followers)<0||!Number.isFinite(Number(equity))||Number(equity)<0||!Number.isFinite(Number(total_profit))||Number(total_profit)<0||!Number.isInteger(Number(win_rate))||Number(win_rate)<0||Number(win_rate)>100||!Number.isInteger(Number(total_trades))||Number(total_trades)<0||!["active","inactive"].includes(status)){req.session.flash={message:"Enter valid expert trader details."};if(req.file)removeCopyExpertPhoto("uploads/copy-experts/"+req.file.filename);return res.redirect("back")}
 await getPool().query("INSERT INTO copytradings (name,rating,followers,equity,total_profit,win_rate,total_trades,price,tag,description,status,photo,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,NOW(),NOW())",[name,Number(rating),Number(followers),Number(equity),Number(total_profit),Number(win_rate),Number(total_trades),Number(price),tag||null,description||null,status,req.file ? "uploads/copy-experts/"+req.file.filename : null]);
 req.session.flash={success:"Expert trader added."};res.redirect("/admin/copy");
}catch(e){next(e)}}
export async function updateCopyExpert(req,res,next){try{
 const {id,name,rating,followers,equity,total_profit,win_rate,total_trades,price,tag,description,status}=req.body;
 const v=[Number(rating),Number(followers),Number(equity),Number(total_profit),Number(win_rate),Number(total_trades),Number(price)];
 if(!id||!name||!Number.isInteger(v[0])||v[0]<1||v[0]>5||!Number.isFinite(v[1])||v[1]<0||!Number.isFinite(v[2])||v[2]<0||!Number.isFinite(v[3])||v[3]<0||!Number.isInteger(v[4])||v[4]<0||v[4]>100||!Number.isInteger(v[5])||v[5]<0||!Number.isFinite(v[6])||v[6]<1||!["active","inactive"].includes(status))return res.status(400).send("Enter valid expert trader details.");
 const [[old]]=await getPool().query("SELECT * FROM copytradings WHERE id=?",[id]);
 if(!old)return res.status(404).send("Expert trader not found.");
 const photo=req.file ? "uploads/copy-experts/"+req.file.filename : old.photo;
 await getPool().query("UPDATE copytradings SET name=?,rating=?,followers=?,equity=?,total_profit=?,win_rate=?,total_trades=?,price=?,tag=?,description=?,status=?,photo=?,updated_at=NOW() WHERE id=?",[name,v[0],v[1],v[2],v[3],v[4],v[5],v[6],tag||null,description||null,status,photo,id]);
 if(req.file)removeCopyExpertPhoto(old.photo);
 req.session.flash={success:"Expert trader updated."};res.redirect("/admin/copy");
}catch(e){if(req.file)removeCopyExpertPhoto("uploads/copy-experts/"+req.file.filename);next(e)}}
export async function deleteCopyExpert(req,res,next){try{
 const connection=await getPool().getConnection();
 try{await connection.beginTransaction();const [[expert]]=await connection.query("SELECT photo FROM copytradings WHERE id=? FOR UPDATE",[req.params.id]);if(!expert){await connection.rollback();req.session.flash={message:"Expert trader not found."};return res.redirect("back")}const [[count]]=await connection.query("SELECT COUNT(*) total FROM user_copytradings WHERE cptrading=? AND active='yes'",[req.params.id]);if(Number(count.total)>0){await connection.rollback();req.session.flash={message:"Cannot delete an expert with active copiers."};return res.redirect("back")}await connection.query("DELETE FROM user_copytradings WHERE cptrading=?",[req.params.id]);await connection.query("DELETE FROM copytradings WHERE id=?",[req.params.id]);await connection.commit();removeCopyExpertPhoto(expert.photo);req.session.flash={success:"Expert trader deleted."};res.redirect("/admin/copy");}
 catch(e){await connection.rollback();throw e}finally{connection.release()}
}catch(e){next(e)}}
export async function activeCopyTrades(req,res,next){
  try{
    const [copyTrades]=await getPool().query(
      "SELECT u.*,c.name AS expert_name,usr.name AS user_name,usr.email AS user_email FROM user_copytradings u LEFT JOIN copytradings c ON c.id=u.cptrading LEFT JOIN users usr ON usr.id=u.user WHERE u.active='yes' ORDER BY u.created_at DESC"
    );
    const totalVolume=copyTrades.reduce(function(sum,trade){return sum+Number(trade.amount||0)},0);
    const totalProfit=copyTrades.reduce(function(sum,trade){return sum+Number(trade.profit||0)},0);
    res.render("admin/copy/active-trades",{title:"Active Copy Trades",copyTrades,stats:{total_positions:copyTrades.length,total_volume:totalVolume,total_profit:totalProfit,average_roi:totalVolume?totalProfit/totalVolume*100:0}});
  }catch(error){next(error)}
}
export async function copyTradingStats(req,res,next){try{const [[stats]]=await getPool().query("SELECT (SELECT COUNT(*) FROM copytradings) total_experts,(SELECT COUNT(*) FROM copytradings WHERE status='active') active_experts,(SELECT COUNT(*) FROM user_copytradings) total_copy_trades,(SELECT COUNT(*) FROM user_copytradings WHERE active='yes') active_copy_trades,(SELECT COALESCE(SUM(price),0) FROM user_copytradings WHERE active='yes') total_invested,(SELECT COALESCE(SUM(total_profit),0) FROM user_copytradings WHERE active='yes') total_profit,(SELECT COUNT(DISTINCT user) FROM user_copytradings WHERE active='yes') total_users_copying");res.render("admin/copy/statistics",{title:"Copy Trading Statistics",stats})}catch(e){next(e)}}
