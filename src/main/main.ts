import { app, BrowserWindow, ipcMain, shell, dialog, Notification } from "electron";
import fs from "fs";
import os from "os";
import path from "path";
import { Office } from "./office";
import { confine } from "./paths";
import { setupUpdater } from "./updater";
import type { Decision, Order, Settings } from "./types";

let win: BrowserWindow | null = null;
let office: Office;
let stopWatch: (() => void) | null = null;
let lastSnapshot = "";
const seenRequests = new Set<string>();

const PROJECT_URL = "https://claude.ai/code/project/chan_01LCAjq96giPYc4XNYtVJdYP";

const settingsFile = () => path.join(app.getPath("userData"), "ustawienia.json");

function loadSettings(): Settings {
  // Zainstalowany program trzyma pliki biura w folderze „pliki” obok siebie (np. D:\...\biuro-agenci\pliki).
  const officeDir = app.isPackaged
    ? path.join(path.dirname(app.getPath("exe")), "pliki")
    : path.join(os.homedir(), "Documents", "BiuroAgentow");
  const defaults: Settings = { officeDir, projectUrl: PROJECT_URL };
  try {
    return { ...defaults, ...JSON.parse(fs.readFileSync(settingsFile(), "utf8")) };
  } catch {
    return defaults;
  }
}

function saveSettings(s: Settings) {
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 2));
}

function openOffice(s: Settings) {
  stopWatch?.();
  office = new Office(s.officeDir, s.projectUrl);
  office.init();
  lastSnapshot = "";
  stopWatch = office.watch(pushSnapshot);
  pushSnapshot();
}

/** Wysyła stan do okna tylko wtedy, gdy coś się zmieniło; nowe prośby o zgodę pokazuje jako powiadomienie. */
function pushSnapshot() {
  const snap = office.snapshot();
  const json = JSON.stringify(snap);
  if (json === lastSnapshot) return;
  const first = lastSnapshot === "";
  lastSnapshot = json;
  for (const a of snap.agents) {
    for (const r of a.requests) {
      const key = `${a.id}/${r.id}`;
      if (seenRequests.has(key)) continue;
      seenRequests.add(key);
      if (!first && !snap.decisions[key] && Notification.isSupported()) {
        new Notification({ title: `${a.icon} ${a.name} prosi o decyzję`, body: r.title }).show();
        win?.flashFrame(true);
      }
    }
  }
  win?.webContents.send("snapshot", snap);
}

const SAFE_URL = /^https:\/\/(claude\.ai|www\.tiktok\.com|studio\.youtube\.com|www\.youtube\.com|github\.com)\//;

let updater: ReturnType<typeof setupUpdater>;

function registerIpc() {
  ipcMain.handle("app-version", () => app.getVersion());
  ipcMain.handle("update-state", () => updater.state());
  ipcMain.handle("update-check", () => updater.check());
  ipcMain.handle("update-download", () => updater.download());
  ipcMain.handle("update-install", () => updater.install());
  ipcMain.handle("snapshot", () => office.snapshot());
  ipcMain.handle("settings", () => loadSettings());
  ipcMain.handle("save-settings", (_e, s: Settings) => {
    const next = { ...loadSettings(), ...s };
    saveSettings(next);
    openOffice(next);
  });
  ipcMain.handle("decide", (_e, agent: string, id: string, decision: Decision["decision"], note?: string) => {
    office.decide(agent, id, decision, note);
    pushSnapshot();
  });
  ipcMain.handle("add-order", (_e, o: Pick<Order, "client" | "description" | "agent" | "price">) => {
    office.addOrder(o);
    pushSnapshot();
  });
  ipcMain.handle("update-order", (_e, id: string, status: Order["status"]) => {
    office.updateOrder(id, status);
    pushSnapshot();
  });
  ipcMain.handle("add-command", (_e, agent: string, text: string) => {
    office.addCommand(agent, text);
    pushSnapshot();
  });
  ipcMain.handle("remove-command", (_e, id: string) => {
    office.removeCommand(id);
    pushSnapshot();
  });
  ipcMain.handle("pick-folder", async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ["openDirectory", "createDirectory"] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle("open-path", (_e, rel: string) => {
    void shell.openPath(confine(office.dir, rel || "."));
  });
  ipcMain.handle("show-file", (_e, rel: string) => {
    shell.showItemInFolder(confine(office.dir, rel));
  });
  ipcMain.handle("open-url", (_e, url: string) => {
    if (SAFE_URL.test(url)) void shell.openExternal(url);
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1000,
    minHeight: 650,
    title: "Biuro Agentów",
    backgroundColor: "#0f1117",
    webPreferences: {
      preload: path.join(__dirname, "..", "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.removeMenu();
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  void win.loadFile(path.join(__dirname, "..", "..", "src", "renderer", "index.html"));
  win.on("closed", () => (win = null));
}

app.whenReady().then(() => {
  if (process.platform === "win32") app.setAppUserModelId("pl.biuro.agenci");
  updater = setupUpdater((st) => win?.webContents.send("update", st));
  registerIpc();
  createWindow();
  openOffice(loadSettings());
});

app.on("window-all-closed", () => {
  stopWatch?.();
  app.quit();
});
