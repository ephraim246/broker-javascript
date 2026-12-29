import { getPool } from "../database/pool.js";

export async function findMarketPriceById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM market_prices WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}

export async function listMarketPrices(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM market_prices ORDER BY id DESC");
 return rows;
}
