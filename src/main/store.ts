import fs from "fs";
import path from "path";
import os from "os";
import type { AppState, Settings } from "./types";

export function defaultSettings(): Settings {
  return {
    workspaceDir: path.join(os.homedir(), "Documents", "BiuroAgentow"),
    obsUrl: "ws://127.0.0.1:4455",
    obsPassword: "",
    ffmpegPath: "ffmpeg",
    robloxProjectDir: "",
    model: "claude-opus-5-5",
    effort: "medium",
    monthlyBudgetUsd: 20,
  };
}

export function emptyState(): AppState {
  return {
    tasks: [],
    orders: [],
    chats: { gry: [], marketing: [], rolki: [] },
    costs: [],
    settings: defaultSettings(),
  };
}

export class Store {
  state: AppState;
  private timer: NodeJS.Timeout | null = null;

  constructor(private file: string) {
    this.state = this.load();
  }

  private load(): AppState {
    const base = emptyState();
    if (!fs.existsSync(this.file)) return base;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, "utf8")) as Partial<AppState>;
      return {
        ...base,
        ...raw,
        chats: { ...base.chats, ...(raw.chats ?? {}) },
        settings: { ...base.settings, ...(raw.settings ?? {}) },
      };
    } catch {
      // Uszkodzony plik: zachowaj kopię i zacznij od nowa.
      fs.copyFileSync(this.file, this.file + ".uszkodzony-" + Date.now());
      return base;
    }
  }

  /** Zapis z opóźnieniem, żeby nie pisać na dysk przy każdym fragmencie odpowiedzi. */
  save() {
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush(), 300);
  }

  flush() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(this.state), "utf8");
    fs.renameSync(tmp, this.file);
  }
}
