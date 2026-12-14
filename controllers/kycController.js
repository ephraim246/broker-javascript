import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import { getPool } from "../database/pool.js";

const uploadDir = path.resolve("public/uploads");
fs.mkdirSync(uploadDir, { recursive: true });
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => cb(null, randomBytes(18).toString("hex") + path.extname(file.originalname).toLowerCase())
});
export const uploadKycDocuments = multer({
  storage,
  limits: { fileSize: 5_000_000 },
  fileFilter: (_req, file, cb) => {
    const allowed = ["image/jpeg", "image/png"];
    cb(allowed.includes(file.mimetype) ? null : new Error("Only JPEG, JPG, and PNG documents are accepted."), allowed.includes(file.mimetype));
  }
}).fields([{ name: "frontimg", maxCount: 1 }, { name: "backimg", maxCount: 1 }]);

export async function submitKyc(req, res, next) {
  const front = req.files?.frontimg?.[0];
  const back = req.files?.backimg?.[0];
  const cleanup = () => [front, back].filter(Boolean).forEach(file => fs.unlink(path.join(uploadDir, file.filename), () => {}));
  let connection;
  let transactionStarted = false;
  try {
    const fields = ["first_name", "last_name", "email", "phone_number", "dob", "address", "city", "state", "country", "document_type"];
    for (const field of fields) {
      if (!String(req.body[field] || "").trim()) {
        cleanup();
        req.session.flash = { message: "Please complete all required identity-verification fields." };
        return res.redirect("/dashboard/verify-account");
      }
    }
    if (!front || !back) {
      cleanup();
      req.session.flash = { message: "Upload both the front and back of your identity document." };
      return res.redirect("/dashboard/verify-account");
    }
    connection = await getPool().getConnection();
    try {
      await connection.beginTransaction();
      transactionStarted = true;
      const [[existing]] = await connection.query("SELECT id FROM kycs WHERE email = ? LIMIT 1 FOR UPDATE", [req.body.email.trim()]);
      if (existing) throw new Error("This email address has already been used for a KYC application.");
      const [created] = await connection.query(
        "INSERT INTO kycs (user_id, first_name, last_name, email, phone_number, dob, social_media, address, city, state, country, document_type, frontimg, backimg, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Under review', NOW(), NOW())",
        [req.user.id, req.body.first_name.trim(), req.body.last_name.trim(), req.body.email.trim(), req.body.phone_number.trim(), req.body.dob.trim(), req.body.social_media?.trim() || "Not provided", req.body.address.trim(), req.body.city.trim(), req.body.state.trim(), req.body.country.trim(), req.body.document_type.trim(), "uploads/" + front.filename, "uploads/" + back.filename]
      );
      await connection.query("UPDATE users SET kyc_id = ?, account_verify = 'Under review', updated_at = NOW() WHERE id = ?", [created.insertId, req.user.id]);
      await connection.commit();
      transactionStarted = false;
    } catch (error) {
      if (transactionStarted) {
        await connection.rollback();
        transactionStarted = false;
      }
      cleanup();
      if (error.code === "ER_DUP_ENTRY") {
        req.session.flash = { message: "This email address has already been used for a KYC application." };
        return res.redirect("/dashboard/verify-account");
      }
      throw error;
    }
    try {
      const [[settings]] = await getPool().query("SELECT site_name, contact_email, site_address FROM settings WHERE id = 1 LIMIT 1");
      if (settings?.contact_email && process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
        const nodemailer = (await import("nodemailer")).default;
        const transporter = nodemailer.createTransport({
          host: process.env.SMTP_HOST,
          port: Number(process.env.SMTP_PORT || 587),
          secure: String(process.env.SMTP_SECURE || "false") === "true",
          auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
        });
        await transporter.sendMail({
          from: process.env.SMTP_FROM || process.env.SMTP_USER,
          to: settings.contact_email,
          subject: "Identity Verification Request from " + req.user.name,
          text: req.user.name + " (" + req.user.email + ") submitted a KYC application. Review it in the admin dashboard: " + String(settings.site_address || "").replace(/\\/$/, "") + "/admin/dashboard/kyc-applications"
        });
      }
    } catch (mailError) {
      console.error("KYC admin notification email failed:", mailError.message);
    }
    req.session.flash = { success: "Your identity-verification application was submitted and is under review." };
    return res.redirect("/dashboard/verify-account");
  } catch (error) {
    if (connection && transactionStarted) {
      try { await connection.rollback(); } catch (rollbackError) { error.rollbackError = rollbackError; }
    }
    next(error);
  } finally {
    if (connection) connection.release();
  }
}
