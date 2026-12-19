import { app, BrowserWindow, ipcMain, safeStorage, shell, dialog } from "electron";
import Anthropic from "@anthropic-ai/sdk";
import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { AGENTS, AGENT_IDS } from "./agents";
import { AgentRunner, chatView, type RunnerHost } from "./runner";
import { Store } from "./store";
import { monthKey } from "./cost";
import { ensureDir } from "./paths";
import { loadPublications, savePublications, type Publication } from "./tools/marketing";
import type { AgentId, ApprovalRequest, Order, PublicState, Settings, UiEvent } from "./types";

let win: BrowserWindow | null = null;
let store: Store;
let apiKey: string | null = null;
let client: Anthropic | null = null;
const runners = new Map<AgentId, AgentRunner>();
const pendingApprovals = new Map<string, { req: ApprovalRequest; resolve: (ok: boolean) => void }>();

const keyFile = () => path.join(app.getPath("userData"), "klucz.bin");

function loadKey() {
  if (!fs.existsSync(keyFile()) || !safeStorage.isEncryptionAvailable()) return;
  try {
    apiKey = safeStorage.decryptString(fs.readFileSync(keyFile()));
  } catch {
    apiKey = null;
  }
}

function setKey(key: string) {
  const k = key.trim();
  if (!k) {
    apiKey = null;
    if (fs.existsSync(keyFile())) fs.unlinkSync(keyFile());
  } else {
    if (!safeStorage.isEncryptionAvailable()) throw new Error("System nie pozwala bezpiecznie zapisać klucza.");
    fs.writeFileSync(keyFile(), safeStorage.encryptString(k));
    apiKey = k;
  }
  client = null;
}

function getClient(): Anthropic {
  if (!apiKey) throw new Error("Brak klucza API. Wpisz go w Ustawieniach (⚙).");
  client ??= new Anthropic({ apiKey });
  return client;
}

function emit(e: UiEvent) {
  win?.webContents.send("ui-event", e);
}

function publicState(): PublicState {
  const { chats: _c, settings, ...rest } = store.state;
  const { obsPassword, ...pub } = settings;
  return { ...rest, settings: { ...pub, hasObsPassword: !!obsPassword }, hasApiKey: !!apiKey };
}

function pushState() {
  store.save();
  emit({ type: "state", state: publicState() });
}

function monthSpend(): number {
  const m = monthKey(new Date().toISOString());
  return store.state.costs.filter((c) => monthKey(c.at) === m).reduce((s, c) => s + c.usd, 0);
}

function agentDir(agent: AgentId) {
  return ensureDir(path.join(store.state.settings.workspaceDir, agent));
}
function sharedDir() {
  return ensureDir(path.join(store.state.settings.workspaceDir, "wspolne"));
}

const host: RunnerHost = {
  client: getClient,
  settings: () => store.state.settings,
  emit,
  requestApproval(req) {
    return new Promise((resolve) => {
      pendingApprovals.set(req.id, { req, resolve });
      emit({ type: "approval", request: req });
      win?.flashFrame(true);
    });
  },
  getMessages: (agent) => store.state.chats[agent],
  saveMessages(agent, messages) {
    store.state.chats[agent] = messages;
    store.save();
  },
  recordCost(agent, usd, usage) {
    store.state.costs.push({
      agent,
      usd,
      inputTokens: usage.input_tokens + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0),
      outputTokens: usage.output_tokens,
      at: new Date().toISOString(),
    });
    pushState();
  },
  budgetExceeded() {
    const limit = store.state.settings.monthlyBudgetUsd;
    const spent = monthSpend();
    return limit > 0 && spent >= limit
      ? `Osiągnięto miesięczny limit wydatków (${spent.toFixed(2)} / ${limit} USD). Zmień go w Ustawieniach, jeśli chcesz kontynuować.`
      : null;
  },
  toolContext: (agent) => ({
    agent,
    settings: store.state.settings,
    agentDir: agentDir(agent),
    sharedDir: sharedDir(),
    addTask(title) {
      const now = new Date().toISOString();
      const id = randomUUID().slice(0, 8);
      store.state.tasks.push({ id, agent, title, status: "w_toku", createdAt: now, updatedAt: now });
      pushState();
      return id;
    },
    completeTask(id, result) {
      const t = store.state.tasks.find((x) => x.id === id);
      if (!t) throw new Error(`Nie ma zadania ${id}.`);
      Object.assign(t, { status: "gotowe", result, updatedAt: new Date().toISOString() });
      pushState();
    },
  }),
};

