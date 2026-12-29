import fs from "node:fs";
import path from "node:path";
import { getPool } from "../database/pool.js";
import { sendUserNotificationEmail } from "../services/mailer.js";

export async function listKycApplications(req, res, next) {
  try {
    const [applications] = await getPool().query("SELECT k.*, u.name AS user_name, u.email AS user_email FROM kycs k LEFT JOIN users u ON u.id = k.user_id ORDER BY k.id DESC");
    return res.render("admin/kyc", { title: "KYC Applications", kycs: applications });
  } catch (error) { next(error); }
}

export async function showKycApplication(req, res, next) {
  try {
    const [[application]] = await getPool().query("SELECT k.*, u.name AS user_name, u.email AS user_email FROM kycs k LEFT JOIN users u ON u.id = k.user_id WHERE k.id = ? LIMIT 1", [req.params.id]);
    if (!application) return res.status(404).render("errors/404", { title: "KYC application not found" });
    return res.render("admin/kyc-applications", { title: "Review KYC Application", kyc: application });
  } catch (error) { next(error); }
}

export async function viewKycDocument(req, res, next) {
  try {
    const side = String(req.params.side || "");
    if (!["front", "back"].includes(side)) return res.status(404).send("KYC document not found.");
    const [[application]] = await getPool().query(
      "SELECT frontimg, backimg FROM kycs WHERE id = ? LIMIT 1",
      [req.params.id]
    );
    if (!application) return res.status(404).send("KYC application not found.");
    const stored = String(application[side === "front" ? "frontimg" : "backimg"] || "");
    if (!stored) return res.status(404).send("KYC document not found.");

    let filePath;
    let allowedRoot;
    if (stored.startsWith("kyc/")) {
      allowedRoot = path.resolve("storage/private/kyc");
      filePath = path.resolve(allowedRoot, path.basename(stored));
    } else if (stored.startsWith("uploads/")) {
      allowedRoot = path.resolve("public/uploads");
      filePath = path.resolve("public", stored);
    } else {
      return res.status(404).send("KYC document not found.");
    }
    if (!filePath.startsWith(allowedRoot + path.sep) || !fs.existsSync(filePath)) {
      return res.status(404).send("KYC document not found.");
    }
    return res.sendFile(filePath, function (error) {
      if (error) next(error);
    });
  } catch (error) {
    return next(error);
  }
}

export async function processKyc(req, res, next) {
  const id = Number(req.body.kyc_id);
  const action = String(req.body.action || "");
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [[application]] = await connection.query("SELECT * FROM kycs WHERE id = ? FOR UPDATE", [id]);
    if (!application) {
      await connection.rollback();
      req.session.flash = { error: "KYC application not found." };
      return res.redirect("/admin/dashboard/kyc-applications");
    }
    const [[user]] = await connection.query("SELECT id, name, email FROM users WHERE id = ? FOR UPDATE", [application.user_id]);
    if (!user) throw new Error("The applicant account could not be found.");
    const subject = String(req.body.subject || "").trim();
    const message = String(req.body.message || "").trim();
    if (!subject || !message) {
      await connection.rollback();
      req.session.flash = { error: "Enter an email subject and message before processing this application." };
      return res.redirect("/admin/dashboard/kyc-application/" + id);
    }
    if (subject.length > 200 || message.length > 10000) {
      await connection.rollback();
      req.session.flash = { error: "The email subject or message is too long." };
      return res.redirect("/admin/dashboard/kyc-application/" + id);
    }
    if (action === "Accept") {
      await connection.query("UPDATE users SET account_verify = 'Verified', updated_at = NOW() WHERE id = ?", [user.id]);
      await connection.query("UPDATE kycs SET status = 'Verified', updated_at = NOW() WHERE id = ?", [id]);
    } else if (action === "Reject") {
      await connection.query("UPDATE users SET account_verify = 'Rejected', updated_at = NOW() WHERE id = ?", [user.id]);
      await connection.query("DELETE FROM kycs WHERE id = ?", [id]);
    } else {
      await connection.rollback();
      req.session.flash = { error: "Choose Accept or Reject." };
      return res.redirect("/admin/dashboard/kyc-applications");
    }
    await connection.commit();
    if (action === "Reject") {
      for (const storedValue of [application.frontimg, application.backimg]) {
        const stored = String(storedValue || "");
        let filePath;
        let allowedRoot;
        if (stored.startsWith("kyc/")) {
          allowedRoot = path.resolve("storage/private/kyc");
          filePath = path.resolve(allowedRoot, path.basename(stored));
        } else if (stored.startsWith("uploads/")) {
          allowedRoot = path.resolve("public/uploads");
          filePath = path.resolve("public", stored);
        }
        if (filePath && filePath.startsWith(allowedRoot + path.sep)) fs.unlink(filePath, () => {});
      }
    }
    let emailWarning = "";
    try {
      await sendUserNotificationEmail({ to: user.email, name: user.name, subject, message });
    } catch (mailError) {
      console.error("KYC decision email failed:", mailError.message);
      emailWarning = " The account status was updated, but the notification email could not be sent.";
    }
    req.session.flash = {
      success: (action === "Accept" ? "KYC application approved." : "KYC application rejected. The user may submit a new application.") + emailWarning
    };
    return res.redirect("/admin/dashboard/kyc-applications");
  } catch (error) {
    try { await connection.rollback(); } catch {}
    next(error);
  } finally { connection.release(); }
}
