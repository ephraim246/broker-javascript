import multer from "multer";
import bcrypt from "bcryptjs";
import ExcelJS from "exceljs";
import path from "node:path";
import { Readable } from "node:stream";
import { getPool } from "../database/pool.js";

export const uploadUsersImport = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: function (_req, file, callback) {
    const extension = path.extname(file.originalname).toLowerCase();
    const allowed = extension === ".csv" || extension === ".xlsx";
    callback(allowed ? null : new Error("Upload a CSV or XLSX file. Legacy XLS files are not supported."), allowed);
  }
}).single("file");

async function readUserRows(file) {
  const extension = path.extname(file.originalname).toLowerCase();
  const workbook = new ExcelJS.Workbook();
  if (extension === ".csv") {
    await workbook.csv.read(Readable.from([file.buffer]));
  } else if (extension === ".xlsx") {
    await workbook.xlsx.load(file.buffer);
  } else {
    throw new Error("Upload a CSV or XLSX file.");
  }

  const worksheet = workbook.worksheets[0];
  if (!worksheet || worksheet.rowCount < 2) return [];
  const headers = worksheet.getRow(1).values.slice(1).map(function (value) {
    return String(value ?? "").trim().toLowerCase();
  });
  const records = [];
  worksheet.eachRow({ includeEmpty: false }, function (row, rowNumber) {
    if (rowNumber === 1) return;
    const record = {};
    headers.forEach(function (header, index) {
      if (header) record[header] = String(row.getCell(index + 1).text ?? "").trim();
    });
    records.push(record);
  });
  return records;
}

export async function importUsers(req, res, next) {
  let connection;
  try {
    if (!req.file) {
      req.session.flash = { message: "Choose a CSV or XLSX file first." };
      return res.redirect("back");
    }
    const defaultPassword = process.env.IMPORT_DEFAULT_PASSWORD;
    if (!defaultPassword || defaultPassword.length < 12) {
      req.session.flash = { message: "Set IMPORT_DEFAULT_PASSWORD to a secure password of at least 12 characters before importing users." };
      return res.status(503).redirect("back");
    }

    const records = await readUserRows(req.file);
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
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Leads");
    worksheet.addRows([
      ["name", "email", "username", "country", "phone_number"],
      ["Jane Doe", "jane@example.com", "janedoe", "Nigeria", "+2348000000000"]
    ]);
    const buffer = await workbook.xlsx.writeBuffer();
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", 'attachment; filename="leads.xlsx"');
    return res.send(Buffer.from(buffer));
  } catch (error) {
    return next(error);
  }
}
