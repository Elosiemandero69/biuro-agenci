import { z } from "zod";

/**
 * Format plików w folderze biura (domyślnie Dokumenty\BiuroAgentow).
 * Opis dla agentów: docs/format-stanu.md. Zmieniając schemat, zaktualizuj też tamten plik.
 *
 * Zasada: każdy plik ma jednego autora, więc nikt nikogo nie nadpisuje.
 *   agenci/<id>.json  pisze tylko dany agent (wątek w projekcie Claude)
 *   decyzje.json      pisze tylko panel (Twoje zatwierdzenia i odrzucenia)
 *   zlecenia.json     pisze tylko panel (zlecenia od klientów)
 *   polecenia.json    pisze tylko panel (wiadomości od Ciebie do agentów)
 */

const iso = z.string().min(10);

export const TaskSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  status: z.enum(["nowe", "w_toku", "gotowe", "blad"]),
  updatedAt: iso,
  result: z.string().optional(),
});

export const RequestSchema = z.object({
  id: z.string().min(1),
  /** "zgoda" = ogólna prośba o decyzję, "publikacja" = post na TikTok/YouTube. */
  kind: z.enum(["zgoda", "publikacja"]).default("zgoda"),
  title: z.string().min(1),
  details: z.string().default(""),
  createdAt: iso,
  // Pola publikacji:
  platform: z.enum(["tiktok", "youtube"]).optional(),
  /** Ścieżka pliku wideo względem folderu biura, np. wspolne/rolki/boss.mp4 */
  video: z.string().optional(),
  description: z.string().optional(),
  hashtags: z.array(z.string()).optional(),
  plannedAt: z.string().optional(),
});

export const LogSchema = z.object({ at: iso, text: z.string().min(1) });

export const AgentFileSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  icon: z.string().default("🤖"),
  role: z.string().default(""),
  status: z.enum(["bezczynny", "pracuje", "czeka", "blad"]).default("bezczynny"),
  statusText: z.string().default(""),
  updatedAt: iso,
  /** Link do wątku agenta w projekcie Claude. */
  threadUrl: z.string().url().optional(),
  tasks: z.array(TaskSchema).default([]),
  requests: z.array(RequestSchema).default([]),
  log: z.array(LogSchema).default([]),
});

export const DecisionSchema = z.object({
  decision: z.enum(["zatwierdzone", "odrzucone", "opublikowane"]),
  at: iso,
  note: z.string().optional(),
});
export const DecisionsFileSchema = z.record(z.string(), DecisionSchema);

export const OrderSchema = z.object({
  id: z.string(),
  client: z.string(),
  description: z.string(),
  agent: z.string().nullable(),
  status: z.enum(["nowe", "przyjete", "w_realizacji", "zakonczone", "anulowane"]),
  price: z.number().optional(),
  createdAt: iso,
});
export const OrdersFileSchema = z.array(OrderSchema);

export const CommandSchema = z.object({
  id: z.string(),
  agent: z.string(),
  text: z.string(),
  createdAt: iso,
});
export const CommandsFileSchema = z.array(CommandSchema);

export type Task = z.infer<typeof TaskSchema>;
export type AgentRequest = z.infer<typeof RequestSchema>;
export type AgentFile = z.infer<typeof AgentFileSchema>;
export type Decision = z.infer<typeof DecisionSchema>;
export type Decisions = z.infer<typeof DecisionsFileSchema>;
export type Order = z.infer<typeof OrderSchema>;
export type Command = z.infer<typeof CommandSchema>;

export interface Settings {
  officeDir: string;
  projectUrl: string;
}

/** Klucz decyzji: "<agent>/<id prośby>", żeby id z różnych agentów się nie myliły. */
export const decisionKey = (agent: string, requestId: string) => `${agent}/${requestId}`;

export interface OfficeSnapshot {
  officeDir: string;
  projectUrl: string;
  agents: AgentFile[];
  /** Pliki agentów, których nie da się odczytać (np. błąd w JSON). */
  problems: { file: string; error: string }[];
  decisions: Decisions;
  orders: Order[];
  commands: Command[];
}