function registerIpc() {
  ipcMain.handle("get-state", () => publicState());
  ipcMain.handle("get-agents", () =>
    AGENT_IDS.map((id) => ({ id, name: AGENTS[id].name, icon: AGENTS[id].icon, role: AGENTS[id].role })),
  );
  ipcMain.handle("get-chat", (_e, agent: AgentId) => chatView(store.state.chats[agent] ?? []));
  ipcMain.handle("send", (_e, agent: AgentId, text: string) => {
    const r = runners.get(agent);
    if (!r) throw new Error("Nieznany agent.");
    if (!apiKey) throw new Error("Brak klucza API. Wpisz go w Ustawieniach (⚙).");
    if (r.isBusy()) throw new Error("Agent jeszcze pracuje. Poczekaj albo go zatrzymaj.");
    r.send(text).catch((e: Error) => emit({ type: "error", agent, message: e.message }));
  });
  ipcMain.handle("stop", (_e, agent: AgentId) => {
    runners.get(agent)?.stop();
    for (const [id, p] of pendingApprovals) if (p.req.agent === agent) {
      pendingApprovals.delete(id);
      p.resolve(false);
    }
  });
  ipcMain.handle("approve", (_e, id: string, ok: boolean) => {
    const p = pendingApprovals.get(id);
    if (!p) return;
    pendingApprovals.delete(id);
    p.resolve(ok);
  });
  ipcMain.handle("pending-approvals", () => [...pendingApprovals.values()].map((p) => p.req));
  ipcMain.handle("clear-chat", (_e, agent: AgentId) => {
    if (runners.get(agent)?.isBusy()) throw new Error("Agent pracuje. Najpierw go zatrzymaj.");
    store.state.chats[agent] = [];
    store.save();
  });
  ipcMain.handle("save-settings", (_e, s: Partial<Settings> & { apiKey?: string }) => {
    const { apiKey: k, ...rest } = s;
    if (k !== undefined) setKey(k);
    if (rest.obsPassword === "") delete rest.obsPassword; // puste pole = bez zmian
    store.state.settings = { ...store.state.settings, ...rest };
    pushState();
  });
  ipcMain.handle("pick-folder", async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ["openDirectory", "createDirectory"] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle("open-folder", (_e, which: AgentId | "wspolne" | "gra") => {
    const dir =
      which === "wspolne" ? sharedDir() : which === "gra" ? store.state.settings.robloxProjectDir : agentDir(which);
    if (dir) void shell.openPath(dir);
  });
  ipcMain.handle("add-order", (_e, o: Pick<Order, "client" | "description" | "agent" | "price">) => {
    store.state.orders.push({ ...o, id: randomUUID().slice(0, 8), status: "nowe", createdAt: new Date().toISOString() });
    pushState();
  });
  ipcMain.handle("update-order", (_e, id: string, status: Order["status"]) => {
    const o = store.state.orders.find((x) => x.id === id);
    if (o) o.status = status;
    pushState();
  });
  ipcMain.handle("get-publications", () => loadPublications(sharedDir()));
  ipcMain.handle("update-publication", (_e, id: string, status: Publication["status"]) => {
    const list = loadPublications(sharedDir());
    const p = list.find((x) => x.id === id);
    if (p) p.status = status;
    savePublications(sharedDir(), list);
  });
  ipcMain.handle("show-reel", (_e, video: string) => {
    shell.showItemInFolder(path.join(sharedDir(), "rolki", path.basename(video)));
  });
  ipcMain.handle("open-url", (_e, url: string) => {
    if (/^https:\/\/(www\.)?(tiktok\.com|studio\.youtube\.com|youtube\.com|console\.anthropic\.com|platform\.claude\.com)\//.test(url)) {
      void shell.openExternal(url);
    }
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
  store = new Store(path.join(app.getPath("userData"), "stan.json"));
  loadKey();
  for (const id of AGENT_IDS) runners.set(id, new AgentRunner(AGENTS[id], host));
  registerIpc();
  createWindow();
});

app.on("before-quit", () => store?.flush());
app.on("window-all-closed", () => app.quit());
