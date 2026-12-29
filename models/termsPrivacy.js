import { getPool } from "../database/pool.js";

export async function findTermsPrivacyById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM terms_privacies WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listTermsPrivacy(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM terms_privacies ORDER BY id DESC");
 return rows;
}

