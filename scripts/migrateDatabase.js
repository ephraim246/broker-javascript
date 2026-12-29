import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
dotenv.config();

import { getPool } from "../database/pool.js";

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const migrationsDirectory = path.resolve(currentDirectory, "../database/migrations");

function splitStatements(source) {
  const cleaned = source.split(/\r?\n/).filter(function (line) {
    return !line.trim().startsWith("--");
  }).join("\n");
  const statements = [];
  let current = "";
  let quote = "";
  let escaped = false;
  for (const character of cleaned) {
    current += character;
    if (quote) {
      if (escaped) {
        escaped = false;
      } else if (character === "\\") {
        escaped = true;
      } else if (character === quote) {
        quote = "";
      }
    } else if (character === "'" || character === '"' || character === "`") {
      quote = character;
    } else if (character === ";") {
      const statement = current.slice(0, -1).trim();
      if (statement) statements.push(statement);
      current = "";
    }
  }
  if (current.trim()) statements.push(current.trim());
  return statements;
}

function splitAlterActions(source) {
  const actions = [];
  let current = "";
  let depth = 0;
  let quote = "";
  let escaped = false;
  for (const character of source) {
    if (quote) {
      current += character;
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === quote) quote = "";
      continue;
    }
    if (character === "'" || character === '"' || character === "`") {
      quote = character;
      current += character;
    } else if (character === "(") {
      depth += 1;
      current += character;
    } else if (character === ")") {
      depth -= 1;
      current += character;
    } else if (character === "," && depth === 0) {
      if (current.trim()) actions.push(current.trim());
      current = "";
    } else {
      current += character;
    }
  }
  if (current.trim()) actions.push(current.trim());
  return actions;
}

async function columnInfo(connection, table, column) {
  const [rows] = await connection.query(
    "SELECT DATA_TYPE, COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1",
    [table, column]
  );
  return rows[0] || null;
}

async function indexExists(connection, table, indexName) {
  const [rows] = await connection.query(
    "SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1",
    [table, indexName]
  );
  return rows.length > 0;
}

async function applyAlter(connection, statement) {
  const match = statement.match(/^ALTER\s+TABLE\s+`?([A-Za-z0-9_]+)`?\s+([\s\S]+)$/i);
  if (!match) throw new Error("Unsupported ALTER TABLE statement: " + statement.slice(0, 120));
  const table = match[1];
  const actions = splitAlterActions(match[2]);
  for (const action of actions) {
    const addColumn = action.match(/^ADD\s+COLUMN\s+`?([A-Za-z0-9_]+)`?/i);
    if (addColumn) {
      if (await columnInfo(connection, table, addColumn[1])) continue;
      await connection.query("ALTER TABLE `" + table + "` " + action);
      continue;
    }
    const modifyColumn = action.match(/^MODIFY\s+COLUMN\s+`?([A-Za-z0-9_]+)`?\s+([A-Za-z]+)/i);
    if (modifyColumn) {
      const existing = await columnInfo(connection, table, modifyColumn[1]);
      if (!existing) throw new Error("Cannot modify missing column " + table + "." + modifyColumn[1]);
      if (String(existing.DATA_TYPE).toLowerCase() === modifyColumn[2].toLowerCase()) continue;
      await connection.query("ALTER TABLE `" + table + "` " + action);
      continue;
    }
    const addIndex = action.match(/^ADD\s+(?:INDEX|KEY)\s+`?([A-Za-z0-9_]+)`?/i);
    if (addIndex) {
      if (await indexExists(connection, table, addIndex[1])) continue;
      await connection.query("ALTER TABLE `" + table + "` " + action);
      continue;
    }
    throw new Error("Unsupported ALTER TABLE action: " + action);
  }
}

async function applyStatement(connection, statement) {
  if (/^ALTER\s+TABLE\b/i.test(statement)) {
    await applyAlter(connection, statement);
    return;
  }
  if (/^CREATE\s+TABLE\b/i.test(statement)) {
    const safeCreate = /^CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\b/i.test(statement)
      ? statement
      : statement.replace(/^CREATE\s+TABLE\s+/i, "CREATE TABLE IF NOT EXISTS ");
    await connection.query(safeCreate);
    return;
  }
  await connection.query(statement);
}

async function main() {
  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.query(
      "CREATE TABLE IF NOT EXISTS js_schema_migrations (id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, migration VARCHAR(191) NOT NULL, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (id), UNIQUE KEY js_schema_migrations_name_unique (migration)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
    );
    const files = (await fs.readdir(migrationsDirectory))
      .filter(function (name) { return name.endsWith(".sql"); })
      .sort();
    for (const filename of files) {
      const [[existing]] = await connection.query(
        "SELECT migration FROM js_schema_migrations WHERE migration = ? LIMIT 1",
        [filename]
      );
      if (existing) {
        console.log("Skipped already-applied migration: " + filename);
        continue;
      }
      const source = await fs.readFile(path.join(migrationsDirectory, filename), "utf8");
      const statements = splitStatements(source);
      console.log("Applying migration: " + filename);
      for (const statement of statements) await applyStatement(connection, statement);
      await connection.query(
        "INSERT INTO js_schema_migrations (migration) VALUES (?) ON DUPLICATE KEY UPDATE migration = VALUES(migration)",
        [filename]
      );
    }
    console.log("Database migrations completed. Existing columns and indexes were preserved.");
  } catch (error) {
    console.error("Database migration failed:", error.message);
    process.exitCode = 1;
  } finally {
    connection.release();
    await pool.end();
  }
}

main();
