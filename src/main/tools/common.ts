import fs from "fs";
import path from "path";
import { z } from "zod";
import { confine, ensureDir } from "../paths";
import { defineTool, type AgentTool, type ToolContext } from "./types";

/** Rozwiązuje ścieżkę: "wspolne/..." trafia do folderu wspólnego, reszta do folderu agenta. */
export function resolveWorkspacePath(ctx: ToolContext, p: string): string {
  const norm = p.replace(/\\/g, "/");
  if (norm === "wspolne" || norm.startsWith("wspolne/")) {
    return confine(ctx.sharedDir, norm.slice("wspolne".length).replace(/^\//, "") || ".");
  }
  return confine(ctx.agentDir, p);
}

const pathProp = {
  type: "string",
  description:
    "Ścieżka względna w Twoim folderze roboczym. Prefiks 'wspolne/' oznacza folder wspólny dla wszystkich agentów.",
};

export const listFiles = defineTool({
  name: "lista_plikow",
  description: "Wyświetla pliki i foldery w folderze roboczym (lub w 'wspolne/').",
  schema: z.object({ path: z.string().default(".") }),
  jsonSchema: { type: "object", properties: { path: pathProp }, required: [] },
  needsApproval: false,
  summarize: (i) => `Przegląda folder ${i.path}`,
  async run(i, ctx) {
    const dir = resolveWorkspacePath(ctx, i.path);
    if (!fs.existsSync(dir)) return "Folder nie istnieje.";
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    if (entries.length === 0) return "Folder jest pusty.";
    return entries
      .map((e) => {
        if (e.isDirectory()) return `[folder] ${e.name}`;
        const size = fs.statSync(path.join(dir, e.name)).size;
        return `${e.name} (${Math.round(size / 1024)} KB)`;
      })
      .join("\n");
  },
});

export const readFile = defineTool({
  name: "czytaj_plik",
  description: "Czyta plik tekstowy z folderu roboczego.",
  schema: z.object({ path: z.string() }),
  jsonSchema: { type: "object", properties: { path: pathProp }, required: ["path"] },
  needsApproval: false,
  summarize: (i) => `Czyta ${i.path}`,
  async run(i, ctx) {
    const file = resolveWorkspacePath(ctx, i.path);
    if (!fs.existsSync(file)) return "Plik nie istnieje.";
    const text = fs.readFileSync(file, "utf8");
    return text.length > 200_000 ? text.slice(0, 200_000) + "\n[...plik obcięty, jest za duży...]" : text;
  },
});

export const writeFile = defineTool({
  name: "zapisz_plik",
  description:
    "Zapisuje plik tekstowy w folderze roboczym (tworzy foldery po drodze). Nadpisuje istniejący plik.",
  schema: z.object({ path: z.string(), contents: z.string() }),
  jsonSchema: {
    type: "object",
    properties: { path: pathProp, contents: { type: "string", description: "Pełna treść pliku." } },
    required: ["path", "contents"],
  },
  needsApproval: false,
  summarize: (i) => `Zapisuje ${i.path}`,
  async run(i, ctx) {
    const file = resolveWorkspacePath(ctx, i.path);
    ensureDir(path.dirname(file));
    fs.writeFileSync(file, i.contents, "utf8");
    return `Zapisano ${i.path} (${i.contents.length} znaków).`;
  },
});

export const addTask = defineTool({
  name: "dodaj_zadanie",
  description:
    "Dodaje zadanie do Twojej listy w panelu, żeby Adrian widział, nad czym pracujesz. Zwraca id zadania.",
  schema: z.object({ title: z.string().min(1) }),
  jsonSchema: {
    type: "object",
    properties: { title: { type: "string", description: "Krótki tytuł zadania po polsku." } },
    required: ["title"],
  },
  needsApproval: false,
  summarize: (i) => `Dodaje zadanie: ${i.title}`,
  async run(i, ctx) {
    return `Dodano zadanie o id ${ctx.addTask(i.title)}.`;
  },
});

export const completeTask = defineTool({
  name: "zakoncz_zadanie",
  description: "Oznacza zadanie z listy jako gotowe i zapisuje krótki wynik.",
  schema: z.object({ id: z.string(), result: z.string() }),
  jsonSchema: {
    type: "object",
    properties: {
      id: { type: "string" },
      result: { type: "string", description: "Jedno-dwa zdania: co zostało zrobione i gdzie jest wynik." },
    },
    required: ["id", "result"],
  },
  needsApproval: false,
  summarize: (i) => `Kończy zadanie ${i.id}`,
  async run(i, ctx) {
    ctx.completeTask(i.id, i.result);
    return "Zadanie oznaczone jako gotowe.";
  },
});

export const commonTools: AgentTool[] = [listFiles, readFile, writeFile, addTask, completeTask];
