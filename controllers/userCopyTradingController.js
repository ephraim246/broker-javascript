import { getPool } from "../database/pool.js";
import { sendUserNotificationEmail } from "../services/mailer.js";

export async function copyExpertsPage(req,res,next){
 try{
  const [experts]=await getPool().query("SELECT * FROM copytradings WHERE status='active' ORDER BY rating DESC,win_rate DESC");
  const [active]=await getPool().query("SELECT cptrading FROM user_copytradings WHERE user=? AND active='yes'",[req.user.id]);
  return res.render("user/mcopytradings",{title:"Copy Trading Experts",copytradings:experts,userCopyTrades:active.map(x=>Number(x.cptrading))});
 }catch(e){next(e)}
}
export async function copyTradingDashboard(req,res,next){
 try{
  const [copyTrades]=await getPool().query("SELECT u.*,c.photo,c.rating,c.win_rate,c.status AS expert_status FROM user_copytradings u LEFT JOIN copytradings c ON c.id=u.cptrading WHERE u.user=? ORDER BY u.created_at DESC",[req.user.id]);
  const active=copyTrades.filter(x=>x.active==="yes");
  const stats={active_copies:active.length,total_invested:copyTrades.reduce((a,x)=>a+Number(x.price||0),0),current_balance:active.reduce((a,x)=>a+Number(x.current_balance||0),0),total_profit:copyTrades.reduce((a,x)=>a+Number(x.total_profit||0),0),success_rate:active.length?active.reduce((a,x)=>a+Number(x.profit_percentage||0),0)/active.length:0};
  return res.render("user/copy-trading-dashboard",{title:"My Copy Trading Dashboard",copyTrades,stats});
 }catch(e){next(e)}
}
export async function joinCopyTrade(req,res,next){
 const amount=Number(req.body.amount),expertId=Number(req.body.expert_id);
 if(!Number.isInteger(expertId)||!Number.isFinite(amount)||amount<1){req.session.flash={error:"Enter a valid expert and investment amount."};return res.redirect("/dashboard/mcopytradings")}
 const c=await getPool().getConnection();
 try{
  await c.beginTransaction();
  const [[user]]=await c.query("SELECT id,account_bal FROM users WHERE id=? FOR UPDATE",[req.user.id]);
  const [[expert]]=await c.query("SELECT * FROM copytradings WHERE id=? AND status='active' FOR UPDATE",[expertId]);
  if(!user||!expert){await c.rollback();req.session.flash={error:"Expert trader not available."};return res.redirect("/dashboard/mcopytradings")}
  if(amount<Number(expert.price)){await c.rollback();req.session.flash={error:"The minimum investment is "+Number(expert.price).toFixed(2)};return res.redirect("/dashboard/mcopytradings")}
  const [[existing]]=await c.query("SELECT id FROM user_copytradings WHERE user=? AND cptrading=? AND active='yes' LIMIT 1 FOR UPDATE",[user.id,expertId]);
  if(existing){await c.rollback();req.session.flash={error:"You are already copying this expert."};return res.redirect("/dashboard/mcopytradings")}
  if(Number(user.account_bal)<amount){await c.rollback();req.session.flash={error:"Insufficient account balance. Please fund your account first."};return res.redirect("/dashboard/deposits")}
  await c.query("UPDATE users SET account_bal=account_bal-?,updated_at=NOW() WHERE id=?",[amount,user.id]);
  await c.query("INSERT INTO user_copytradings (cptrading,user,price,active,name,tag,type,started_at,last_profit,total_profit,current_balance,total_trades,winning_trades,profit_percentage,created_at,updated_at) VALUES (?,?,?,'yes',?,?,?,?,NOW(),0,?,0,0,0,NOW(),NOW())",[expert.id,user.id,amount,expert.name,expert.tag||"",expert.type||"expert",new Date(),amount]);
  await c.query("INSERT INTO tp__transactions (user,plan,amount,type,created_at,updated_at) VALUES (?,?,?,'Copy Trading Investment',NOW(),NOW())",[user.id,"Copy Trading - "+expert.name,amount]);
  await c.query("UPDATE copytradings SET followers=COALESCE(followers,0)+1 WHERE id=?",[expert.id]);
  await c.commit();
  try {
   await sendUserNotificationEmail({
    to: req.user.email,
    name: req.user.name,
    subject: "Copy Trading Started - " + expert.name,
    message: "You have successfully started copying " + expert.name + " with an investment of " + amount + ". You will receive profits based on the expert's trading performance."
   });
  } catch (mailError) { console.error("Copy trading start email failed:", mailError.message); }
  req.session.flash={success:"Copy trading started. Your investment has been recorded."};
  return res.redirect("/dashboard/copy-trading-dashboard");
 }catch(e){await c.rollback().catch(()=>{});next(e)}finally{c.release()}
}
export async function stopCopyTrade(req,res,next){
 const c=await getPool().getConnection();
 try{
  await c.beginTransaction();
  const [[trade]]=await c.query("SELECT * FROM user_copytradings WHERE id=? AND user=? AND active='yes' FOR UPDATE",[req.params.id,req.user.id]);
  if(!trade){await c.rollback();req.session.flash={error:"Copy trade not found or already stopped."};return res.redirect("/dashboard/copy-trading-dashboard")}
  const [[user]]=await c.query("SELECT id FROM users WHERE id=? FOR UPDATE",[req.user.id]);
  const returned=Math.max(0,Number(trade.current_balance||0));
  await c.query("UPDATE user_copytradings SET active='no',updated_at=NOW() WHERE id=?",[trade.id]);
  await c.query("UPDATE users SET account_bal=account_bal+?,updated_at=NOW() WHERE id=?",[returned,user.id]);
  await c.query("INSERT INTO tp__transactions (user,plan,amount,type,created_at,updated_at) VALUES (?,?,?,'Copy Trading Return',NOW(),NOW())",[user.id,"Copy Trading Stopped - "+trade.name,returned]);
  await c.query("UPDATE copytradings SET followers=GREATEST(COALESCE(followers,0)-1,0) WHERE id=?",[trade.cptrading]);
  await c.commit();
  try {
   const profit = Number(trade.total_profit || 0);
   await sendUserNotificationEmail({
    to: req.user.email,
    name: req.user.name,
    subject: "Copy Trading Stopped - " + trade.name,
    message: "You have stopped copying " + trade.name + ". Your total return of " + returned + " (including " + profit + " profit) has been credited to your account."
   });
  } catch (mailError) { console.error("Copy trading stop email failed:", mailError.message); }
  req.session.flash={success:"Copy trading stopped. The remaining recorded balance has been returned."};
  return res.redirect("/dashboard/copy-trading-dashboard");
 }catch(e){await c.rollback().catch(()=>{});next(e)}finally{c.release()}
}

