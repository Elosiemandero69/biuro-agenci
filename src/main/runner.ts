import Anthropic from "@anthropic-ai/sdk";
import { randomUUID } from "crypto";
import type { AgentDef } from "./agents";
import { usageCostUsd } from "./cost";
import type { AgentId, ApprovalRequest, Settings, UiEvent } from "./types";
import type { AgentTool, ToolContext } from "./tools/types";

type Msg = Anthropic.Beta.BetaMessageParam;

export interface RunnerHost {
  client(): Anthropic;
  settings(): Settings;
  emit(e: UiEvent): void;
  requestApproval(req: ApprovalRequest): Promise<boolean>;
  getMessages(agent: AgentId): Msg[];
  /** Zapisuje historię (tylko dopisywanie, nigdy edycja wcześniejszych wiadomości). */
  saveMessages(agent: AgentId, messages: Msg[]): void;
  recordCost(agent: AgentId, usd: number, usage: Anthropic.Beta.BetaUsage): void;
  /** Zwraca komunikat, jeśli miesięczny limit wydatków został przekroczony. */
  budgetExceeded(): string | null;
  toolContext(agent: AgentId): ToolContext;
}

const MAX_STEPS = 40;
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-sonnet-5-5"]);

export function toApiTool(t: AgentTool): Anthropic.Beta.BetaTool {
  return {
    name: t.name,
    description: t.description + (t.needsApproval ? " (Wymaga zatwierdzenia przez Adriana.)" : ""),
    input_schema: t.jsonSchema as Anthropic.Beta.BetaTool.InputSchema,
    eager_input_streaming: true,
  };
}

