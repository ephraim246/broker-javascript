import { getPool } from "../database/pool.js";
function slugify(value){return String(value||"").toLowerCase().trim().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");}
function validatePlan(body){const min=Number(body.min_price),max=Number(body.max_price),minReturn=Number(body.min_return),maxReturn=Number(body.max_return),duration=Number(body.duration);return Boolean(body.name&&min>=0&&max>=min&&minReturn>=0&&maxReturn>=minReturn&&duration>=1&&["days","weeks","months","years"].includes(body.duration_type)&&["daily","weekly","monthly"].includes(body.payout_interval)&&["percentage","fixed_amount"].includes(body.return_type)&&["simple","compound"].includes(body.profit_calculation));}
export async function listPlansAdmin(req,res,next){try{const [plans]=await getPool().query("SELECT p.*,COUNT(up.id) user_plans_count FROM plans p LEFT JOIN user_plans up ON up.plan_id=p.id WHERE p.deleted_at IS NULL GROUP BY p.id ORDER BY p.sort_order");res.render("admin/Plans/index",{title:"Investment Plans",plans})}catch(e){next(e)}}
export async function createPlanAdmin(req,res,next){const connection=await getPool().getConnection();try{if(!validatePlan(req.body)){req.session.flash={message:"Please check the plan details."};return res.redirect("back")}const b=req.body;await connection.beginTransaction();const [[max]]=await connection.query("SELECT COALESCE(MAX(sort_order),0)+1 next_order FROM plans");const [result]=await connection.query("INSERT INTO plans (name,slug,description,min_price,max_price,min_return,max_return,duration,duration_type,payout_interval,return_type,profit_calculation,allow_compounding,compounding_percentage,featured,badge_text,color_scheme,active,sort_order,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NOW(),NOW())",[b.name,slugify(b.name),b.description||null,b.min_price,b.max_price,b.min_return,b.max_return,b.duration,b.duration_type,b.payout_interval,b.return_type,b.profit_calculation,b.allow_compounding?1:0,b.compounding_percentage||null,b.featured?1:0,b.badge_text||null,b.color_scheme||null,b.active?1:0,max.next_order]);const id=result.insertId;for(const [i,f] of (Array.isArray(b.features)?b.features:[]).entries()){if(f.text)await connection.query("INSERT INTO plan_features (plan_id,feature,included,icon,sort_order,created_at,updated_at) VALUES (?,?,?,?,?,NOW(),NOW())",[id,f.text,f.included?1:0,f.icon||null,i])}const categoryIds=Array.isArray(b.categories)?b.categories:(b.categories?[b.categories]:[]);if(categoryIds.length){const [validCategories]=await connection.query("SELECT id FROM plan_categories WHERE id IN (?)",[categoryIds]);if(validCategories.length!==new Set(categoryIds.map(Number)).size)throw new Error("One or more selected plan categories are invalid.");}for(const categoryId of categoryIds)await connection.query("INSERT IGNORE INTO plan_plan_category (plan_id,plan_category_id) VALUES (?,?)",[id,Number(categoryId)]);await connection.commit();req.session.flash={success:"Investment plan created."};res.redirect("/admin/plans")}catch(e){await connection.rollback();next(e)}finally{connection.release()}}
export async function deletePlanAdmin(req,res,next){const connection=await getPool().getConnection();try{await connection.beginTransaction();const [[active]]=await connection.query("SELECT COUNT(*) total FROM user_plans WHERE plan_id=? AND status='active' AND deleted_at IS NULL",[req.params.id]);if(Number(active.total)>0){await connection.rollback();req.session.flash={message:"Cannot delete a plan with active investments."};return res.redirect("back")}await connection.query("DELETE FROM plan_plan_category WHERE plan_id=?",[req.params.id]);await connection.query("DELETE FROM plan_features WHERE plan_id=?",[req.params.id]);await connection.query("UPDATE plans SET deleted_at=NOW(),updated_at=NOW() WHERE id=?",[req.params.id]);await connection.commit();req.session.flash={success:"Investment plan deleted."};res.redirect("/admin/plans")}catch(e){await connection.rollback();next(e)}finally{connection.release()}}
export async function updateUserPlanStatusAdmin(req,res,next){try{
 const {status,notes}=req.body;
 if(!["pending","active","completed","cancelled"].includes(status)){req.session.flash={message:"Invalid plan status."};return res.redirect("back")}
 const [[plan]]=await getPool().query("SELECT up.*,p.duration,p.duration_type FROM user_plans up JOIN plans p ON p.id=up.plan_id WHERE up.id=?",[req.params.id]);
 if(!plan)return res.status(404).send("Plan not found");
 const activating=status==="active"&&plan.status!=="active";
 let expires=plan.expires_at;
 if(activating){
  const durationUnit=String(plan.duration_type||"").toLowerCase();
  const days={days:1,weeks:7,months:30,years:365}[durationUnit];
  if(!Number.isFinite(Number(plan.duration))||Number(plan.duration)<=0||!days){
   req.session.flash={message:"This plan has an invalid duration and cannot be activated."};
   return res.redirect("back");
  }
  expires=new Date(Date.now()+Number(plan.duration)*days*86400000);
 }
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
    const active = req.body.active === "1" || req.body.active === "on" || req.body.active === true ? 1 : 0;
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
      "INSERT INTO plan_categories (name, description, active, sort_order, created_at, updated_at) SELECT ?, ?, ?, COALESCE(MAX(sort_order),0)+1, NOW(), NOW() FROM plan_categories",
      [name, description, active]
    );
    req.session.flash = { success: "Category created successfully." };
    return res.redirect("/admin/plans/categories");
  } catch (error) { return next(error); }
}