export async function copyTradeAnalytics(req, res, next) {
  try {
    const [[copyTrade]] = await getPool().query(
      "SELECT * FROM user_copytradings WHERE id = ? AND user = ? LIMIT 1",
      [req.params.id || req.params.copyTradeId, req.user.id]
    );
    if (!copyTrade) return res.status(404).json({ success: false, message: "Copy trade not found." });
    const parsedStartedAt = copyTrade.started_at ? new Date(copyTrade.started_at).getTime() : Date.now();
    const startedAt = Number.isFinite(parsedStartedAt) ? parsedStartedAt : Date.now();
    const daysActive = Math.max(0, Math.floor((Date.now() - startedAt) / 86400000));
    const roi = Number(copyTrade.profit_percentage || 0);
    return res.json({
      success: true,
      copyTrade,
      trades: [],
      daysActive,
      roi: Number.isFinite(roi) ? roi.toFixed(2) : "0.00"
    });
  } catch (error) {
    return next(error);
  }
}

export async function cancelLatestCopyTrade(req,res,next){
 try{
  const [rows]=await getPool().query("SELECT id FROM user_copytradings WHERE user=? AND active='yes' ORDER BY id DESC LIMIT 1",[req.user.id]);
  if(!rows[0]){req.session.flash={error:"No active copy trades found."};return res.redirect("/dashboard/copy-trading-dashboard")}
  req.params.id=rows[0].id;
  return stopCopyTrade(req,res,next);
 }catch(e){next(e)}
}