/** Wykonuje jedno wywołanie narzędzia: walidacja, zatwierdzenie, uruchomienie. */
export async function executeToolCall(
  agent: AgentDef,
  block: Anthropic.Beta.BetaToolUseBlock,
  host: Pick<RunnerHost, "emit" | "requestApproval" | "toolContext">,
): Promise<Anthropic.Beta.BetaToolResultBlockParam> {
  const tool = agent.tools.find((t) => t.name === block.name);
  const fail = (content: string): Anthropic.Beta.BetaToolResultBlockParam => ({
    type: "tool_result",
    tool_use_id: block.id,
    is_error: true,
    content,
  });
  if (!tool) return fail(`Nieznane narzędzie: ${block.name}`);

  const parsed = tool.schema.safeParse(block.input);
  if (!parsed.success) {
    return fail(`Niepoprawne dane wejściowe: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  }
  const summary = tool.summarize(parsed.data);
  host.emit({ type: "tool", agent: agent.id, tool: tool.name, summary });

  if (tool.needsApproval) {
    host.emit({ type: "status", agent: agent.id, status: "czeka" });
    const ok = await host.requestApproval({ id: randomUUID(), agent: agent.id, tool: tool.name, summary, input: parsed.data });
    host.emit({ type: "status", agent: agent.id, status: "pracuje" });
    if (!ok) return fail("Adrian odrzucił to działanie. Nie powtarzaj go; zapytaj, co zmienić.");
  }

  try {
    const out = await tool.run(parsed.data, host.toolContext(agent.id));
    return { type: "tool_result", tool_use_id: block.id, content: out };
  } catch (e) {
    return fail((e as Error).message);
  }
}

export class AgentRunner {
  private busy = false;
  private stream: { abort(): void } | null = null;
  private stopped = false;

  constructor(
    private agent: AgentDef,
    private host: RunnerHost,
  ) {}

  isBusy() {
    return this.busy;
  }

  stop() {
    this.stopped = true;
    this.stream?.abort();
  }

  async send(text: string): Promise<void> {
    if (this.busy) throw new Error("Agent jeszcze pracuje. Poczekaj albo go zatrzymaj.");
    this.busy = true;
    this.stopped = false;
    const id = this.agent.id;
    const messages = [...this.host.getMessages(id)];
    messages.push({ role: "user", content: text });
    this.host.saveMessages(id, messages);
    this.host.emit({ type: "status", agent: id, status: "pracuje" });

    try {
      await this.loop(messages);
      this.host.emit({ type: "status", agent: id, status: "bezczynny" });
    } catch (e) {
      this.host.emit({ type: "error", agent: id, message: describeError(e) });
      this.host.emit({ type: "status", agent: id, status: "blad" });
    } finally {
      this.host.emit({ type: "turn_end", agent: id });
      this.busy = false;
      this.stream = null;
    }
  }

  private async loop(messages: Msg[]) {
    const id = this.agent.id;
    const settings = this.host.settings();
    const tools: Anthropic.Beta.BetaToolUnion[] = this.agent.tools.map(toApiTool);
    if (this.agent.webSearch) tools.push({ type: "web_search_20260318", name: "web_search", max_uses: 5 });
    let parseRetries = 0;

    for (let step = 0; step < MAX_STEPS; step++) {
      if (this.stopped) return;
      const over = this.host.budgetExceeded();
      if (over) throw new Error(over);

      const stream = this.host.client().beta.messages.stream({
        model: settings.model,
        max_tokens: 64000,
        // Zapasowy model, gdy główny odmówi (dostępne dla Opus 5.5 i Sonnet 5.5).
        ...(FALLBACK_MODELS.has(settings.model)
          ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
          : {}),
        output_config: { effort: settings.effort },
        cache_control: { type: "ephemeral" },
        system: this.agent.system,
        tools,
        messages,
      });
      this.stream = stream;
      stream.on("text", (delta) => this.host.emit({ type: "text", agent: id, delta }));

      let message: Anthropic.Beta.BetaMessage;
      try {
        message = await stream.finalMessage();
        parseRetries = 0;
      } catch (err) {
        if (this.stopped) return;
        if (err instanceof Anthropic.APIError || parseRetries++ >= 2) throw err;
        continue; // nieczytelne dane narzędzia albo zerwane połączenie: ponów ten krok
      }

      this.host.recordCost(id, usageCostUsd(message.model, message.usage), message.usage);

      if (message.stop_reason === "refusal") {
        throw new Error("Model odmówił wykonania tej prośby. Spróbuj ją inaczej sformułować.");
      }

      messages.push({ role: "assistant", content: message.content });
      this.host.saveMessages(id, messages);

      if (message.stop_reason === "pause_turn") continue;
      const toolUses = message.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
      if (toolUses.length === 0) return;
      if (message.stop_reason === "max_tokens") {
        throw new Error("Odpowiedź była za długa i została ucięta. Poproś agenta o mniejszy krok.");
      }

      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const block of toolUses) {
        if (this.stopped) {
          results.push({ type: "tool_result", tool_use_id: block.id, is_error: true, content: "Zatrzymane przez Adriana." });
          continue;
        }
        results.push(await executeToolCall(this.agent, block, this.host));
      }
      messages.push({ role: "user", content: results });
      this.host.saveMessages(id, messages);
    }
    throw new Error(`Agent wykonał ${MAX_STEPS} kroków bez końca. Zatrzymałem go, żeby nie zużywał pieniędzy.`);
  }
}

export function describeError(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return "Klucz API jest nieprawidłowy. Wpisz go ponownie w Ustawieniach.";
  if (e instanceof Anthropic.PermissionDeniedError) return "Ten klucz API nie ma dostępu do wybranego modelu.";
  if (e instanceof Anthropic.RateLimitError) return "Za dużo zapytań naraz. Spróbuj za chwilę.";
  if (e instanceof Anthropic.BadRequestError) return `Błędne zapytanie do API: ${e.message}`;
  if (e instanceof Anthropic.APIConnectionError) return "Brak połączenia z API. Sprawdź internet.";
  if (e instanceof Anthropic.APIError) return `Błąd API (${e.status}): ${e.message}`;
  return (e as Error)?.message ?? String(e);
}

/** Zamienia historię API na listę wiadomości do wyświetlenia w czacie. */
export function chatView(messages: Msg[]): { role: "user" | "assistant" | "tool"; text: string }[] {
  const out: { role: "user" | "assistant" | "tool"; text: string }[] = [];
  for (const m of messages) {
    if (m.role === "system" || !m.content) continue;
    if (typeof m.content === "string") {
      out.push({ role: m.role, text: m.content });
      continue;
    }
    for (const b of m.content) {
      if (b.type === "text" && b.text.trim()) out.push({ role: m.role, text: b.text });
      else if (b.type === "tool_use") out.push({ role: "tool", text: `🔧 ${b.name}` });
    }
  }
  return out;
}
