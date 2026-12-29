import { getPool } from "../database/pool.js";

export async function findAdvertById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM adverts WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}

export async function listAdverts(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM adverts ORDER BY id DESC");
 return rows;
}

export async function searchAdverts(search = "", connection = getPool()) {
 const term = String(search || "").trim();
 const [rows] = term
  ? await connection.query("SELECT * FROM adverts WHERE nickname LIKE ? ORDER BY id DESC", [`%${term}%`])
  : await connection.query("SELECT * FROM adverts ORDER BY id DESC");
 return rows.map(row => ({ ...row, payment_methods: parseJson(row.payment_methods) }));
}
function parseJson(value) { if (typeof value !== "string") return value; try { return JSON.parse(value); } catch { return value; } }
