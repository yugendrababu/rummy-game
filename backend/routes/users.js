const express = require("express");
const { z } = require("zod");
const db = require("../database/db");
const { newToken, requireAdmin } = require("../auth");

const router = express.Router();

const userSchema = z.object({
  nickname: z.string().trim().min(2).max(30),
  adult: z.literal(true)
});

// Each sign-up makes a new player, so a new phone just signs up again.
router.post("/", (req, res) => {
  const parsed = userSchema.safeParse(req.body);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return res.status(400).json({ error: field === "adult" ? "Players must be 18 or older" : "Nickname must be 2 to 30 characters" });
  }
  const info = db.prepare("INSERT INTO users (nickname, token) VALUES (?, ?)").run(parsed.data.nickname, newToken());
  return res.status(201).json(db.prepare("SELECT * FROM users WHERE id = ?").get(info.lastInsertRowid));
});

router.get("/", requireAdmin, (_req, res) => {
  res.json(db.prepare("SELECT id, name, mobile, age, address, nickname, created_at FROM users WHERE removed_at IS NULL ORDER BY created_at DESC").all());
});

// A player with game history is kept for the ledger but logged out and stripped of details; others are deleted.
router.delete("/:id", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const user = db.prepare("SELECT id FROM users WHERE id = ? AND removed_at IS NULL").get(id);
  if (!user) return res.status(404).json({ error: "Player not found" });
  const hasHistory = db.prepare(`
    SELECT 1 FROM players_in_session WHERE user_id = :id
    UNION SELECT 1 FROM round_scores WHERE user_id = :id
    UNION SELECT 1 FROM moves_history WHERE user_id = :id
    UNION SELECT 1 FROM rounds WHERE winner_user_id = :id
    UNION SELECT 1 FROM game_sessions WHERE final_winner_user_id = :id
  `).get({ id });
  if (hasHistory) {
    db.prepare(`
      UPDATE users SET token = NULL, name = NULL, mobile = NULL, age = NULL, address = NULL, removed_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(id);
    return res.json({ ok: true, kept: "history" });
  }
  db.prepare("DELETE FROM users WHERE id = ?").run(id);
  res.json({ ok: true });
});

module.exports = router;
