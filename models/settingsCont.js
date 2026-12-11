import { getPool } from "../database/pool.js";

export async function findSettingsContById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM settings_conts WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listSettingsCont(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM settings_conts ORDER BY id DESC");
 return rows;
}

