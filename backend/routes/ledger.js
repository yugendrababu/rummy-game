const express = require("express");
const PDFDocument = require("pdfkit");
const ExcelJS = require("exceljs");
const db = require("../database/db");

const router = express.Router();

function ledgerRows(sessionId) {
  return db.prepare(`
    SELECT r.round_number, r.ended_at, u.nickname, rs.points, rs.reason,
           rs.dropped, rs.wrong_declaration, rs.created_at
    FROM round_scores rs
    JOIN rounds r ON r.id = rs.round_id
    JOIN users u ON u.id = rs.user_id
    WHERE r.session_id = ? AND r.status != 'void'
    ORDER BY r.round_number, u.nickname
  `).all(sessionId);
}

router.get("/:sessionId", (req, res) => {
  const entries = db.prepare("SELECT * FROM ledger_entries WHERE session_id = ? ORDER BY created_at")
    .all(req.params.sessionId)
    .map((row) => ({ ...row, data: row.data_json ? JSON.parse(row.data_json) : null }));
  const scores = ledgerRows(req.params.sessionId);
  const row = db.prepare("SELECT status, settings_json, created_at, ended_at FROM game_sessions WHERE id = ?").get(req.params.sessionId);
  const session = row && { status: row.status, numberOfRounds: JSON.parse(row.settings_json).numberOfRounds, createdAt: row.created_at, endedAt: row.ended_at };
  res.json({ entries, scores, session });
});

router.get("/:sessionId/export/csv", (req, res) => {
  const rows = ledgerRows(req.params.sessionId);
  const header = "round,date,player,points,reason,dropped,wrong_declaration\n";
  const body = rows.map((r) => [
    r.round_number,
    r.ended_at || r.created_at,
    // Quoted so commas stay in one cell; a leading ' stops Excel running =, +, -, @ as a formula.
    JSON.stringify(/^[=+\-@]/.test(r.nickname) ? `'${r.nickname}` : r.nickname),
    r.points,
    JSON.stringify(r.reason || ""),
    r.dropped,
    r.wrong_declaration
  ].join(",")).join("\n");
  res.type("text/csv").attachment(`ledger-${req.params.sessionId}.csv`).send(header + body);
});

router.get("/:sessionId/export/pdf", (req, res) => {
  const rows = ledgerRows(req.params.sessionId);
  const doc = new PDFDocument({ margin: 40 });
  res.type("application/pdf").attachment(`ledger-${req.params.sessionId}.pdf`);
  doc.pipe(res);
  doc.fontSize(18).text("Indian Rummy Ledger", { align: "center" });
  doc.moveDown().fontSize(10).text(`Session: ${req.params.sessionId}`);
  rows.forEach((row) => {
    doc.text(`Round ${row.round_number} | ${row.nickname} | ${row.points} pts | ${row.reason || ""}`);
  });
  doc.end();
});

router.get("/:sessionId/export/xlsx", async (req, res) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Ledger");
  sheet.columns = [
    { header: "Round", key: "round_number" },
    { header: "Date", key: "ended_at" },
    { header: "Player", key: "nickname" },
    { header: "Points", key: "points" },
    { header: "Reason", key: "reason" },
    { header: "Dropped", key: "dropped" },
    { header: "Wrong Declaration", key: "wrong_declaration" }
  ];
  sheet.addRows(ledgerRows(req.params.sessionId));
  res.type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    .attachment(`ledger-${req.params.sessionId}.xlsx`);
  await workbook.xlsx.write(res);
  res.end();
});

module.exports = router;
