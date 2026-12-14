import { getPool } from "../database/pool.js";
function slugify(value){return String(value||"").toLowerCase().trim().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");}
function validatePlan(body){const min=Number(body.min_price),max=Number(body.max_price),minReturn=Number(body.min_return),maxReturn=Number(body.max_return),duration=Number(body.duration);return Boolean(body.name&&min>=0&&max>=min&&minReturn>=0&&maxReturn>=minReturn&&duration>=1&&["days","weeks","months","years"].includes(body.duration_type)&&["daily","weekly","monthly"].includes(body.payout_interval)&&["percentage","fixed_amount"].includes(body.return_type)&&["simple","compound"].includes(body.profit_calculation));}
export async function listPlansAdmin(req,res,next){try{const [plans]=await getPool().query("SELECT p.*,COUNT(up.id) user_plans_count FROM plans p LEFT JOIN user_plans up ON up.plan_id=p.id WHERE p.deleted_at IS NULL GROUP BY p.id ORDER BY p.sort_order");res.render("admin/Plans/index",{title:"Investment Plans",plans})}catch(e){next(e)}}
export async function createPlanAdmin(req,res,next){const connection=await getPool().getConnection();try{if(!validatePlan(req.body)){req.session.flash={message:"Please check the plan details."};return res.redirect("back")}const b=req.body;await connection.beginTransaction();const [[max]]=await connection.query("SELECT COALESCE(MAX(sort_order),0)+1 next_order FROM plans");const [result]=await connection.query("INSERT INTO plans (name,slug,description,min_price,max_price,min_return,max_return,duration,duration_type,payout_interval,return_type,profit_calculation,allow_compounding,compounding_percentage,featured,badge_text,color_scheme,active,sort_order,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NOW(),NOW())",[b.name,slugify(b.name),b.description||null,b.min_price,b.max_price,b.min_return,b.max_return,b.duration,b.duration_type,b.payout_interval,b.return_type,b.profit_calculation,b.allow_compounding?1:0,b.compounding_percentage||null,b.featured?1:0,b.badge_text||null,b.color_scheme||null,b.active?1:0,max.next_order]);const id=result.insertId;for(const [i,f] of (Array.isArray(b.features)?b.features:[]).entries()){if(f.text)await connection.query("INSERT INTO plan_features (plan_id,feature,included,icon,sort_order,created_at,updated_at) VALUES (?,?,?,?,?,NOW(),NOW())",[id,f.text,f.included?1:0,f.icon||null,i])}for(const categoryId of (Array.isArray(b.categories)?b.categories:[]))await connection.query("INSERT IGNORE INTO plan_plan_category (plan_id,plan_category_id) VALUES (?,?)",[id,categoryId]);await connection.commit();req.session.flash={success:"Investment plan created."};res.redirect("/admin/plans")}catch(e){await connection.rollback();next(e)}finally{connection.release()}}
export async function deletePlanAdmin(req,res,next){const connection=await getPool().getConnection();try{await connection.beginTransaction();const [[active]]=await connection.query("SELECT COUNT(*) total FROM user_plans WHERE plan_id=? AND status='active' AND deleted_at IS NULL",[req.params.id]);if(Number(active.total)>0){await connection.rollback();req.session.flash={message:"Cannot delete a plan with active investments."};return res.redirect("back")}await connection.query("DELETE FROM plan_plan_category WHERE plan_id=?",[req.params.id]);await connection.query("DELETE FROM plan_features WHERE plan_id=?",[req.params.id]);await connection.query("UPDATE plans SET deleted_at=NOW(),updated_at=NOW() WHERE id=?",[req.params.id]);await connection.commit();req.session.flash={success:"Investment plan deleted."};res.redirect("/admin/plans")}catch(e){await connection.rollback();next(e)}finally{connection.release()}}
export async function updateUserPlanStatusAdmin(req,res,next){try{
 const {status,notes}=req.body;
 if(!["pending","active","completed","cancelled"].includes(status)){req.session.flash={message:"Invalid plan status."};return res.redirect("back")}
 const [[plan]]=await getPool().query("SELECT up.*,p.duration,p.duration_type FROM user_plans up JOIN plans p ON p.id=up.plan_id WHERE up.id=?",[req.params.id]);
 if(!plan)return res.status(404).send("Plan not found");
 const activating=status==="active"&&plan.status!=="active";
 let expires=plan.expires_at;
 if(activating){const days={days:1,weeks:7,months:30,years:365}[plan.duration_type]||1;expires=new Date(Date.now()+Number(plan.duration)*days*86400000)}
 if(activating) await getPool().query("UPDATE user_plans SET status=?,notes=?,activated_at=NOW(),expires_at=?,updated_at=NOW() WHERE id=?",[status,notes??plan.notes,expires,req.params.id]);
 else await getPool().query("UPDATE user_plans SET status=?,notes=?,updated_at=NOW() WHERE id=?",[status,notes??plan.notes,req.params.id]);
 req.session.flash={success:"User investment plan updated."};res.redirect("back");
}catch(e){next(e)}}


export async function listPlanCategoriesAdmin(req, res, next) {
  try {
    const [categories] = await getPool().query(
      "SELECT c.*, COUNT(pc.plan_id) AS plans_count FROM plan_categories c LEFT JOIN plan_plan_category pc ON pc.plan_category_id = c.id GROUP BY c.id ORDER BY c.sort_order, c.name"
    );
    return res.render("admin/Plans/categories", { title: "Plan Categories", categories });
  } catch (error) { return next(error); }
}

export async function storePlanCategory(req, res, next) {
  try {
    const name = String(req.body.name || "").trim();
    const description = String(req.body.description || "").trim() || null;
    if (!name || name.length > 255) {
      req.session.flash = { message: "Enter a category name (maximum 255 characters)." };
      return res.redirect("/admin/plans/categories");
    }
    const [[existing]] = await getPool().query("SELECT id FROM plan_categories WHERE LOWER(name) = LOWER(?) LIMIT 1", [name]);
    if (existing) {
      req.session.flash = { message: "A category with that name already exists." };
      return res.redirect("/admin/plans/categories");
    }
    await getPool().query(
      "INSERT INTO plan_categories (name, description, active, sort_order, created_at, updated_at) SELECT ?, ?, 1, COALESCE(MAX(sort_order),0)+1, NOW(), NOW() FROM plan_categories",
      [name, description]
    );
    req.session.flash = { success: "Category created successfully." };
    return res.redirect("/admin/plans/categories");
  } catch (error) { return next(error); }
}

export async function updatePlanCategory(req, res, next) {
  try {
    const name = String(req.body.name || "").trim();
    const description = String(req.body.description || "").trim() || null;
    if (!name || name.length > 255) {
      req.session.flash = { message: "Enter a valid category name." };
      return res.redirect("/admin/plans/categories");
    }
    const [[existing]] = await getPool().query(
      "SELECT id FROM plan_categories WHERE LOWER(name) = LOWER(?) AND id <> ? LIMIT 1",
      [name, req.params.id]
    );
    if (existing) {
      req.session.flash = { message: "A category with that name already exists." };
      return res.redirect("/admin/plans/categories");
    }
    const [result] = await getPool().query(
      "UPDATE plan_categories SET name = ?, description = ?, updated_at = NOW() WHERE id = ?",
      [name, description, req.params.id]
    );
    if (!result.affectedRows) return res.status(404).send("Category not found.");
    req.session.flash = { success: "Category updated successfully." };
    return res.redirect("/admin/plans/categories");
  } catch (error) { return next(error); }
}

export async function deletePlanCategory(req, res, next) {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [[category]] = await connection.query("SELECT id FROM plan_categories WHERE id = ? FOR UPDATE", [req.params.id]);
    if (!category) {
      await connection.rollback();
      return res.status(404).send("Category not found.");
    }
    await connection.query("DELETE FROM plan_plan_category WHERE plan_category_id = ?", [req.params.id]);
    await connection.query("DELETE FROM plan_categories WHERE id = ?", [req.params.id]);
    await connection.commit();
    req.session.flash = { success: "Category deleted successfully." };
    return res.redirect("/admin/plans/categories");
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally { connection.release(); }
}


export async function togglePlanStatusAdmin(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).send("Invalid plan ID.");
    const [result] = await getPool().query(
      "UPDATE plans SET active = IF(active = 1, 0, 1), updated_at = NOW() WHERE id = ? AND deleted_at IS NULL",
      [id]
    );
    if (!result.affectedRows) return res.status(404).send("Investment plan not found.");
    req.session.flash = { success: "Investment plan status updated." };
    return res.redirect("/admin/plans");
  } catch (error) {
    return next(error);
  }
}
