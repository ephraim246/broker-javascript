import multer from "multer";
import bcrypt from "bcryptjs";
import * as XLSX from "xlsx";
import path from "node:path";
import { getPool } from "../database/pool.js";

export const uploadUsersImport = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: function (_req, file, callback) {
    const allowed = /\.(csv|xlsx|xls)$/i.test(file.originalname);
    callback(allowed ? null : new Error("Upload a CSV, XLSX or XLS file."), allowed);
  }
}).single("file");

export async function importUsers(req, res, next) {
  let connection;
  try {
    if (!req.file) {
      req.session.flash = { message: "Choose a CSV or Excel file first." };
      return res.redirect("back");
    }
    const defaultPassword = process.env.IMPORT_DEFAULT_PASSWORD;
    if (!defaultPassword || defaultPassword.length < 12) {
      req.session.flash = { message: "Set IMPORT_DEFAULT_PASSWORD to a secure password of at least 12 characters before importing users." };
      return res.status(503).redirect("back");
    }

    const workbook = XLSX.read(req.file.buffer, { type: "buffer" });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const records = XLSX.utils.sheet_to_json(sheet, { defval: "", raw: false });
    if (!records.length) return res.status(400).send("The spreadsheet contains no user rows.");

    const passwordHash = await bcrypt.hash(defaultPassword, 12);
    connection = await getPool().getConnection();
    let imported = 0;
    let skipped = 0;
    try {
      await connection.beginTransaction();
      for (const row of records) {
        const name = String(row.name || "").trim();
        const email = String(row.email || "").trim().toLowerCase();
        const username = String(row.username || "").trim();
        const country = String(row.country || "").trim();
        const phone = String(row.phone_number || row.phone || "").trim();
        if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !username || !country || !phone) {
          skipped += 1;
          continue;
        }
        const [existing] = await connection.query(
          "SELECT id FROM users WHERE email = ? OR username = ? LIMIT 1",
          [email, username]
        );
        if (existing.length) {
          skipped += 1;
          continue;
        }
        await connection.query(
          "INSERT INTO users (name, email, password, email_verified_at, username, country, phone, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', NOW(), NOW())",
          [name, email, passwordHash, new Date(), username, country, phone]
        );
        imported += 1;
      }
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
      connection = null;
    }

    req.session.flash = {
      success: "Imported " + imported + " users; skipped " + skipped +
        " invalid or duplicate rows. All imported users share the configured temporary password and should change it immediately."
    };
    return res.redirect("back");
  } catch (error) {
    if (connection) connection.release();
    return next(error);
  }
}

export async function downloadUsersImportTemplate(req, res, next) {
  try {
    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([
      ["name", "email", "username", "country", "phone_number"],
      ["Jane Doe", "jane@example.com", "janedoe", "Nigeria", "+2348000000000"]
    ]);
    XLSX.utils.book_append_sheet(workbook, sheet, "Leads");
    const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", 'attachment; filename="leads.xlsx"');
    return res.send(buffer);
  } catch (error) {
    return next(error);
  }
}
