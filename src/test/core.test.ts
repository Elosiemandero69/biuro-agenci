import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { confine } from "../main/paths";
import { usageCostUsd } from "../main/cost";
import { buildReelArgs, escapeFilterPath } from "../main/tools/ffmpeg";
import { executeToolCall, chatView } from "../main/runner";
import { AGENTS } from "../main/agents";
import { defaultSettings } from "../main/store";
import type { ToolContext } from "../main/tools/types";

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "biuro-"));
}

function ctx(dir: string, extra: Partial<ToolContext> = {}): ToolContext {
  const agentDir = path.join(dir, "rolki");
  const sharedDir = path.join(dir, "wspolne");
  fs.mkdirSync(agentDir, { recursive: true });
  fs.mkdirSync(sharedDir, { recursive: true });
  return {
    agent: "rolki",
    settings: { ...defaultSettings(), workspaceDir: dir, robloxProjectDir: path.join(dir, "gra") },
    agentDir,
    sharedDir,
    addTask: () => "t1",
    completeTask: () => undefined,
    ...extra,
  };
}

test("confine blokuje wyjście poza folder", () => {
  const root = tmp();
  assert.equal(confine(root, "a/b.txt"), path.join(root, "a", "b.txt"));
  assert.throws(() => confine(root, "../x"));
  assert.throws(() => confine(root, "/etc/passwd"));
  assert.throws(() => confine(root, "a/../../x"));
});

test("koszt liczony z usage", () => {
  const usd = usageCostUsd("claude-opus-5-5", {
    input_tokens: 1_000_000,
    output_tokens: 100_000,
    cache_read_input_tokens: 1_000_000,
    cache_creation_input_tokens: 0,
  } as never);
  // 4 + 2 + 0.2
  assert.equal(usd, 6.2);
});

test("argumenty ffmpeg dla rolki", () => {
  const args = buildReelArgs({
    input: "in.mp4",
    output: "out.mp4",
    start: 5,
    duration: 30,
    mode: "fit",
    subtitlesFile: "C:\\rolki\\napisy.srt",
    musicFile: "muzyka.mp3",
    musicVolume: 0.2,
  });
  const fc = args[args.indexOf("-filter_complex") + 1];
  assert.match(fc, /boxblur/);
  assert.match(fc, /subtitles='C\\:\/rolki\/napisy.srt'/);
  assert.match(fc, /volume=0.2/);
  assert.deepEqual(args.slice(0, 7), ["-y", "-ss", "5", "-t", "30", "-i", "in.mp4"]);
  assert.equal(args.at(-1), "out.mp4");
  assert.equal(escapeFilterPath("D:\\a'b.srt"), "D\\:/a\\'b.srt");
});

test("narzędzie z zatwierdzeniem: odrzucenie nie wykonuje działania", async () => {
  const dir = tmp();
  const c = ctx(dir);
  let ran = false;
  const agent = { ...AGENTS.gry, tools: AGENTS.gry.tools.map((t) => (t.name === "gra_zapisz" ? { ...t, run: async () => { ran = true; return "ok"; } } : t)) };
  const res = await executeToolCall(
    agent,
    { type: "tool_use", id: "tu1", name: "gra_zapisz", input: { path: "src/a.luau", contents: "print(1)" } } as never,
    { emit: () => undefined, requestApproval: async () => false, toolContext: () => c },
  );
  assert.equal(ran, false);
  assert.equal(res.is_error, true);
});

test("narzędzie z zatwierdzeniem: zgoda zapisuje plik gry", async () => {
  const dir = tmp();
  const c = ctx(dir);
  const res = await executeToolCall(
    AGENTS.gry,
    { type: "tool_use", id: "tu1", name: "gra_zapisz", input: { path: "src/server/a.server.luau", contents: "print(1)" } } as never,
    { emit: () => undefined, requestApproval: async () => true, toolContext: () => c },
  );
  assert.equal(res.is_error, undefined);
  assert.equal(fs.readFileSync(path.join(dir, "gra", "src", "server", "a.server.luau"), "utf8"), "print(1)");
});

test("niepoprawne dane i ścieżki poza folderem są odrzucane", async () => {
  const dir = tmp();
  const c = ctx(dir);
  const host = { emit: () => undefined, requestApproval: async () => true, toolContext: () => c };
  const bad = await executeToolCall(AGENTS.rolki, { type: "tool_use", id: "x", name: "zapisz_plik", input: { path: 5 } } as never, host);
  assert.equal(bad.is_error, true);
  const escape = await executeToolCall(
    AGENTS.rolki,
    { type: "tool_use", id: "y", name: "zapisz_plik", input: { path: "../../zly.txt", contents: "x" } } as never,
    host,
  );
  assert.equal(escape.is_error, true);
  const shared = await executeToolCall(
    AGENTS.rolki,
    { type: "tool_use", id: "z", name: "zapisz_plik", input: { path: "wspolne/notatka.txt", contents: "hej" } } as never,
    host,
  );
  assert.equal(shared.is_error, undefined);
  assert.equal(fs.readFileSync(path.join(dir, "wspolne", "notatka.txt"), "utf8"), "hej");
});

test("publikacja trafia do listy do zatwierdzenia", async () => {
  const dir = tmp();
  const c = { ...ctx(dir), agent: "marketing" as const };
  fs.mkdirSync(path.join(c.sharedDir, "rolki"), { recursive: true });
  fs.writeFileSync(path.join(c.sharedDir, "rolki", "r1.mp4"), "");
  const host = { emit: () => undefined, requestApproval: async () => true, toolContext: () => c };
  const res = await executeToolCall(
    AGENTS.marketing,
    {
      type: "tool_use",
      id: "p",
      name: "przygotuj_publikacje",
      input: { platform: "tiktok", video: "r1.mp4", title: "Boss!", description: "Opis", hashtags: ["roblox"] },
    } as never,
    host,
  );
  assert.equal(res.is_error, undefined);
  const list = JSON.parse(fs.readFileSync(path.join(c.sharedDir, "publikacje", "publikacje.json"), "utf8"));
  assert.equal(list[0].status, "do_zatwierdzenia");
  assert.deepEqual(list[0].hashtags, ["#roblox"]);
});

test("chatView pokazuje tekst i narzędzia", () => {
  const v = chatView([
    { role: "user", content: "hej" },
    { role: "assistant", content: [{ type: "text", text: "cześć" }, { type: "tool_use", id: "1", name: "obs_status", input: {} }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "1", content: "ok" }] },
  ] as never);
  assert.deepEqual(v.map((m) => m.role), ["user", "assistant", "tool"]);
});
