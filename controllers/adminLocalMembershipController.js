import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import { getPool } from "../database/pool.js";
import { findMembershipPlan, listMembershipPlans } from "../models/membershipPlan.js";

const uploadDir = path.resolve("public/uploads");
fs.mkdirSync(uploadDir, { recursive: true });
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => cb(null, randomBytes(16).toString("hex") + path.extname(file.originalname).toLowerCase())
});
export const uploadMembershipCard = multer({
  storage,
  limits: { fileSize: 4 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ["image/jpeg", "image/png"];
    cb(allowed.includes(file.mimetype) ? null : new Error("Membership card images must be JPG, JPEG, or PNG."), allowed.includes(file.mimetype));
  }
}).single("card_image");

function flash(req, type, message) {
  req.session.flash = { [type]: message };
}

function validPlanInput(body) {
  const name = String(body.name || "").trim();
  const price = Number(body.price);
  const duration = String(body.duration || "").trim();
  if (!name || name.length > 255 || !duration || duration.length > 255 || !Number.isFinite(price) || price < 0) {
    return { error: "Enter a plan name, a valid non-negative price, and a duration." };
  }
  return { name, price, duration, description: String(body.description || "").trim(), status: ["enabled", "disabled"].includes(body.status) ? body.status : "enabled" };
}

function normalizeBenefits(value) {
  if (Array.isArray(value)) return JSON.stringify(value.flatMap(item => String(item).split(/\\r?\\n/)).map(item => item.trim()).filter(Boolean));
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return JSON.stringify(parsed.map(item => String(item).trim()).filter(Boolean));
    } catch {}
    return value.trim();
  }
  return null;
}

function removeUploaded(file) {
  if (file?.filename) fs.unlink(path.join(uploadDir, file.filename), () => {});
}

function removeStoredImage(image) {
  if (!image || !String(image).startsWith("uploads/")) return;
  const target = path.resolve("public", image);
  if (target.startsWith(uploadDir + path.sep)) fs.unlink(target, () => {});
}

export async function membershipSettings(req, res, next) {
  try {
    const plans = await listMembershipPlans();
    res.render("admin/membership/settings", { title: "Membership Settings", plans });
  } catch (error) { next(error); }
}

export async function membershipPlanIndex(req, res, next) {
  try {
    const plans = await listMembershipPlans();
    res.render("admin/membership/index", { title: "Membership Plans", plans });
  } catch (error) { next(error); }
}

export function membershipPlanCreatePage(req, res) {
  res.render("admin/membership/create", { title: "Create Membership Plan" });
}

export async function membershipPlanStore(req, res, next) {
  const values = validPlanInput(req.body);
  if (values.error) {
    removeUploaded(req.file);
    flash(req, "message", values.error);
    return res.redirect("/admin/memberships/create");
  }
  try {
    await getPool().query(
      "INSERT INTO mem_plans (name, price, duration, description, status, benefits, card_image, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, NOW(), NOW())",
      [values.name, values.price, values.duration, values.description || null, values.status, normalizeBenefits(req.body.benefits), req.file ? "uploads/" + req.file.filename : null]
    );
    flash(req, "success", "Membership created.");
    return res.redirect("/admin/memberships");
  } catch (error) {
    removeUploaded(req.file);
    next(error);
  }
}

export async function membershipPlanEditPage(req, res, next) {
  try {
    const plan = await findMembershipPlan(req.params.id);
    if (!plan) return res.status(404).send("Membership plan not found.");
    res.render("admin/membership/edit", { title: "Edit Membership Plan", plan });
  } catch (error) { next(error); }
}

export async function membershipPlanUpdate(req, res, next) {
  const values = validPlanInput(req.body);
  if (values.error) {
    removeUploaded(req.file);
    flash(req, "message", values.error);
    return res.redirect("/admin/memberships/" + encodeURIComponent(req.params.id) + "/edit");
  }
  try {
    const plan = await findMembershipPlan(req.params.id);
    if (!plan) {
      removeUploaded(req.file);
      return res.status(404).send("Membership plan not found.");
    }
    const image = req.file ? "uploads/" + req.file.filename : plan.card_image;
    await getPool().query(
      "UPDATE mem_plans SET name = ?, price = ?, duration = ?, description = ?, status = ?, benefits = ?, card_image = ?, updated_at = NOW() WHERE id = ?",
      [values.name, values.price, values.duration, values.description || null, values.status, normalizeBenefits(req.body.benefits) ?? plan.benefits, image, req.params.id]
    );
    if (req.file) removeStoredImage(plan.card_image);
    flash(req, "success", "Membership updated successfully.");
    return res.redirect("/admin/memberships");
  } catch (error) {
    removeUploaded(req.file);
    next(error);
  }
}

export async function membershipPlanDelete(req, res, next) {
  try {
    const plan = await findMembershipPlan(req.params.id);
    if (!plan) {
      flash(req, "message", "Membership plan not found.");
      return res.redirect("/admin/memberships");
    }
    await getPool().query("DELETE FROM mem_plans WHERE id = ?", [req.params.id]);
    removeStoredImage(plan.card_image);
    flash(req, "success", "Membership plan deleted successfully.");
    return res.redirect("/admin/memberships");
  } catch (error) { next(error); }
}
