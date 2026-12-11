import { getPool } from "../database/pool.js";

export async function findSettingsById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM settings WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listSettings(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM settings ORDER BY id DESC");
 return rows;
}
export async function getMainSettings(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
 const settings = rows[0] || null;
 if (settings && typeof settings.modules === "string") { try { settings.modules = JSON.parse(settings.modules); } catch {} }
 return settings;
}
