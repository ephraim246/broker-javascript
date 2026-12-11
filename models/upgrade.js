import { getPool } from "../database/pool.js";

export async function findUpgradeById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM upgrades WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listUpgrade(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM upgrades ORDER BY id DESC");
 return rows;
}

