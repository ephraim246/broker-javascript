import { getPool } from "../database/pool.js";

export async function findInstrumentById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM instruments WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listInstrument(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM instruments ORDER BY id DESC");
 return rows;
}
export async function findInstrumentBySymbol(symbol, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM instruments WHERE symbol = ? LIMIT 1", [symbol]);
 return rows[0] || null;
}
export async function listInstrumentMarketPrices(instrumentId, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM market_prices WHERE instrument_id = ? ORDER BY timestamp DESC", [instrumentId]);
 return rows;
}