export async function updatePlanCategory(req, res, next) {
  try {
    const name = String(req.body.name || "").trim();
    const description = String(req.body.description || "").trim() || null;
    const active = req.body.active === "1" || req.body.active === "on" || req.body.active === true ? 1 : 0;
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
      "UPDATE plan_categories SET name = ?, description = ?, active = ?, updated_at = NOW() WHERE id = ?",
      [name, description, active, req.params.id]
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


export async function editPlanAdmin(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).send("Invalid plan ID.");
    const [[plan]] = await getPool().query("SELECT * FROM plans WHERE id = ? AND deleted_at IS NULL LIMIT 1", [id]);
    if (!plan) return res.status(404).send("Investment plan not found.");
    const [categories] = await getPool().query("SELECT id, name FROM plan_categories ORDER BY name");
    const [features] = await getPool().query("SELECT id, plan_id, feature, included, icon, sort_order FROM plan_features WHERE plan_id = ? ORDER BY sort_order, id", [id]);
    const [selectedRows] = await getPool().query("SELECT plan_category_id FROM plan_plan_category WHERE plan_id = ?", [id]);
    return res.render("admin/Plans/edit", { title: "Edit Investment Plan", plan, categories, features, selectedCategoryIds: selectedRows.map(row => Number(row.plan_category_id)) });
  } catch (error) { return next(error); }
}

export async function updatePlanAdmin(req, res, next) {
  const connection = await getPool().getConnection();
  let transactionStarted = false;
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).send("Invalid plan ID.");
    const b = req.body;
    if (!validatePlan(b) || !b.name || String(b.name).trim().length > 255 ||
        (b.allow_compounding && !(Number(b.compounding_percentage) >= 1 && Number(b.compounding_percentage) <= 100)) ||
        (b.badge_text && String(b.badge_text).length > 50) || (b.color_scheme && String(b.color_scheme).length > 50)) {
      req.session.flash = { message: "Please check all investment plan details." };
      return res.redirect("back");
    }
    const categoryIds = Array.isArray(b.categories) ? b.categories : (b.categories ? [b.categories] : []);
    await connection.beginTransaction();
    transactionStarted = true;
    const [[existing]] = await connection.query("SELECT id FROM plans WHERE id = ? AND deleted_at IS NULL FOR UPDATE", [id]);
    if (!existing) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(404).send("Investment plan not found.");
    }
    if (categoryIds.length) {
      const [validCategories] = await connection.query("SELECT id FROM plan_categories WHERE id IN (?)", [categoryIds]);
      if (validCategories.length !== new Set(categoryIds.map(Number)).size) {
        await connection.rollback();
        transactionStarted = false;
        req.session.flash = { message: "One or more selected categories are invalid." };
        return res.redirect("back");
      }
    }
    await connection.query(
      "UPDATE plans SET name=?, slug=?, description=?, min_price=?, max_price=?, min_return=?, max_return=?, duration=?, duration_type=?, payout_interval=?, return_type=?, profit_calculation=?, allow_compounding=?, compounding_percentage=?, featured=?, badge_text=?, color_scheme=?, active=?, updated_at=NOW() WHERE id=?",
      [String(b.name).trim(), slugify(b.name), b.description || null, Number(b.min_price), Number(b.max_price), Number(b.min_return), Number(b.max_return), Number(b.duration), b.duration_type, b.payout_interval, b.return_type, b.profit_calculation, b.allow_compounding ? 1 : 0, b.allow_compounding ? Number(b.compounding_percentage) : null, b.featured ? 1 : 0, b.badge_text || null, b.color_scheme || null, b.active ? 1 : 0, id]
    );
    await connection.query("DELETE FROM plan_plan_category WHERE plan_id = ?", [id]);
    for (const categoryId of categoryIds) await connection.query("INSERT INTO plan_plan_category (plan_id, plan_category_id) VALUES (?, ?)", [id, Number(categoryId)]);
    if (Array.isArray(b.features)) {
      await connection.query("DELETE FROM plan_features WHERE plan_id = ?", [id]);
      for (const [index, feature] of b.features.entries()) {
        if (feature && String(feature.text || "").trim()) {
          await connection.query("INSERT INTO plan_features (plan_id, feature, included, icon, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NOW(), NOW())", [id, String(feature.text).trim(), feature.included ? 1 : 0, feature.icon || null, index]);
        }
      }
    }
    await connection.commit();
    transactionStarted = false;
    req.session.flash = { success: "Investment plan updated successfully." };
    return res.redirect("/admin/plans");
  } catch (error) {
    if (transactionStarted) await connection.rollback();
    return next(error);
  } finally { connection.release(); }
}


