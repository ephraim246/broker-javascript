import { getPool } from "../database/pool.js";

export async function findBidById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM bids WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}

export async function listBids(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM bids ORDER BY id DESC");
 return rows;
}
