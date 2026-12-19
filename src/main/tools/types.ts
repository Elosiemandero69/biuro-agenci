import type { z } from "zod";
import type { AgentId, Settings } from "../types";

export interface ToolContext {
  agent: AgentId;
  settings: Settings;
  /** Folder roboczy tego agenta (wewnątrz settings.workspaceDir). */
  agentDir: string;
  /** Wspólny folder do przekazywania plików między agentami. */
  sharedDir: string;
  addTask(title: string): string;
  completeTask(id: string, result: string): void;
}

export interface AgentTool<S extends z.ZodTypeAny = z.ZodTypeAny> {
  name: string;
  description: string;
  schema: S;
  /** JSON Schema przekazywany do API. */
  jsonSchema: Record<string, unknown>;
  /** true = wymaga zatwierdzenia przez Adriana przed wykonaniem. */
  needsApproval: boolean;
  /** Krótki opis wywołania pokazywany w panelu. */
  summarize(input: z.infer<S>): string;
  run(input: z.infer<S>, ctx: ToolContext): Promise<string>;
}

export function defineTool<S extends z.ZodTypeAny>(t: AgentTool<S>): AgentTool<S> {
  return t;
}
