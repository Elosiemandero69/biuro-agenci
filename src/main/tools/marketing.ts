import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { z } from "zod";
import { ensureDir } from "../paths";
import { defineTool, type AgentTool, type ToolContext } from "./types";

export interface Publication {
  id: string;
  platform: "tiktok" | "youtube";
  video: string;
  title: string;
  description: string;
  hashtags: string[];
  plannedAt?: string;
  status: "do_zatwierdzenia" | "zatwierdzone" | "opublikowane" | "odrzucone";
  createdAt: string;
}

export function publicationsFile(sharedDir: string): string {
  return path.join(ensureDir(path.join(sharedDir, "publikacje")), "publikacje.json");
}

export function loadPublications(sharedDir: string): Publication[] {
  const f = publicationsFile(sharedDir);
  return fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, "utf8")) as Publication[]) : [];
}

export function savePublications(sharedDir: string, list: Publication[]) {
  fs.writeFileSync(publicationsFile(sharedDir), JSON.stringify(list, null, 2), "utf8");
}

function listDir(ctx: ToolContext, sub: string): string[] {
  const dir = path.join(ctx.sharedDir, sub);
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
}

export const listReels = defineTool({
  name: "lista_rolek",
  description: "Pokazuje gotowe rolki od agenta Rolki (wspolne/rolki/) i opisy aktualizacji gier (wspolne/aktualizacje/).",
  schema: z.object({}),
  jsonSchema: { type: "object", properties: {}, required: [] },
  needsApproval: false,
  summarize: () => "Sprawdza gotowe rolki i aktualizacje",
  async run(_i, ctx) {
    const reels = listDir(ctx, "rolki");
    const updates = listDir(ctx, "aktualizacje");
    return `Rolki:\n${reels.join("\n") || "(brak)"}\n\nAktualizacje gier:\n${updates.join("\n") || "(brak)"}`;
  },
});

export const preparePublication = defineTool({
  name: "przygotuj_publikacje",
  description:
    "Przygotowuje publikację rolki na TikTok lub YouTube Shorts: tytuł, opis, hashtagi, planowana data. " +
    "Publikacja trafia do zakładki Publikacje w panelu i czeka na zatwierdzenie przez Adriana. Nic nie jest wysyłane do internetu.",
  schema: z.object({
    platform: z.enum(["tiktok", "youtube"]),
    video: z.string(),
    title: z.string().min(1).max(100),
    description: z.string().max(5000),
    hashtags: z.array(z.string()).max(30),
    plannedAt: z.string().optional(),
  }),
  jsonSchema: {
    type: "object",
    properties: {
      platform: { type: "string", enum: ["tiktok", "youtube"] },
      video: { type: "string", description: "Nazwa pliku z wspolne/rolki/." },
      title: { type: "string", description: "Tytuł (YouTube do 100 znaków)." },
      description: { type: "string" },
      hashtags: { type: "array", items: { type: "string" } },
      plannedAt: { type: "string", description: "Planowana data i godzina publikacji, np. 2026-12-20 18:00." },
    },
    required: ["platform", "video", "title", "description", "hashtags"],
  },
  needsApproval: false,
  summarize: (i) => `Przygotowuje publikację na ${i.platform}: ${i.title}`,
  async run(i, ctx) {
    const video = path.basename(i.video);
    if (!fs.existsSync(path.join(ctx.sharedDir, "rolki", video))) return `Nie ma rolki ${video} w wspolne/rolki/.`;
    const list = loadPublications(ctx.sharedDir);
    const pub: Publication = {
      id: randomUUID().slice(0, 8),
      ...i,
      video,
      hashtags: i.hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`)),
      status: "do_zatwierdzenia",
      createdAt: new Date().toISOString(),
    };
    list.push(pub);
    savePublications(ctx.sharedDir, list);
    return `Publikacja ${pub.id} czeka na zatwierdzenie w zakładce Publikacje.`;
  },
});

export const listPublications = defineTool({
  name: "lista_publikacji",
  description: "Pokazuje wszystkie przygotowane publikacje i ich status (kalendarz publikacji).",
  schema: z.object({}),
  jsonSchema: { type: "object", properties: {}, required: [] },
  needsApproval: false,
  summarize: () => "Sprawdza kalendarz publikacji",
  async run(_i, ctx) {
    const list = loadPublications(ctx.sharedDir);
    if (!list.length) return "Brak publikacji.";
    return list
      .map((p) => `${p.id} | ${p.platform} | ${p.status} | ${p.plannedAt ?? "bez daty"} | ${p.title} | ${p.video}`)
      .join("\n");
  },
});

export const marketingTools: AgentTool[] = [listReels, preparePublication, listPublications];
