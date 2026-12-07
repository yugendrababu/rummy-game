const path = require("path");
const fs = require("fs");
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");

const dbPath = process.env.DB_PATH || path.join(__dirname, "..", "data", "rummy.sqlite");
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
const db = new Database(dbPath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

const schema = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
db.exec(schema);

// Older databases were created before users had a login token.
if (!db.prepare("PRAGMA table_info(users)").all().some((col) => col.name === "token")) {
  db.exec("ALTER TABLE users ADD COLUMN token TEXT");
}

// Older databases required name/mobile/age/address; sign-up now needs only a nickname.
// SQLite cannot drop NOT NULL in place, so rebuild the table (keeps ids, so history still links).
if (db.prepare("PRAGMA table_info(users)").all().find((col) => col.name === "mobile")?.notnull) {
  db.pragma("foreign_keys = OFF");
  db.transaction(() => {
    db.exec(`
      CREATE TABLE users_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT,
        mobile TEXT,
        age INTEGER,
        address TEXT,
        nickname TEXT NOT NULL,
        token TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(mobile)
      );
      INSERT INTO users_new (id, name, mobile, age, address, nickname, token, created_at)
        SELECT id, name, mobile, age, address, nickname, token, created_at FROM users;
      DROP TABLE users;
      ALTER TABLE users_new RENAME TO users;
    `);
  })();
  db.pragma("foreign_keys = ON");
}

// Removed players who have game history stay as a row (so ledgers still show their name) but are marked removed.
if (!db.prepare("PRAGMA table_info(users)").all().some((col) => col.name === "removed_at")) {
  db.exec("ALTER TABLE users ADD COLUMN removed_at TEXT");
}

function initAdminPassword() {
  const existing = db.prepare("SELECT value FROM admin_settings WHERE key = ?").get("admin_password_hash");
  const wanted = process.env.ADMIN_PASSWORD;
  // ADMIN_PASSWORD, when set, becomes the host password on every start (also changes an existing one).
  if (!existing) {
    db.prepare("INSERT INTO admin_settings (key, value) VALUES (?, ?)").run("admin_password_hash", bcrypt.hashSync(wanted || "admin123", 10));
  } else if (wanted && !bcrypt.compareSync(wanted, existing.value)) {
    db.prepare("UPDATE admin_settings SET value = ?, updated_at = CURRENT_TIMESTAMP WHERE key = ?").run(bcrypt.hashSync(wanted, 10), "admin_password_hash");
  } else if (!wanted && bcrypt.compareSync("admin123", existing.value)) {
    console.warn("WARNING: host password is still the default \"admin123\". Anyone on this Wi-Fi can run the game. Start the server with ADMIN_PASSWORD set to change it.");
  }
}

initAdminPassword();

module.exports = db;
