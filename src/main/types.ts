import type Anthropic from "@anthropic-ai/sdk";

export type AgentId = "gry" | "marketing" | "rolki";

export type AgentStatus = "bezczynny" | "pracuje" | "czeka" | "blad";

export type TaskStatus = "nowe" | "w_toku" | "gotowe" | "blad";

export interface Task {
  id: string;
  agent: AgentId;
  title: string;
  status: TaskStatus;
  createdAt: string;
  updatedAt: string;
  result?: string;
}

/** Zlecenie od klienta (moduł przygotowany pod przyszły sklep/firmę). */
export interface Order {
  id: string;
  client: string;
  description: string;
  agent: AgentId | null;
  status: "nowe" | "przyjete" | "w_realizacji" | "zakonczone" | "anulowane";
  price?: number;
  createdAt: string;
}

export interface Settings {
  /** Folder roboczy, w którym agenci trzymają pliki (nagrania, rolki, posty, gry). */
  workspaceDir: string;
  obsUrl: string;
  obsPassword: string;
  ffmpegPath: string;
  /** Folder projektu Roblox zsynchronizowanego ze Studio (np. przez Rojo). */
  robloxProjectDir: string;
  model: string;
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  /** Miesięczny limit wydatków w USD; 0 = bez limitu. */
  monthlyBudgetUsd: number;
}

export interface CostEntry {
  agent: AgentId;
  usd: number;
  inputTokens: number;
  outputTokens: number;
  at: string;
}

export interface AppState {
  tasks: Task[];
  orders: Order[];
  chats: Record<AgentId, Anthropic.Beta.BetaMessageParam[]>;
  costs: CostEntry[];
  settings: Settings;
}

export interface ApprovalRequest {
  id: string;
  agent: AgentId;
  tool: string;
  summary: string;
  input: unknown;
}

/** Zdarzenia wysyłane z procesu głównego do okna. */
export type UiEvent =
  | { type: "status"; agent: AgentId; status: AgentStatus }
  | { type: "text"; agent: AgentId; delta: string }
  | { type: "turn_end"; agent: AgentId }
  | { type: "tool"; agent: AgentId; tool: string; summary: string }
  | { type: "approval"; request: ApprovalRequest }
  | { type: "error"; agent: AgentId; message: string }
  | { type: "state"; state: PublicState };

export type PublicState = Omit<AppState, "chats" | "settings"> & {
  settings: Omit<Settings, "obsPassword"> & { hasObsPassword: boolean };
  hasApiKey: boolean;
};
