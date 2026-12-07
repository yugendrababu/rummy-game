const path = require("path");
const os = require("os");
const express = require("express");
const http = require("http");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const { Server } = require("socket.io");

require("./database/db");
const authRoutes = require("./routes/auth");
const userRoutes = require("./routes/users");
const gameRoutes = require("./routes/games");
const ledgerRoutes = require("./routes/ledger");
const { setupGameSocket } = require("./sockets/gameSocket");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: true, credentials: true } });
const PORT = process.env.PORT || 3000;

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: "1mb" }));
app.use(morgan("dev"));

app.get("/api/health", (_req, res) => {
  // Named, without link-local 169.254.x, so the host can pick the Wi-Fi/Ethernet one for phones.
  const lan = Object.entries(os.networkInterfaces())
    .flatMap(([name, nets]) => (nets || []).filter((n) => n.family === "IPv4" && !n.internal && !n.address.startsWith("169.254.")).map((n) => ({ name, address: n.address })));
  res.json({ ok: true, lan });
});

app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/games", gameRoutes);
app.use("/api/ledger", ledgerRoutes);

const dist = path.join(__dirname, "..", "frontend", "dist");
app.use(express.static(dist));
app.get("*", (_req, res, next) => {
  const indexFile = path.join(dist, "index.html");
  if (!require("fs").existsSync(indexFile)) return next();
  res.sendFile(indexFile);
});

// Any unexpected error: log it here, send only a short message (no stack trace) to the browser.
app.use((err, _req, res, _next) => {
  const status = err.status >= 400 && err.status < 500 ? err.status : 500; // e.g. 400 for broken JSON
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? "Server error. Try again." : "Bad request" });
});

setupGameSocket(io);

server.listen(PORT, "0.0.0.0", () => {
  const urls = Object.values(os.networkInterfaces()).flat()
    .filter((net) => net && net.family === "IPv4" && !net.internal)
    .map((net) => `http://${net.address}:${PORT}`);
  console.log(`Rummy LAN server running on http://localhost:${PORT}`);
  urls.forEach((url) => console.log(`LAN client URL: ${url}`));
});
