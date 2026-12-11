import { getPool } from "../database/pool.js";

export async function findAgentById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM agents WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}

export async function listAgents(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM agents ORDER BY id DESC");
 return rows;
}
