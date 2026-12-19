import fs from "fs";
import path from "path";
import { z } from "zod";
import { OBSWebSocket } from "obs-websocket-js";
import { ensureDir } from "../paths";
import { resolveWorkspacePath } from "./common";
import { buildReelArgs, runFfmpeg } from "./ffmpeg";
import { defineTool, type AgentTool, type ToolContext } from "./types";

const VIDEO_EXT = new Set([".mp4", ".mkv", ".mov", ".flv", ".webm"]);

async function withObs<T>(ctx: ToolContext, fn: (obs: OBSWebSocket) => Promise<T>): Promise<T> {
  const obs = new OBSWebSocket();
  try {
    await obs.connect(ctx.settings.obsUrl || "ws://127.0.0.1:4455", ctx.settings.obsPassword || undefined);
  } catch (e) {
    throw new Error(
      "Nie mogę połączyć się z OBS. Włącz OBS i w menu Narzędzia > Ustawienia serwera WebSocket zaznacz „Włącz serwer”, " +
        "a adres i hasło wpisz w Ustawieniach panelu. Szczegóły: " +
        (e as Error).message,
    );
  }
  try {
    return await fn(obs);
  } finally {
    await obs.disconnect().catch(() => undefined);
  }
}

export const obsStatus = defineTool({
  name: "obs_status",
  description: "Sprawdza, czy OBS nagrywa, jaka scena jest aktywna i jakie sceny są dostępne.",
  schema: z.object({}),
  jsonSchema: { type: "object", properties: {}, required: [] },
  needsApproval: false,
  summarize: () => "Sprawdza stan OBS",
  async run(_i, ctx) {
    return withObs(ctx, async (obs) => {
      const rec = await obs.call("GetRecordStatus");
      const scenes = await obs.call("GetSceneList");
      const dir = await obs.call("GetRecordDirectory");
      return JSON.stringify(
        {
          nagrywa: rec.outputActive,
          czas: rec.outputTimecode,
          aktywna_scena: scenes.currentProgramSceneName,
          sceny: scenes.scenes.map((s) => s.sceneName),
          folder_nagran: dir.recordDirectory,
        },
        null,
        2,
      );
    });
  },
});

export const obsStart = defineTool({
  name: "obs_start_nagrywania",
  description: "Przełącza (opcjonalnie) scenę i zaczyna nagrywanie w OBS.",
  schema: z.object({ scene: z.string().optional() }),
  jsonSchema: {
    type: "object",
    properties: { scene: { type: "string", description: "Nazwa sceny OBS (opcjonalnie)." } },
    required: [],
  },
  needsApproval: true,
  summarize: (i) => `Start nagrywania w OBS${i.scene ? ` (scena: ${i.scene})` : ""}`,
  async run(i, ctx) {
    return withObs(ctx, async (obs) => {
      if (i.scene) await obs.call("SetCurrentProgramScene", { sceneName: i.scene });
      await obs.call("StartRecord");
      return "Nagrywanie rozpoczęte.";
    });
  },
});

export const obsStop = defineTool({
  name: "obs_stop_nagrywania",
  description: "Zatrzymuje nagrywanie w OBS i zwraca ścieżkę zapisanego pliku.",
  schema: z.object({}),
  jsonSchema: { type: "object", properties: {}, required: [] },
  needsApproval: false,
  summarize: () => "Stop nagrywania w OBS",
  async run(_i, ctx) {
    return withObs(ctx, async (obs) => {
      const r = await obs.call("StopRecord");
      return `Nagranie zapisane: ${path.basename(r.outputPath)}. Użyj importuj_nagranie, żeby je przenieść do folderu roboczego.`;
    });
  },
});

export const importRecording = defineTool({
  name: "importuj_nagranie",
  description:
    "Kopiuje nagranie z folderu nagrań OBS do folderu roboczego 'nagrania/'. Bez nazwy pliku bierze najnowsze nagranie.",
  schema: z.object({ fileName: z.string().optional() }),
  jsonSchema: {
    type: "object",
    properties: { fileName: { type: "string", description: "Nazwa pliku w folderze nagrań OBS (opcjonalnie)." } },
    required: [],
  },
  needsApproval: false,
  summarize: (i) => `Importuje nagranie ${i.fileName ?? "(najnowsze)"}`,
  async run(i, ctx) {
    const recordDir = await withObs(ctx, async (obs) => (await obs.call("GetRecordDirectory")).recordDirectory);
    const files = fs
      .readdirSync(recordDir)
      .filter((f) => VIDEO_EXT.has(path.extname(f).toLowerCase()))
      .map((f) => ({ f, t: fs.statSync(path.join(recordDir, f)).mtimeMs }))
      .sort((a, b) => b.t - a.t);
    if (files.length === 0) return "W folderze nagrań OBS nie ma żadnych filmów.";
    const name = i.fileName ? path.basename(i.fileName) : files[0].f;
    if (!files.some((x) => x.f === name)) return `Nie ma nagrania ${name}. Dostępne: ${files.slice(0, 10).map((x) => x.f).join(", ")}`;
    const dest = path.join(ensureDir(path.join(ctx.agentDir, "nagrania")), name);
    fs.copyFileSync(path.join(recordDir, name), dest);
    return `Skopiowano do nagrania/${name}.`;
  },
});

