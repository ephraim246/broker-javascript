import { getPool } from "../database/pool.js";
function flashBack(req, res, type, message) { req.session.flash = { [type]: message }; return res.redirect("back"); }
function readLegacyPlan(body) {
  const numeric = ["price", "min_price", "max_price", "minr", "maxr", "gift", "t_amount"];
  const values = {};
  for (const field of numeric) {
    values[field] = Number(body[field] ?? (field === "gift" ? 0 : NaN));
    if (!Number.isFinite(values[field]) || values[field] < 0) return null;
  }
  const name = String(body.name || "").trim(), expiration = String(body.expiration || "").trim();
  const tag = String(body.tag || "").trim(), interval = String(body.t_interval || ""), incrementType = String(body.t_type || "");
  if (!name || name.length > 255 || !expiration || expiration.length > 100 || tag.length > 100 ||
      values.min_price > values.max_price || values.minr > values.maxr ||
      !["Monthly","Weekly","Daily","Hourly","Every 30 Minutes","Every 10 Minutes"].includes(interval) ||
      !["Percentage","Fixed"].includes(incrementType)) return null;
  return { ...values, name, expiration, tag: tag || null, interval, incrementType };
}
export function newLegacyPlanPage(req,res){return res.render("admin/Plans/newplan",{title:"Add Investment Plan",plan:{}})}
export async function editLegacyPlanPage(req,res,next){try{const [[plan]]=await getPool().query("SELECT * FROM plans WHERE id=? AND type='Main' LIMIT 1",[req.params.id]);if(!plan)return res.status(404).render("errors/404",{title:"Plan not found"});return res.render("admin/Plans/editplan",{title:"Update Investment Plan",plan})}catch(e){next(e)}}
export async function createLegacyPlan(req,res,next){const p=readLegacyPlan(req.body);if(!p)return flashBack(req,res,"error","Enter valid plan details, prices, returns, interval and duration.");try{await getPool().query("INSERT INTO plans (name,price,min_price,max_price,minr,maxr,gift,increment_type,increment_interval,increment_amount,expiration,tag,type,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'Main',NOW(),NOW())",[p.name,p.price,p.min_price,p.max_price,p.minr,p.maxr,p.gift,p.incrementType,p.interval,p.t_amount,p.expiration,p.tag]);return flashBack(req,res,"success","Investment plan created successfully.")}catch(e){next(e)}}
export async function updateLegacyPlan(req,res,next){const id=Number(req.body.id),p=readLegacyPlan(req.body);if(!Number.isSafeInteger(id)||id<=0||!p)return flashBack(req,res,"error","Enter valid plan details.");try{const [r]=await getPool().query("UPDATE plans SET name=?,price=?,min_price=?,max_price=?,minr=?,maxr=?,gift=?,increment_type=?,increment_interval=?,increment_amount=?,expiration=?,tag=?,type='Main',updated_at=NOW() WHERE id=? AND type='Main'",[p.name,p.price,p.min_price,p.max_price,p.minr,p.maxr,p.gift,p.incrementType,p.interval,p.t_amount,p.expiration,p.tag,id]);if(!r.affectedRows)return res.status(404).send("Plan not found.");return flashBack(req,res,"success","Investment plan updated successfully.")}catch(e){next(e)}}
export async function deleteLegacyPlan(req,res,next){const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<=0)return res.status(400).send("Invalid plan.");const c=await getPool().getConnection();try{await c.beginTransaction();const [[p]]=await c.query("SELECT id FROM plans WHERE id=? AND type='Main' FOR UPDATE",[id]);if(!p){await c.rollback();return res.status(404).send("Plan not found.")}await c.query("DELETE FROM user_plans WHERE plan=?",[id]);await c.query("UPDATE users SET plan=0,updated_at=NOW() WHERE plan=?",[id]);await c.query("DELETE FROM plans WHERE id=?",[id]);await c.commit();req.session.flash={success:"Investment plan and its legacy user subscriptions were deleted."};return res.redirect("back")}catch(e){await c.rollback().catch(()=>{});next(e)}finally{c.release()}}
export function newLegacySignalPage(req,res){return res.render("admin/Signals/newsignal",{title:"Add Trading Signal"})}
export async function editLegacySignalPage(req,res,next){try{const [[signal]]=await getPool().query("SELECT * FROM signals WHERE id=? AND type='Main' LIMIT 1",[req.params.id]);if(!signal)return res.status(404).render("errors/404",{title:"Signal not found"});return res.render("admin/Signals/editsignal",{title:"Update Trading Signal",signal})}catch(e){next(e)}}
