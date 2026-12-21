import { getPool } from "../database/pool.js";

export async function mainPlansPage(req,res,next){
 try{const [[settingsRows],[plans]] = await Promise.all([
   getPool().query("SELECT * FROM settings WHERE id=1 LIMIT 1"),
   getPool().query("SELECT * FROM plans WHERE type='main' ORDER BY id DESC")
 ]);return res.render("user/mplans",{title:"Main Plans",settings:settingsRows[0]||{},plans})}catch(e){next(e)}
}
export async function membershipPage(req,res,next){
 try{const [[settingsRows],[plans]] = await Promise.all([
   getPool().query("SELECT * FROM settings WHERE id=1 LIMIT 1"),
   getPool().query("SELECT * FROM mem_plans ORDER BY id DESC")
 ]);return res.render("user/membership",{title:"Membership",settings:settingsRows[0]||{},mem_plans:plans,user:req.user})}catch(e){next(e)}
}
export async function myPlansPage(req,res,next){
 try{const sort=String(req.params.sort||"All");const values=[req.user.id];let sql="SELECT i.*,p.name AS plan_name FROM investments i LEFT JOIN plans p ON p.id=i.plan WHERE i.user=?";if(sort!=="All"){sql+=" AND i.active=?";values.push(sort)}sql+=" ORDER BY i.id DESC";const [[settingsRows],[plans],[countRows]] = await Promise.all([
   getPool().query("SELECT * FROM settings WHERE id=1 LIMIT 1"),
   getPool().query(sql,values),
   getPool().query("SELECT COUNT(*) AS total FROM investments WHERE user=?",[req.user.id])
 ]);return res.render("user/myplans",{title:"Your packages",settings:settingsRows[0]||{},plans,numOfPlan:countRows[0]?.total||0})}catch(e){next(e)}
}
export async function mySignalsPage(req,res,next){
 try{const sort=String(req.params.sort||"All");const values=[req.user.id];let sql="SELECT * FROM user_signals WHERE user=?";if(sort!=="All"){sql+=" AND active=?";values.push(sort)}sql+=" ORDER BY id DESC";const [[settingsRows],[signals],[countRows]] = await Promise.all([
   getPool().query("SELECT * FROM settings WHERE id=1 LIMIT 1"),
   getPool().query(sql,values),
   getPool().query("SELECT COUNT(*) AS total FROM user_signals WHERE user=?",[req.user.id])
 ]);return res.render("user/msignals",{title:"Your Signals",settings:settingsRows[0]||{},signals,numOfPlan:countRows[0]?.total||0})}catch(e){next(e)}
}
export async function planDetailsPage(req,res,next){
 try{const [[plan]] = await getPool().query("SELECT i.*,p.name AS plan_name FROM investments i LEFT JOIN plans p ON p.id=i.plan WHERE i.id=? AND i.user=? LIMIT 1",[req.params.id,req.user.id]);if(!plan)return res.status(404).send("Plan not found.");const [transactions]=await getPool().query("SELECT * FROM tp__transactions WHERE type='ROI' AND user_plan_id=? ORDER BY id DESC",[plan.id]);return res.render("user/plandetails",{title:plan.plan_name||"Plan details",plan,transactions})}catch(e){next(e)}
}
export async function signalMarketplacePage(req,res,next){
 try{const [[settings],[methods],[signals]] = await Promise.all([
   getPool().query("SELECT * FROM settings WHERE id=1 LIMIT 1"),
   getPool().query("SELECT * FROM wdmethods WHERE (type='deposit' OR type='both') AND status='enabled' ORDER BY id DESC"),
   getPool().query("SELECT * FROM signals WHERE type='main' ORDER BY id DESC")
 ]);return res.render("user/signal",{title:"Trading Signals",settings:settings[0]||{},dmethods:methods,signals})}catch(e){next(e)}
}
export async function transferPage(req,res,next){
 try{
  const [[settingsCont]] = await getPool().query("SELECT use_transfer,min_transfer,transfer_charges FROM settings_conts WHERE id=1 LIMIT 1");
  if(!settingsCont || !Number(settingsCont.use_transfer)) return res.sendStatus(404);
  return res.render("user/transfer",{
   title:"Send funds to a friend",
   settingsCont,
   user:req.user
  });
 }catch(e){next(e)}
}