export const videoInfo = defineTool({
  name: "info_o_filmie",
  description: "Podaje długość, rozdzielczość i informacje o ścieżkach filmu z folderu roboczego.",
  schema: z.object({ path: z.string() }),
  jsonSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
  needsApproval: false,
  summarize: (i) => `Sprawdza film ${i.path}`,
  async run(i, ctx) {
    const file = resolveWorkspacePath(ctx, i.path);
    if (!fs.existsSync(file)) return "Plik nie istnieje.";
    // ffmpeg -i bez wyjścia kończy się kodem 1, ale wypisuje informacje o pliku.
    const out = await runFfmpeg(ctx.settings.ffmpegPath, ["-hide_banner", "-i", file]).catch((e: Error) => e.message);
    const lines = out.split("\n").filter((l) => /Duration|Stream/.test(l));
    return lines.join("\n") || out.slice(-800);
  },
});

export const makeReel = defineTool({
  name: "zmontuj_rolke",
  description:
    "Montuje pionową rolkę 1080x1920 (TikTok/Shorts) z fragmentu nagrania: przycięcie, kadr 9:16, opcjonalnie napisy (.srt) i muzyka. " +
    "Gotowa rolka trafia do 'wspolne/rolki/', skąd bierze ją agent Marketing.",
  schema: z.object({
    input: z.string(),
    outputName: z.string().regex(/^[\w\-. ]+\.mp4$/i, "Nazwa pliku musi kończyć się na .mp4"),
    start: z.number().min(0),
    duration: z.number().min(1).max(180),
    mode: z.enum(["crop", "fit"]).default("fit"),
    subtitles: z.string().optional(),
    music: z.string().optional(),
    musicVolume: z.number().min(0).max(1).optional(),
  }),
  jsonSchema: {
    type: "object",
    properties: {
      input: { type: "string", description: "Ścieżka nagrania w folderze roboczym, np. nagrania/gra.mp4" },
      outputName: { type: "string", description: "Nazwa gotowej rolki, np. rolka-boss-fight.mp4" },
      start: { type: "number", description: "Początek fragmentu w sekundach." },
      duration: { type: "number", description: "Długość w sekundach (1-180)." },
      mode: { type: "string", enum: ["crop", "fit"], description: "crop = środek kadru, fit = cały kadr na rozmytym tle." },
      subtitles: { type: "string", description: "Ścieżka pliku .srt (czasy liczone od początku fragmentu)." },
      music: { type: "string", description: "Ścieżka pliku z muzyką w folderze roboczym." },
      musicVolume: { type: "number", description: "Głośność muzyki 0-1, domyślnie 0.3." },
    },
    required: ["input", "outputName", "start", "duration"],
  },
  needsApproval: false,
  summarize: (i) => `Montuje rolkę ${i.outputName} (${i.duration}s od ${i.start}s)`,
  async run(i, ctx) {
    const input = resolveWorkspacePath(ctx, i.input);
    if (!fs.existsSync(input)) return `Nie ma pliku ${i.input}.`;
    const subtitlesFile = i.subtitles ? resolveWorkspacePath(ctx, i.subtitles) : undefined;
    const musicFile = i.music ? resolveWorkspacePath(ctx, i.music) : undefined;
    for (const f of [subtitlesFile, musicFile]) if (f && !fs.existsSync(f)) return `Nie ma pliku ${f}.`;
    const outDir = ensureDir(path.join(ctx.sharedDir, "rolki"));
    const output = path.join(outDir, path.basename(i.outputName));
    await runFfmpeg(
      ctx.settings.ffmpegPath,
      buildReelArgs({ ...i, input, output, subtitlesFile, musicFile }),
    );
    return `Gotowe: wspolne/rolki/${path.basename(output)}`;
  },
});

export const rolkiTools: AgentTool[] = [obsStatus, obsStart, obsStop, importRecording, videoInfo, makeReel];
