import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { Office } from "../main/office";
import { confine } from "../main/paths";

function office() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "biuro-"));
  const o = new Office(dir);
  o.init();
  return { o, dir };
}

test("init tworzy foldery i pliki trzech agentów", () => {
  const { o, dir } = office();
  for (const f of ["agenci/gry.json", "agenci/marketing.json", "agenci/rolki.json", "wspolne/rolki"]) {
    assert.ok(fs.existsSync(path.join(dir, f)), f);
  }
  const s = o.snapshot();
  assert.deepEqual(s.agents.map((a) => a.id), ["gry", "marketing", "rolki"]);
  assert.equal(s.problems.length, 0);
});

test("init nie nadpisuje pliku zapisanego przez agenta", () => {
  const { o, dir } = office();
  const f = path.join(dir, "agenci", "gry.json");
  const data = JSON.parse(fs.readFileSync(f, "utf8"));
  data.statusText = "Piszę aktualizację 1.2";
  fs.writeFileSync(f, JSON.stringify(data));
  o.init();
  assert.equal(o.snapshot().agents[0].statusText, "Piszę aktualizację 1.2");
});

test("plik agenta z błędem trafia do problemów, reszta działa", () => {
  const { o, dir } = office();
  fs.writeFileSync(path.join(dir, "agenci", "zly.json"), "{ to nie json");
  fs.writeFileSync(path.join(dir, "agenci", "pusty.json"), JSON.stringify({ id: "pusty" }));
  const s = o.snapshot();
  assert.equal(s.agents.length, 3);
  assert.deepEqual(s.problems.map((p) => p.file).sort(), ["agenci/pusty.json", "agenci/zly.json"]);
});

test("nowy agent dodany przez plik pojawia się w panelu, z BOM też", () => {
  const { o, dir } = office();
  const a = { id: "obsluga", name: "Obsługa klienta", updatedAt: new Date().toISOString() };
  fs.writeFileSync(path.join(dir, "agenci", "obsluga.json"), "\uFEFF" + JSON.stringify(a));
  const s = o.snapshot();
  assert.equal(s.agents.at(-1)?.name, "Obsługa klienta");
  assert.equal(s.agents.at(-1)?.status, "bezczynny");
});

test("decyzje, zlecenia i polecenia zapisuje panel", () => {
  const { o, dir } = office();
  o.decide("marketing", "p1", "zatwierdzone");
  o.decide("gry", "p1", "odrzucone", "Za drogo");
  const d = JSON.parse(fs.readFileSync(path.join(dir, "decyzje.json"), "utf8"));
  assert.equal(d["marketing/p1"].decision, "zatwierdzone");
  assert.equal(d["gry/p1"].note, "Za drogo");

  const order = o.addOrder({ client: "Kuba", description: "Mapa obby", agent: "gry", price: 150 });
  o.updateOrder(order.id, "przyjete");
  assert.equal(o.orders()[0].status, "przyjete");

  const c = o.addCommand("rolki", "Zmontuj rolkę");
  assert.equal(o.commands().length, 1);
  o.removeCommand(c.id);
  assert.equal(o.commands().length, 0);
  assert.ok(!fs.readdirSync(dir).some((f) => f.endsWith(".tmp")));
});

test("watch reaguje na zapis agenta", async () => {
  const { o, dir } = office();
  let calls = 0;
  const stop = o.watch(() => calls++, 60_000);
  fs.writeFileSync(path.join(dir, "agenci", "gry.json"), fs.readFileSync(path.join(dir, "agenci", "gry.json")));
  await new Promise((r) => setTimeout(r, 700));
  stop();
  assert.ok(calls >= 1);
});

test("confine blokuje wyjście poza folder biura", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "biuro-"));
  assert.equal(confine(root, "wspolne/rolki/a.mp4"), path.join(root, "wspolne", "rolki", "a.mp4"));
  assert.throws(() => confine(root, "../x"));
  assert.throws(() => confine(root, "/etc/passwd"));
});
