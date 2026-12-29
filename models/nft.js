import { getPool } from "../database/pool.js";

export async function findNftById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM nfts WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}

export async function listNfts(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM nfts ORDER BY id DESC");
 return rows;
}

export async function listNftBids(nftId, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM bids WHERE nft_id = ? ORDER BY amount DESC", [nftId]);
 return rows;
}
export async function getHighestNftBid(nftId, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM bids WHERE nft_id = ? ORDER BY amount DESC LIMIT 1", [nftId]);
 return rows[0] || null;
}
