import fs from "fs";
import path from "path";
import { z } from "zod";
import { confine, ensureDir } from "../paths";
import { defineTool, type AgentTool, type ToolContext } from "./types";

function projectRoot(ctx: ToolContext): string {
  const dir = ctx.settings.robloxProjectDir;
  if (!dir) throw new Error("Nie ustawiono folderu projektu Roblox. Wpisz go w Ustawieniach panelu.");
  return dir;
}

const SKIP = new Set(["node_modules", ".git", "Packages", "DevPackages"]);

function walk(dir: string, base: string, out: string[], limit = 2000) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (out.length >= limit) return;
    if (SKIP.has(e.name)) continue;
    const full = path.join(dir, e.name);
    const rel = path.relative(base, full).replace(/\\/g, "/");
    if (e.isDirectory()) walk(full, base, out, limit);
    else out.push(rel);
  }
}

export const gameList = defineTool({
  name: "gra_lista_plikow",
  description: "Wyświetla wszystkie pliki projektu Roblox (skrypty .luau/.lua, pliki Rojo).",
  schema: z.object({}),
  jsonSchema: { type: "object", properties: {}, required: [] },
  needsApproval: false,
  summarize: () => "Przegląda pliki gry",
  async run(_i, ctx) {
    const root = projectRoot(ctx);
    if (!fs.existsSync(root)) return "Folder projektu nie istnieje. Możesz go utworzyć narzędziem gra_nowy_projekt.";
    const files: string[] = [];
    walk(root, root, files);
    return files.length ? files.join("\n") : "Projekt jest pusty.";
  },
});

export const gameRead = defineTool({
  name: "gra_czytaj",
  description: "Czyta plik z projektu Roblox.",
  schema: z.object({ path: z.string() }),
  jsonSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
  needsApproval: false,
  summarize: (i) => `Czyta ${i.path}`,
  async run(i, ctx) {
    const file = confine(projectRoot(ctx), i.path);
    return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "Plik nie istnieje.";
  },
});

export const gameWrite = defineTool({
  name: "gra_zapisz",
  description:
    "Zapisuje (tworzy lub nadpisuje) plik w projekcie Roblox. Rojo od razu synchronizuje go z otwartym Roblox Studio. " +
    "Skrypty serwera: *.server.luau, klienta: *.client.luau, moduły: *.luau.",
  schema: z.object({ path: z.string(), contents: z.string() }),
  jsonSchema: {
    type: "object",
    properties: { path: { type: "string" }, contents: { type: "string", description: "Pełna treść pliku." } },
    required: ["path", "contents"],
  },
  needsApproval: true,
  summarize: (i) => `Zapisuje w grze: ${i.path} (${i.contents.split("\n").length} linii)`,
  async run(i, ctx) {
    const file = confine(projectRoot(ctx), i.path);
    ensureDir(path.dirname(file));
    fs.writeFileSync(file, i.contents, "utf8");
    return `Zapisano ${i.path}.`;
  },
});

export const gameSearch = defineTool({
  name: "gra_szukaj",
  description: "Szuka tekstu we wszystkich skryptach projektu Roblox. Zwraca pasujące linie.",
  schema: z.object({ query: z.string().min(1) }),
  jsonSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
  needsApproval: false,
  summarize: (i) => `Szuka w grze: ${i.query}`,
  async run(i, ctx) {
    const root = projectRoot(ctx);
    const files: string[] = [];
    walk(root, root, files);
    const hits: string[] = [];
    const q = i.query.toLowerCase();
    for (const rel of files.filter((f) => /\.(luau|lua|json|md)$/.test(f))) {
      const lines = fs.readFileSync(path.join(root, rel), "utf8").split("\n");
      lines.forEach((l, n) => {
        if (hits.length < 200 && l.toLowerCase().includes(q)) hits.push(`${rel}:${n + 1}: ${l.trim()}`);
      });
    }
    return hits.length ? hits.join("\n") : "Brak wyników.";
  },
});

export const gameChangelog = defineTool({
  name: "gra_dziennik_zmian",
  description: "Dopisuje wpis do CHANGELOG.md projektu (lista zmian w aktualizacji, gotowa też dla marketingu).",
  schema: z.object({ version: z.string(), changes: z.array(z.string()).min(1) }),
  jsonSchema: {
    type: "object",
    properties: {
      version: { type: "string", description: "Np. 1.3.0 albo nazwa aktualizacji." },
      changes: { type: "array", items: { type: "string" }, description: "Lista zmian zrozumiała dla graczy." },
    },
    required: ["version", "changes"],
  },
  needsApproval: false,
  summarize: (i) => `Dziennik zmian: ${i.version}`,
  async run(i, ctx) {
    const root = projectRoot(ctx);
    const file = path.join(root, "CHANGELOG.md");
    const entry = `## ${i.version} (${new Date().toISOString().slice(0, 10)})\n${i.changes.map((c) => `- ${c}`).join("\n")}\n\n`;
    const old = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "# Dziennik zmian\n\n";
    const [head, ...rest] = old.split("\n\n");
    fs.writeFileSync(file, `${head}\n\n${entry}${rest.join("\n\n")}`, "utf8");
    // Kopia dla marketingu.
    const shared = ensureDir(path.join(ctx.sharedDir, "aktualizacje"));
    fs.writeFileSync(path.join(shared, `${i.version.replace(/[^\w.-]/g, "_")}.md`), entry, "utf8");
    return "Wpis dodany do CHANGELOG.md i do wspolne/aktualizacje/.";
  },
});

export const gameNewProject = defineTool({
  name: "gra_nowy_projekt",
  description: "Tworzy szkielet projektu Rojo (default.project.json i foldery src/server, src/client, src/shared) w folderze projektu.",
  schema: z.object({ name: z.string().min(1) }),
  jsonSchema: { type: "object", properties: { name: { type: "string", description: "Nazwa gry." } }, required: ["name"] },
  needsApproval: true,
  summarize: (i) => `Tworzy nowy projekt gry: ${i.name}`,
  async run(i, ctx) {
    const root = ensureDir(projectRoot(ctx));
    const pj = path.join(root, "default.project.json");
    if (fs.existsSync(pj)) return "Projekt już istnieje (jest default.project.json). Niczego nie nadpisałem.";
    for (const d of ["src/server", "src/client", "src/shared"]) ensureDir(path.join(root, d));
    fs.writeFileSync(
      pj,
      JSON.stringify(
        {
          name: i.name,
          tree: {
            $className: "DataModel",
            ReplicatedStorage: { Shared: { $path: "src/shared" } },
            ServerScriptService: { Server: { $path: "src/server" } },
            StarterPlayer: { StarterPlayerScripts: { Client: { $path: "src/client" } } },
          },
        },
        null,
        2,
      ),
    );
    fs.writeFileSync(path.join(root, "src/server/main.server.luau"), `print("${i.name}: serwer wystartował")\n`);
    return "Utworzono projekt. W Roblox Studio połącz wtyczkę Rojo z `rojo serve` w tym folderze.";
  },
});

export const gryTools: AgentTool[] = [gameList, gameRead, gameWrite, gameSearch, gameChangelog, gameNewProject];
