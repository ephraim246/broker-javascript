import mysql from "mysql2/promise";

let pool;

export function getPool() {
  if (!pool) {
    const host = process.env.DB_HOST || "127.0.0.1";
    const isLocalDatabase = ["localhost", "127.0.0.1", "::1"].includes(
      String(host).toLowerCase()
    );

    // MySQL 8 may require RSA public-key retrieval for caching_sha2_password.
    // Permit this only for a local development database; never enable it for
    // production or a remote database connection.
    const allowPublicKeyRetrieval =
      process.env.NODE_ENV !== "production" && isLocalDatabase;

    pool = mysql.createPool({
      host,
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER || "root",
      password: process.env.DB_PASSWORD || "",
      database: process.env.DB_NAME || "broker",
      waitForConnections: true,
      connectionLimit: 10,
      decimalNumbers: true,
      allowPublicKeyRetrieval
    });
  }

  return pool;
}