export async function createPlanPageAdmin(req, res, next) {
  try {
    const [categories] = await getPool().query("SELECT id, name FROM plan_categories ORDER BY name");
    return res.render("admin/Plans/create", { title: "Create Investment Plan", categories });
  } catch (error) { return next(error); }
}


export async function listUserPlansAdmin(req, res, next) {
  try {
    const filters = [];
    const params = [];
    const status = String(req.query.status || "all");
    const userId = String(req.query.user_id || "").trim();
    if (["pending", "active", "completed", "cancelled"].includes(status)) {
      filters.push("up.status = ?");
      params.push(status);
    }
    if (userId && /^\\d+$/.test(userId)) {
      filters.push("up.user_id = ?");
      params.push(Number(userId));
    }
    const where = filters.length ? "WHERE " + filters.join(" AND ") : "";
    const [userPlans] = await getPool().query(
      `SELECT up.*, u.name AS user_name, u.email AS user_email, p.name AS plan_name,
              p.min_return, p.max_return,
              COALESCE((SELECT SUM(pp.amount) FROM plan_payouts pp WHERE pp.user_plan_id = up.id AND pp.status = 'processed'), 0) AS total_paid_amount
       FROM user_plans up
       LEFT JOIN users u ON u.id = up.user_id
       LEFT JOIN plans p ON p.id = up.plan_id
       ${where}
       ORDER BY up.id DESC LIMIT 500`,
      params
    );
    return res.render("admin/Plans/user-plans", {
      title: "User Investment Plans", userPlans, filters: { status, user_id: userId }
    });
  } catch (error) { return next(error); }
}

export async function showUserPlanDetailsAdmin(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).send("Invalid user plan ID.");
    const [[userPlan]] = await getPool().query(
      `SELECT up.*, u.name AS user_name, u.email AS user_email, p.name AS plan_name,
              p.duration, p.duration_type, p.payout_interval, p.min_return, p.max_return
       FROM user_plans up
       LEFT JOIN users u ON u.id = up.user_id
       LEFT JOIN plans p ON p.id = up.plan_id
       WHERE up.id = ? LIMIT 1`,
      [id]
    );
    if (!userPlan) return res.status(404).send("User investment plan not found.");
    const [payouts] = await getPool().query(
      "SELECT * FROM plan_payouts WHERE user_plan_id = ? ORDER BY id DESC",
      [id]
    );
    return res.render("admin/Plans/user-plan-details", {
      title: "User Investment Details", userPlan, payouts
    });
  } catch (error) { return next(error); }
}


export async function approveUserPlanAdmin(req, res, next) {
  req.body.status = "active";
  return updateUserPlanStatusAdmin(req, res, next);
}

export async function cancelUserPlanAdmin(req, res, next) {
  req.body.status = "cancelled";
  return updateUserPlanStatusAdmin(req, res, next);
}

