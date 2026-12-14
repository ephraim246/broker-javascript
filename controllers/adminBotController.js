import { getPool } from "../database/pool.js";
const types = ["forex", "crypto", "stocks", "commodities", "indices"];
function parseJson(value) { if (typeof value !== "string") return value; try { return JSON.parse(value); } catch { return value; } }
export async function listBots(req,res,next){try{
 const [bots]=await getPool().query("SELECT * FROM trading_bots ORDER BY created_at DESC");
 const [[stats]]=await getPool().query("SELECT COUNT(*) total_bots, SUM(status='active') active_bots FROM trading_bots");
 const [[totals]]=await getPool().query("SELECT COALESCE(SUM(investment_amount),0) total_investments, COALESCE(SUM(total_profit),0) total_profits FROM user_bot_investments");
 res.render("admin/bots/index",{title:"Trading Bots Management",bots:bots.map(b=>({...b,trading_pairs:parseJson(b.trading_pairs)})),stats:{...stats,...totals}});
}catch(e){next(e)}}
export function createBotPage(req,res){res.render("admin/bots/create",{title:"Create New Trading Bot",botTypes:types});}
export async function createBot(req,res,next){try{
 const {name,bot_type,description,min_investment,max_investment,daily_profit_min,daily_profit_max,success_rate,duration_days,status}=req.body;
 const min=Number(min_investment),max=Number(max_investment),pmin=Number(daily_profit_min),pmax=Number(daily_profit_max);
 const rawPairs=req.body.trading_pairs;const pairs=(Array.isArray(rawPairs)?rawPairs:String(rawPairs||"").split(",")).map(function(pair){return String(pair||"").trim()}).filter(Boolean);
 if(!name||!types.includes(bot_type)||!description||description.length<50||!(min>0&&max>min)||!(pmin>0&&pmax>pmin)||!Number.isInteger(Number(success_rate))||Number(success_rate)<50||Number(success_rate)>99||!Number.isInteger(Number(duration_days))||Number(duration_days)<1||!pairs.length||!["active","inactive","maintenance"].includes(status)){
 req.session.flash={message:"Check the bot details and enter valid values."};return res.redirect("back");}
 await getPool().query("INSERT INTO trading_bots (name,bot_type,description,min_investment,max_investment,daily_profit_min,daily_profit_max,success_rate,duration_days,status,trading_pairs,risk_settings,strategy_details,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,NOW(),NOW())",
 [name,bot_type,description,min,max,pmin,pmax,Number(success_rate),Number(duration_days),status,JSON.stringify(pairs),JSON.stringify({stop_loss:req.body.stop_loss||5,take_profit:req.body.take_profit||10,max_trades_per_day:req.body.max_trades_per_day||5,risk_per_trade:req.body.risk_per_trade||2}),JSON.stringify({algorithm:req.body.algorithm||"Advanced AI Algorithm",indicators:req.body.indicators||["RSI","MACD","Moving Averages"],timeframe:req.body.timeframe||"1H",market_analysis:req.body.market_analysis||"Technical & Fundamental"})]);
 req.session.flash={success:"Trading bot created."};res.redirect("/admin/bots");
}catch(e){if(e.code==="ER_DUP_ENTRY"){req.session.flash={message:"A bot with that name already exists."};return res.redirect("back")}next(e)}}
export async function toggleBot(req,res,next){try{await getPool().query("UPDATE trading_bots SET status=IF(status='active','inactive','active'),updated_at=NOW() WHERE id=?",[req.params.id]);req.session.flash={success:"Bot status updated."};res.redirect("back")}catch(e){next(e)}}
export async function deleteBot(req,res,next){try{const [[active]]=await getPool().query("SELECT COUNT(*) total FROM user_bot_investments WHERE bot_id=? AND status='active'",[req.params.id]);if(Number(active.total)>0){req.session.flash={message:"Cannot delete a bot with active investments."};return res.redirect("back")}await getPool().query("DELETE FROM trading_bots WHERE id=?",[req.params.id]);req.session.flash={success:"Bot deleted."};res.redirect("/admin/bots")}catch(e){next(e)}}

export async function editBotPage(req,res,next){
  try{
    const [[bot]]=await getPool().query("SELECT * FROM trading_bots WHERE id=? LIMIT 1",[req.params.id]);
    if(!bot)return res.status(404).render("errors/404",{title:"Bot not found"});
    bot.trading_pairs=parseJson(bot.trading_pairs)||[];
    if(!Array.isArray(bot.trading_pairs))bot.trading_pairs=[bot.trading_pairs];
    return res.render("admin/bots/edit",{title:"Edit Trading Bot",bot,botTypes:types});
  }catch(error){next(error)}
}
export async function updateBot(req,res,next){
  const {name,bot_type,description,min_investment,max_investment,daily_profit_min,daily_profit_max,success_rate,duration_days,status}=req.body;
  const min=Number(min_investment),max=Number(max_investment),pmin=Number(daily_profit_min),pmax=Number(daily_profit_max);
  const rawPairs=req.body.trading_pairs;const pairs=(Array.isArray(rawPairs)?rawPairs:String(rawPairs||"").split(",")).map(function(pair){return String(pair||"").trim()}).filter(Boolean);
  if(!name||!types.includes(bot_type)||!description||description.length<50||!(min>0&&max>min)||!(pmin>0&&pmax>pmin)||!Number.isInteger(Number(success_rate))||Number(success_rate)<50||Number(success_rate)>99||!Number.isInteger(Number(duration_days))||Number(duration_days)<1||!pairs.length||!["active","inactive","maintenance"].includes(status)){
    req.session.flash={message:"Check the bot details and enter valid values."};return res.redirect("back");
  }
  try{
    const [result]=await getPool().query("UPDATE trading_bots SET name=?,bot_type=?,description=?,min_investment=?,max_investment=?,daily_profit_min=?,daily_profit_max=?,success_rate=?,duration_days=?,status=?,trading_pairs=?,updated_at=NOW() WHERE id=?",
    [name,bot_type,description,min,max,pmin,pmax,Number(success_rate),Number(duration_days),status,JSON.stringify(pairs),req.params.id]);
    if(!result.affectedRows){req.session.flash={message:"Bot not found."};return res.redirect("/admin/bots")}
    req.session.flash={success:"Trading bot updated."};return res.redirect("/admin/bots");
  }catch(error){if(error.code==="ER_DUP_ENTRY"){req.session.flash={message:"A bot with that name already exists."};return res.redirect("back")}next(error)}
}

export async function showBotPage(req,res,next){
  try{
    const [[bot]]=await getPool().query("SELECT * FROM trading_bots WHERE id=? LIMIT 1",[req.params.id]);
    if(!bot)return res.status(404).render("errors/404",{title:"Bot not found"});
    const [investments]=await getPool().query(
      "SELECT i.*,u.name AS user_name,u.email AS user_email FROM user_bot_investments i LEFT JOIN users u ON u.id=i.user_id WHERE i.bot_id=? ORDER BY i.created_at DESC LIMIT 100",
      [bot.id]
    );
    const [[stats]]=await getPool().query(
      "SELECT COUNT(*) AS investor_count,COALESCE(SUM(investment_amount),0) AS total_investments,COALESCE(SUM(total_profit),0) AS total_profit,COALESCE(SUM(total_loss),0) AS total_loss,SUM(status='active') AS active_investments FROM user_bot_investments WHERE bot_id=?",
      [bot.id]
    );
    return res.render("admin/bots/show",{title:bot.name+" details",bot:{...bot,trading_pairs:parseJson(bot.trading_pairs)},investments,stats:stats||{}});
  }catch(error){next(error)}
}
