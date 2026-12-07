const express = require("express");
const db = require("../database/db");

const { requireAdmin } = require("../auth");

const router = express.Router();
// Session details include players' mobile numbers.
router.use(requireAdmin);

router.get("/", (_req, res) => {
  const sessions = db.prepare("SELECT * FROM game_sessions ORDER BY created_at DESC").all()
    .map((row) => ({ ...row, settings: JSON.parse(row.settings_json) }));
  res.json(sessions);
});

router.get("/:id", (req, res) => {
  const session = db.prepare("SELECT * FROM game_sessions WHERE id = ?").get(req.params.id);
  if (!session) return res.status(404).json({ error: "Game not found" });
  const players = db.prepare(`
    SELECT pis.*, u.name, u.nickname, u.mobile
    FROM players_in_session pis JOIN users u ON u.id = pis.user_id
    WHERE pis.session_id = ? ORDER BY pis.seat_order
  `).all(req.params.id);
  const rounds = db.prepare("SELECT * FROM rounds WHERE session_id = ? ORDER BY round_number").all(req.params.id);
  return res.json({ ...session, settings: JSON.parse(session.settings_json), players, rounds });
});

module.exports = router;
