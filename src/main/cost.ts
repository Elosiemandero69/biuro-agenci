import type Anthropic from "@anthropic-ai/sdk";

/** Ceny w USD za 1 mln tokenów (stawki API Anthropic). */
const PRICES: Record<string, { input: number; output: number; cacheRead: number }> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
};

export function priceFor(model: string) {
  return PRICES[model] ?? PRICES["claude-opus-5-5"];
}

/** Liczy koszt jednego zapytania na podstawie pola usage z odpowiedzi API. */
export function usageCostUsd(model: string, usage: Anthropic.Beta.BetaUsage): number {
  const p = priceFor(model);
  const cacheWrite = usage.cache_creation_input_tokens ?? 0;
  const cacheRead = usage.cache_read_input_tokens ?? 0;
  const usd =
    (usage.input_tokens * p.input +
      cacheWrite * p.input * 1.25 +
      cacheRead * p.cacheRead +
      usage.output_tokens * p.output) /
    1_000_000;
  return Math.round(usd * 1_000_000) / 1_000_000;
}

export function monthKey(iso: string): string {
  return iso.slice(0, 7);
}
