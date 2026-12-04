const fs = require("fs");
const path = require("path");
const { Pool } = require("pg");

const envPath = path.join(process.cwd(), ".env");
if (!process.env.DATABASE_URL && fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const m = line.match(/^\s*DATABASE_URL\s*=\s*(.+)\s*$/);
    if (m) {
      process.env.DATABASE_URL = m[1].trim().replace(/^["']|["']$/g, "");
      break;
    }
  }
}

function cleanConnectionString(rawUrl) {
  if (!rawUrl) return rawUrl;
  try {
    const parsed = new URL(rawUrl);
    parsed.searchParams.delete("sslmode");
    parsed.searchParams.delete("uselibpqcompat");
    return parsed.toString();
  } catch (_) {
    return rawUrl.replace(/([?&])(sslmode|uselibpqcompat)=[^&]*/gi, "$1").replace(/[?&]$/, "");
  }
}

async function runSql() {
  const rawSql = fs.readFileSync(path.join(process.cwd(), "notifications_setup.sql"), "utf8")
    .replace(/^\uFEFF/, "")
    .trim();

  const connStr = cleanConnectionString(process.env.DATABASE_URL);
  const pool = new Pool({
    connectionString: connStr,
    ssl: connStr && (connStr.includes("localhost") || connStr.includes("127.0.0.1"))
      ? false
      : { rejectUnauthorized: false }
  });

  try {
    const statements = rawSql
      .split(/;\s*(?:\r?\n|$)/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    let lastRows = null;
    for (const stmt of statements) {
      const res = await pool.query(stmt);
      if (res && Array.isArray(res.rows) && res.rows.length > 0) {
        lastRows = res.rows;
      }
    }

    console.log("SQL executed successfully.");
    if (lastRows) {
      console.table(lastRows);
    } else {
      const check = await pool.query(
        "SELECT id, user_id, type, title, is_read, created_at FROM notifications ORDER BY id DESC LIMIT 10"
      );
      console.table(check.rows);
    }
  } catch (err) {
    console.error("SQL execution failed:", err.message);
  } finally {
    await pool.end();
  }
}

runSql();
