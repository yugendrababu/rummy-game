const express = require("express");
const bcrypt = require("bcryptjs");
const db = require("../database/db");
const { issueAdminToken } = require("../auth");

const router = express.Router();

router.post("/admin/login", (req, res) => {
  const { password } = req.body || {};
  const row = db.prepare("SELECT value FROM admin_settings WHERE key = ?").get("admin_password_hash");
  if (!row || !bcrypt.compareSync(String(password || ""), row.value)) {
    return res.status(401).json({ error: "Invalid admin password" });
  }
  return res.json({ ok: true, token: issueAdminToken() });
});

router.post("/admin/password", (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  const row = db.prepare("SELECT value FROM admin_settings WHERE key = ?").get("admin_password_hash");
  if (!row || !bcrypt.compareSync(String(currentPassword || ""), row.value)) {
    return res.status(401).json({ error: "Current password is incorrect" });
  }
  if (!newPassword || String(newPassword).length < 6) {
    return res.status(400).json({ error: "New password must be at least 6 characters" });
  }
  db.prepare("UPDATE admin_settings SET value = ?, updated_at = CURRENT_TIMESTAMP WHERE key = ?")
    .run(bcrypt.hashSync(String(newPassword), 10), "admin_password_hash");
  return res.json({ ok: true });
});

module.exports = router;
