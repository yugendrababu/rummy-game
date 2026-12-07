const { app, BrowserWindow, shell } = require("electron");
const path = require("path");
const { spawn } = require("child_process");

let serverProcess;

function startBundledServer() {
  if (!app.isPackaged) return;
  const serverPath = path.join(__dirname, "..", "backend", "server.js");
  serverProcess = spawn(process.execPath, [serverPath], {
    cwd: path.join(__dirname, ".."),
    // Run the app's own exe as plain Node; keep the database outside the read-only app bundle.
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", PORT: process.env.PORT || "3000", DB_PATH: path.join(app.getPath("userData"), "rummy.sqlite") },
    stdio: "ignore",
    windowsHide: true
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 980,
    minHeight: 680,
    title: "Thoti Gang Atalu",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  const url = app.isPackaged ? "http://localhost:3000" : "http://localhost:5173";
  win.loadURL(url);
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    shell.openExternal(target);
    return { action: "deny" };
  });
}

app.whenReady().then(() => {
  startBundledServer();
  setTimeout(createWindow, app.isPackaged ? 1200 : 0);
});

app.on("window-all-closed", () => {
  if (serverProcess) serverProcess.kill();
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
