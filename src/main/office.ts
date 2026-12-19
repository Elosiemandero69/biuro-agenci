import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import type { z } from "zod";
import {
  AgentFileSchema,
  CommandsFileSchema,
  DecisionsFileSchema,
  OrdersFileSchema,
  decisionKey,
  type AgentFile,
  type Command,
  type Decision,
  type Decisions,
  type OfficeSnapshot,
  type Order,
} from "./types";

/** Trzej startowi agenci. Panel tworzy ich pliki tylko wtedy, gdy jeszcze nie istnieją. */
export const DEFAULT_AGENTS: Pick<AgentFile, "id" | "name" | "icon" | "role">[] = [
  { id: "gry", name: "Gry", icon: "🎮", role: "Aktualizacje gier i nowe gry w Roblox" },
  { id: "marketing", name: "Marketing", icon: "📣", role: "Marketing i reklama na TikTok i YouTube" },
  { id: "rolki", name: "Rolki", icon: "🎬", role: "Nagrywanie (OBS) i montaż rolek" },
];

function writeJsonAtomic(file: string, data: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmp, file);
}

function readJson<S extends z.ZodTypeAny>(file: string, schema: S, fallback: z.infer<S>): z.infer<S> {
  if (!fs.existsSync(file)) return fallback;
  const raw = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""); // BOM z Notatnika
  const parsed = schema.safeParse(JSON.parse(raw));
  if (!parsed.success) throw new Error(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  return parsed.data;
}

export class Office {
  constructor(
    public dir: string,
    public projectUrl = "",
  ) {}

  private p(...parts: string[]) {
    return path.join(this.dir, ...parts);
  }

  /** Tworzy strukturę folderów i pliki startowe agentów, jeśli ich brakuje. */
  init() {
    for (const d of ["agenci", "wspolne/rolki", "wspolne/aktualizacje"]) fs.mkdirSync(this.p(d), { recursive: true });
    for (const a of DEFAULT_AGENTS) {
      const f = this.p("agenci", `${a.id}.json`);
      if (!fs.existsSync(f)) {
        writeJsonAtomic(f, {
          ...a,
          status: "bezczynny",
          statusText: "Czeka na pierwsze zadanie w projekcie Claude.",
          updatedAt: new Date().toISOString(),
          tasks: [],
          requests: [],
          log: [],
        });
      }
    }
  }

  snapshot(): OfficeSnapshot {
    const agents: AgentFile[] = [];
    const problems: OfficeSnapshot["problems"] = [];
    const agentDir = this.p("agenci");
    if (fs.existsSync(agentDir)) {
      for (const name of fs.readdirSync(agentDir).filter((f) => f.endsWith(".json")).sort()) {
        try {
          agents.push(readJson(path.join(agentDir, name), AgentFileSchema, undefined as never));
        } catch (e) {
          problems.push({ file: `agenci/${name}`, error: (e as Error).message });
        }
      }
    }
    const order = DEFAULT_AGENTS.map((a) => a.id);
    const rank = (id: string) => (order.indexOf(id) === -1 ? 99 : order.indexOf(id));
    agents.sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));

    const safe = <T>(file: string, fn: () => T, fallback: T): T => {
      try {
        return fn();
      } catch (e) {
        problems.push({ file, error: (e as Error).message });
        return fallback;
      }
    };
    return {
      officeDir: this.dir,
      projectUrl: this.projectUrl,
      agents,
      problems,
      decisions: safe("decyzje.json", () => this.decisions(), {}),
      orders: safe("zlecenia.json", () => this.orders(), []),
      commands: safe("polecenia.json", () => this.commands(), []),
    };
  }

  decisions(): Decisions {
    return readJson(this.p("decyzje.json"), DecisionsFileSchema, {});
  }

  decide(agent: string, requestId: string, decision: Decision["decision"], note?: string) {
    const all = this.decisions();
    all[decisionKey(agent, requestId)] = { decision, at: new Date().toISOString(), ...(note ? { note } : {}) };
    writeJsonAtomic(this.p("decyzje.json"), all);
  }

  orders(): Order[] {
    return readJson(this.p("zlecenia.json"), OrdersFileSchema, []);
  }

  addOrder(o: Pick<Order, "client" | "description" | "agent" | "price">): Order {
    const order: Order = { ...o, id: randomUUID().slice(0, 8), status: "nowe", createdAt: new Date().toISOString() };
    writeJsonAtomic(this.p("zlecenia.json"), [...this.orders(), order]);
    return order;
  }

  updateOrder(id: string, status: Order["status"]) {
    const list = this.orders();
    const o = list.find((x) => x.id === id);
    if (!o) throw new Error(`Nie ma zlecenia ${id}.`);
    o.status = status;
    writeJsonAtomic(this.p("zlecenia.json"), list);
  }

  commands(): Command[] {
    return readJson(this.p("polecenia.json"), CommandsFileSchema, []);
  }

  addCommand(agent: string, text: string): Command {
    const c: Command = { id: randomUUID().slice(0, 8), agent, text, createdAt: new Date().toISOString() };
    writeJsonAtomic(this.p("polecenia.json"), [...this.commands(), c]);
    return c;
  }

  removeCommand(id: string) {
    writeJsonAtomic(
      this.p("polecenia.json"),
      this.commands().filter((c) => c.id !== id),
    );
  }

  /** Obserwuje folder i woła `onChange` (z opóźnieniem, żeby zebrać serię zapisów). Zwraca funkcję zatrzymującą. */
  watch(onChange: () => void, pollMs = 5000): () => void {
    let timer: NodeJS.Timeout | null = null;
    const fire = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(onChange, 250);
    };
    let watcher: fs.FSWatcher | null = null;
    try {
      watcher = fs.watch(this.dir, { recursive: true }, (_ev, file) => {
        if (file && String(file).endsWith(".tmp")) return;
        fire();
      });
    } catch {
      watcher = null; // np. dysk sieciowy: zostaje odpytywanie
    }
    // Zapasowo odpytuj co kilka sekund (zmiany z synchronizacji w chmurze nie zawsze wywołują zdarzenia).
    const poll = setInterval(onChange, pollMs);
    return () => {
      watcher?.close();
      clearInterval(poll);
      if (timer) clearTimeout(timer);
    };
  }
}
