import session from "express-session";
import { getPool } from "../database/pool.js";

// Persistent MySQL sessions let users inspect and revoke sessions on other devices.
// A separate table avoids changing the legacy Laravel sessions table or its payload format.
export default class MySQLSessionStore extends session.Store {
  constructor() {
    super();
    this.initializationError = null;
    this.ready = getPool().query(`
      CREATE TABLE IF NOT EXISTS javascript_sessions (
        sid VARCHAR(128) NOT NULL PRIMARY KEY,
        user_id BIGINT UNSIGNED NULL,
        ip_address VARCHAR(45) NULL,
        user_agent TEXT NULL,
        data MEDIUMTEXT NOT NULL,
        expires BIGINT UNSIGNED NOT NULL,
        last_activity INT UNSIGNED NOT NULL,
        INDEX javascript_sessions_user_id_idx (user_id),
        INDEX javascript_sessions_expires_idx (expires)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `).catch(error => {
      this.initializationError = error;
    });
  }

  async ensureReady() {
    await this.ready;
    if (this.initializationError) throw this.initializationError;
  }

  async get(sid, callback) {
    try {
      await this.ensureReady();
      const [rows] = await getPool().query(
        "SELECT data, expires FROM javascript_sessions WHERE sid = ? LIMIT 1",
        [sid]
      );
      if (!rows.length) return callback(null, null);
      if (Number(rows[0].expires) <= Date.now()) {
        await this.destroy(sid, function () {});
        return callback(null, null);
      }
      return callback(null, JSON.parse(rows[0].data));
    } catch (error) { return callback(error); }
  }

  async set(sid, sess, callback = function () {}) {
    try {
      await this.ensureReady();
      const expires = sess.cookie?.expires
        ? new Date(sess.cookie.expires).getTime()
        : Date.now() + Number(sess.cookie?.maxAge || 315360000000);
      const userId = sess.userId == null ? null : sess.userId;
      const ip = sess._clientIp || null;
      const agent = sess._userAgent || null;
      await getPool().query(
        `INSERT INTO javascript_sessions
          (sid, user_id, ip_address, user_agent, data, expires, last_activity)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE user_id=VALUES(user_id), ip_address=VALUES(ip_address),
          user_agent=VALUES(user_agent), data=VALUES(data), expires=VALUES(expires),
          last_activity=VALUES(last_activity)`,
        [sid, userId, ip, agent, JSON.stringify(sess), expires, Math.floor(Date.now() / 1000)]
      );
      callback(null);
    } catch (error) { callback(error); }
  }

  async touch(sid, sess, callback = function () {}) {
    try {
      await this.ensureReady();
      const expires = sess.cookie?.expires
        ? new Date(sess.cookie.expires).getTime()
        : Date.now() + Number(sess.cookie?.maxAge || 315360000000);
      await getPool().query(
        "UPDATE javascript_sessions SET expires = ?, last_activity = ? WHERE sid = ?",
        [expires, Math.floor(Date.now() / 1000), sid]
      );
      callback(null);
    } catch (error) { callback(error); }
  }

  async destroy(sid, callback = function () {}) {
    try {
      await this.ensureReady();
      await getPool().query("DELETE FROM javascript_sessions WHERE sid = ?", [sid]);
      callback(null);
    } catch (error) { callback(error); }
  }
}