export async function addUserPlanPayoutAdmin(req, res, next) {
  const connection = await getPool().getConnection();
  try {
    const id = Number(req.params.id);
    const amount = Number(req.body.amount);
    const remarks = String(req.body.remarks || "").trim();
    if (!Number.isSafeInteger(id) || id < 1 || !Number.isFinite(amount) || amount <= 0 || amount > 1e12 || remarks.length > 1000) {
      req.session.flash = { message: "Enter a valid payout amount and remarks." };
      return res.redirect("back");
    }
    await connection.beginTransaction();
    const [[investment]] = await connection.query(
      "SELECT up.*, p.name AS plan_name FROM user_plans up JOIN plans p ON p.id = up.plan_id WHERE up.id = ? FOR UPDATE",
      [id]
    );
    if (!investment) {
      await connection.rollback();
      return res.status(404).send("User investment plan not found.");
    }
    const [[user]] = await connection.query("SELECT id FROM users WHERE id = ? FOR UPDATE", [investment.user_id]);
    if (!user) {
      await connection.rollback();
      return res.status(404).send("Investment owner not found.");
    }
    await connection.query(
      "INSERT INTO plan_payouts (user_plan_id, user_id, amount, type, status, processed_at, remarks, created_at, updated_at) VALUES (?, ?, ?, 'manual', 'processed', NOW(), ?, NOW(), NOW())",
      [id, investment.user_id, amount, remarks || "Manual investment payout"]
    );
    await connection.query(
      "UPDATE users SET account_bal = COALESCE(account_bal, 0) + ?, updated_at = NOW() WHERE id = ?",
      [amount, investment.user_id]
    );
    await connection.query(
      "UPDATE user_plans SET total_profit = COALESCE(total_profit, 0) + ?, last_payout_at = NOW(), updated_at = NOW() WHERE id = ?",
      [amount, id]
    );
    await connection.query(
      "INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, ?, ?, 'ROI', NOW(), NOW())",
      [investment.user_id, investment.plan_name, amount]
    );
    await connection.commit();
    req.session.flash = { success: "Manual payout recorded and credited to the user's balance." };
    return res.redirect("/admin/user-plans/" + id);
  } catch (error) {
    await connection.rollback();
    return next(error);
  } finally { connection.release(); }
}

export async function storePlanFeatureAdmin(req, res, next) {
  try {
    const feature = String(req.body.feature || req.body.text || "").trim();
    const included = req.body.included === "1" || req.body.included === "on" || req.body.included === true ? 1 : 0;
    const icon = String(req.body.icon || "").trim().slice(0, 100) || null;
    if (!feature || feature.length > 255) {
      req.session.flash = { message: "Enter a feature description (maximum 255 characters)." };
      return res.redirect("back");
    }
    const [[plan]] = await getPool().query("SELECT id FROM plans WHERE id=? AND deleted_at IS NULL", [req.params.id]);
    if (!plan) return res.status(404).send("Investment plan not found.");
    await getPool().query(
      "INSERT INTO plan_features (plan_id, feature, included, icon, sort_order, created_at, updated_at) SELECT ?, ?, ?, ?, COALESCE(MAX(sort_order),0)+1, NOW(), NOW() FROM plan_features WHERE plan_id=?",
      [plan.id, feature, included, icon, plan.id]
    );
    req.session.flash = { success: "Plan feature added." };
    return res.redirect("/admin/plans/" + plan.id + "/edit");
  } catch (error) { return next(error); }
}

export async function updatePlanFeatureAdmin(req, res, next) {
  try {
    const feature = String(req.body.feature || req.body.text || "").trim();
    const included = req.body.included === "1" || req.body.included === "on" || req.body.included === true ? 1 : 0;
    const icon = String(req.body.icon || "").trim().slice(0, 100) || null;
    if (!feature || feature.length > 255) {
      req.session.flash = { message: "Enter a valid feature description." };
      return res.redirect("back");
    }
    const [result] = await getPool().query(
      "UPDATE plan_features SET feature=?, included=?, icon=?, updated_at=NOW() WHERE id=? AND plan_id=?",
      [feature, included, icon, req.params.feature, req.params.id]
    );
    if (!result.affectedRows) return res.status(404).send("Plan feature not found.");
    req.session.flash = { success: "Plan feature updated." };
    return res.redirect("/admin/plans/" + req.params.id + "/edit");
  } catch (error) { return next(error); }
}

export async function deletePlanFeatureAdmin(req, res, next) {
  try {
    const [result] = await getPool().query(
      "DELETE FROM plan_features WHERE id=? AND plan_id=?",
      [req.params.feature, req.params.id]
    );
    if (!result.affectedRows) return res.status(404).send("Plan feature not found.");
    req.session.flash = { success: "Plan feature deleted." };
    return res.redirect("/admin/plans/" + req.params.id + "/edit");
  } catch (error) { return next(error); }
}
