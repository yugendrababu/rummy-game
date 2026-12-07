const crypto = require("crypto");
const db = require("./database/db");

// shortcut: admin tokens live in memory, so a server restart logs the host out; persist them if that becomes annoying.
const adminTokens = new Set();

function newToken() {
  return crypto.randomBytes(24).toString("hex");
}

function issueAdminToken() {
  const token = newToken();
  adminTokens.add(token);
  return token;
}

function isAdminToken(token) {
  return typeof token === "string" && adminTokens.has(token);
}

function requireAdmin(req, res, next) {
  if (!isAdminToken(req.get("x-admin-token"))) return res.status(401).json({ error: "Admin login required" });
  return next();
}

// Returns the user only if the token matches, so a socket cannot act as another player.
function verifyPlayer(userId, token) {
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(Number(userId));
  if (!user || !user.token || typeof token !== "string" || user.token !== token) {
    throw new Error("Player login expired. Register again on this device.");
  }
  return user;
}

module.exports = { newToken, issueAdminToken, isAdminToken, requireAdmin, verifyPlayer };
