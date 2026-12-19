"use strict";
/* global biuro */

const $ = (sel, root = document) => root.querySelector(sel);
const el = (tag, props = {}, ...children) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") n.className = v;
    else if (k === "on") for (const [ev, fn] of Object.entries(v)) n.addEventListener(ev, fn);
    else if (k === "text") n.textContent = v;
    else n.setAttribute(k, v);
  }
  for (const c of children) if (c != null) n.append(c);
  return n;
};

const STATUS_LABEL = { bezczynny: "bezczynny", pracuje: "pracuje…", czeka: "czeka na Ciebie", blad: "błąd" };
const TASK_LABEL = { nowe: "nowe", w_toku: "w toku", gotowe: "gotowe ✓", blad: "błąd" };
const ORDER_STATUS = ["nowe", "przyjete", "w_realizacji", "zakonczone", "anulowane"];
const ORDER_LABEL = { nowe: "nowe", przyjete: "przyjęte", w_realizacji: "w realizacji", zakonczone: "zakończone", anulowane: "anulowane" };
const PUB_LABEL = { do_zatwierdzenia: "do zatwierdzenia", zatwierdzone: "zatwierdzone", opublikowane: "opublikowane ✓", odrzucone: "odrzucone" };
const UPLOAD_URL = { tiktok: "https://www.tiktok.com/tiktokstudio/upload", youtube: "https://studio.youtube.com/" };

const QUICK = {
  gry: [
    "Przejrzyj projekt gry i zaproponuj 3 pomysły na następną aktualizację.",
    "Znajdź i popraw błędy w skryptach serwera.",
    "Dodaj codzienną nagrodę za logowanie (DataStore).",
  ],
  marketing: [
    "Przygotuj publikację dla najnowszej rolki na TikTok i YouTube.",
    "Sprawdź, co jest teraz popularne w Roblox na TikToku, i daj 5 pomysłów na rolki.",
    "Napisz ogłoszenie o ostatniej aktualizacji gry.",
  ],
  rolki: [
    "Sprawdź stan OBS.",
    "Zaimportuj najnowsze nagranie i zmontuj z niego 30-sekundową rolkę z napisami.",
    "Zacznij nagrywanie.",
  ],
};

let agents = [];
let state = null;
let current = null; // aktualnie otwarty agent
const status = {}; // agentId -> status
const approvals = new Map(); // id -> request
let liveBubble = null;

/* ---------- nawigacja ---------- */
function show(view, agentId) {
  document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
  document.querySelectorAll("nav button").forEach((b) => b.classList.remove("active"));
  if (agentId) {
    current = agentId;
    $("#view-agent").classList.add("active");
    $(`nav button[data-agent="${agentId}"]`)?.classList.add("active");
    openAgent(agentId);
  } else {
    current = null;
    $(`#view-${view}`).classList.add("active");
    $(`nav button[data-view="${view}"]`)?.classList.add("active");
    if (view === "publikacje") renderPubs();
    if (view === "ustawienia") fillSettings();
  }
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-view],[data-agent],[data-goto]");
  if (!b) return;
  e.preventDefault();
  if (b.dataset.agent) show(null, b.dataset.agent);
  else show(b.dataset.view || b.dataset.goto);
});

/* ---------- pulpit ---------- */
function monthCosts() {
  const m = new Date().toISOString().slice(0, 7);
  const by = { gry: 0, marketing: 0, rolki: 0 };
  for (const c of state.costs) if (c.at.slice(0, 7) === m) by[c.agent] = (by[c.agent] || 0) + c.usd;
  return by;
}

function renderDashboard() {
  const costs = monthCosts();
  const cards = $("#agent-cards");
  cards.replaceChildren(
    ...agents.map((a) => {
      const tasks = state.tasks.filter((t) => t.agent === a.id);
      const open = tasks.filter((t) => t.status === "w_toku" || t.status === "nowe").length;
      const done = tasks.filter((t) => t.status === "gotowe").length;
      const st = status[a.id] || "bezczynny";
      return el(
        "div",
        { class: "card", "data-agent": a.id },
        el("div", { class: "icon", text: a.icon }),
        el("h3", { text: a.name }),
        el("div", { class: "muted", text: a.role }),
        el("div", { style: "margin-top:10px" }, el("span", { class: `status ${st}`, text: STATUS_LABEL[st] })),
        el(
          "div",
          { class: "stats" },
          el("div", {}, el("div", { class: "big", text: String(open) }), "w toku"),
          el("div", {}, el("div", { class: "big", text: String(done) }), "gotowe"),
          el("div", {}, el("div", { class: "big", text: `$${(costs[a.id] || 0).toFixed(2)}` }), "w tym mies."),
        ),
      );
    }),
  );

  const tbody = $("#tasks-table tbody");
  const recent = [...state.tasks].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 25);
  const name = (id) => agents.find((a) => a.id === id)?.name ?? id;
  tbody.replaceChildren(
    ...(recent.length
      ? recent.map((t) =>
          el(
            "tr",
            {},
            el("td", { text: name(t.agent) }),
            el("td", { text: t.title }),
            el("td", { text: TASK_LABEL[t.status] }),
            el("td", { class: "muted", text: t.result || "" }),
            el("td", { class: "muted", text: new Date(t.updatedAt).toLocaleString("pl-PL") }),
          ),
        )
      : [el("tr", {}, el("td", { colspan: "5", class: "empty", text: "Brak zadań. Otwórz agenta i daj mu pierwsze zadanie." }))]),
  );

  $("#key-warning").classList.toggle("hidden", state.hasApiKey);

  const total = Object.values(costs).reduce((s, x) => s + x, 0);
  const limit = state.settings.monthlyBudgetUsd;
  const pct = limit > 0 ? Math.min(100, (total / limit) * 100) : 0;
  $("#spend").replaceChildren(
    el("div", { text: `Ten miesiąc: $${total.toFixed(2)}${limit > 0 ? ` / $${limit}` : ""}` }),
    limit > 0 ? el("div", { class: "bar" }, el("div", { style: `width:${pct}%` })) : null,
  );
}

function renderNavAgents() {
  $("#nav-agents").replaceChildren(
    ...agents.map((a) =>
      el("button", { "data-agent": a.id }, `${a.icon} ${a.name}`, el("span", { class: `dot ${status[a.id] || ""}` })),
    ),
  );
}

/* ---------- czat agenta ---------- */
function bubble(role, text) {
  return el("div", { class: `msg ${role}`, text });
}

async function openAgent(id) {
  const a = agents.find((x) => x.id === id);
  $("#agent-title").textContent = `${a.icon} ${a.name}`;
  $("#agent-role").textContent = a.role;
  updateAgentStatus();
  const chat = $("#chat");
  const msgs = await biuro.getChat(id);
  liveBubble = null;
  chat.replaceChildren(
    ...(msgs.length
      ? msgs.map((m) => bubble(m.role, m.text))
      : [el("div", { class: "muted", text: "Napisz, co agent ma zrobić, albo wybierz jedną z podpowiedzi poniżej." })]),
  );
  chat.scrollTop = chat.scrollHeight;
  $("#quick").replaceChildren(
    ...(QUICK[id] || []).map((q) => el("button", { text: q, on: { click: () => { $("#chat-input").value = q; $("#chat-input").focus(); } } })),
  );
  renderApprovals();
}

function updateAgentStatus() {
  if (!current) return;
  const st = status[current] || "bezczynny";
  const s = $("#agent-status");
  s.className = `status ${st}`;
  s.textContent = STATUS_LABEL[st];
  const busy = st === "pracuje" || st === "czeka";
  $("#btn-stop").disabled = !busy;
  $("#chat-form button").disabled = busy;
}

$("#chat-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = $("#chat-input");
  const text = input.value.trim();
  if (!text || !current) return;
  const chat = $("#chat");
  if (chat.firstChild?.classList?.contains("muted")) chat.replaceChildren();
  chat.append(bubble("user", text));
  input.value = "";
  liveBubble = null;
  try {
    await biuro.send(current, text);
  } catch (err) {
    chat.append(bubble("error", cleanErr(err)));
  }
  chat.scrollTop = chat.scrollHeight;
});

$("#chat-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    $("#chat-form").requestSubmit();
  }
});

$("#btn-stop").addEventListener("click", () => current && biuro.stop(current));
$("#btn-folder").addEventListener("click", () => current && biuro.openFolder(current));
$("#btn-clear").addEventListener("click", async () => {
  if (!current) return;
  try {
    await biuro.clearChat(current);
    openAgent(current);
  } catch (err) {
    $("#chat").append(bubble("error", cleanErr(err)));
  }
});

function cleanErr(err) {
  return String(err?.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
}

/* ---------- zatwierdzenia ---------- */
function approvalCard(req) {
  const a = agents.find((x) => x.id === req.agent);
  return el(
    "div",
    { class: "approval" },
    el("div", { class: "who", text: `${a?.icon ?? ""} ${a?.name ?? req.agent} prosi o zgodę` }),
    el("div", { style: "margin:6px 0;font-weight:600", text: req.summary }),
    el("pre", { text: JSON.stringify(req.input, null, 2) }),
    el(
      "div",
      { class: "actions" },
      el("button", { class: "ok", text: "Zatwierdź", on: { click: () => decide(req.id, true) } }),
      el("button", { class: "danger", text: "Odrzuć", on: { click: () => decide(req.id, false) } }),
    ),
  );
}

async function decide(id, ok) {
  approvals.delete(id);
  await biuro.approve(id, ok);
  renderApprovals();
}

function renderApprovals() {
  const all = [...approvals.values()];
  const badge = $("#badge-approvals");
  badge.textContent = String(all.length);
  badge.classList.toggle("hidden", all.length === 0);
  $("#approvals-list").replaceChildren(
    ...(all.length ? all.map(approvalCard) : [el("p", { class: "muted", text: "Nic nie czeka na zatwierdzenie." })]),
  );
  $("#agent-approvals").replaceChildren(...all.filter((r) => r.agent === current).map(approvalCard));
}

/* ---------- publikacje ---------- */
async function renderPubs() {
  const list = (await biuro.getPublications()).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  const box = $("#pubs-list");
  if (!list.length) {
    box.replaceChildren(el("p", { class: "muted", text: "Brak publikacji. Poproś agenta Marketing o przygotowanie." }));
    return;
  }
  box.replaceChildren(
    ...list.map((p) => {
      const actions = [];
      if (p.status === "do_zatwierdzenia") {
        actions.push(el("button", { class: "ok", text: "Zatwierdź", on: { click: () => setPub(p.id, "zatwierdzone") } }));
        actions.push(el("button", { class: "danger", text: "Odrzuć", on: { click: () => setPub(p.id, "odrzucone") } }));
      }
      if (p.status === "zatwierdzone") {
        actions.push(
          el("button", {
            class: "primary",
            text: `Wrzuć na ${p.platform === "tiktok" ? "TikTok" : "YouTube"}`,
            on: { click: () => { biuro.showReel(p.video); biuro.openUrl(UPLOAD_URL[p.platform]); } },
          }),
        );
        actions.push(el("button", { class: "ghost", text: "Kopiuj opis", on: { click: () => copyPub(p) } }));
        actions.push(el("button", { class: "ok", text: "Oznacz jako opublikowane", on: { click: () => setPub(p.id, "opublikowane") } }));
      }
      return el(
        "div",
        { class: "pub" },
        el("div", { class: "meta", text: `${p.platform === "tiktok" ? "TikTok" : "YouTube Shorts"} · ${PUB_LABEL[p.status]} · ${p.plannedAt || "bez daty"} · ${p.video}` }),
        el("h3", { style: "margin:6px 0", text: p.title }),
        el("div", { class: "desc", text: p.description }),
        el("div", { class: "muted", text: p.hashtags.join(" ") }),
        el("div", { class: "actions", style: "margin-top:10px" }, ...actions),
      );
    }),
  );
}

async function setPub(id, st) {
  await biuro.updatePublication(id, st);
  renderPubs();
}

function copyPub(p) {
  const text = `${p.title}\n\n${p.description}\n\n${p.hashtags.join(" ")}`;
  navigator.clipboard.writeText(text);
}

/* ---------- zlecenia ---------- */
function renderOrders() {
  const sel = $("#order-agent");
  if (sel.options.length === 1) agents.forEach((a) => sel.append(el("option", { value: a.id, text: a.name })));
  const name = (id) => agents.find((a) => a.id === id)?.name ?? "—";
  const tbody = $("#orders-table tbody");
  const list = [...state.orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  tbody.replaceChildren(
    ...(list.length
      ? list.map((o) => {
          const s = el("select", { on: { change: (e) => biuro.updateOrder(o.id, e.target.value) } });
          ORDER_STATUS.forEach((v) => {
            const opt = el("option", { value: v, text: ORDER_LABEL[v] });
            if (v === o.status) opt.selected = true;
            s.append(opt);
          });
          const sendBtn = o.agent
            ? el("button", {
                class: "ghost",
                text: "Daj agentowi",
                on: { click: () => { show(null, o.agent); $("#chat-input").value = `Zlecenie od klienta ${o.client}: ${o.description}`; } },
              })
            : null;
          return el(
            "tr",
            {},
            el("td", { class: "muted", text: new Date(o.createdAt).toLocaleDateString("pl-PL") }),
            el("td", { text: o.client }),
            el("td", { text: o.description }),
            el("td", { text: name(o.agent) }),
            el("td", { text: o.price != null ? `${o.price} zł` : "" }),
            el("td", {}, s),
            el("td", {}, sendBtn),
          );
        })
      : [el("tr", {}, el("td", { colspan: "7", class: "empty", text: "Brak zleceń." }))]),
  );
}

$("#order-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const price = $("#order-price").value;
  await biuro.addOrder({
    client: $("#order-client").value.trim(),
    description: $("#order-desc").value.trim(),
    agent: $("#order-agent").value || null,
    price: price === "" ? undefined : Number(price),
  });
  e.target.reset();
});

/* ---------- koszty ---------- */
function renderCosts() {
  const m = new Date().toISOString().slice(0, 7);
  const sum = (f) => state.costs.filter(f).reduce((s, c) => s + c.usd, 0);
  const today = new Date().toISOString().slice(0, 10);
  const cards = [
    ["Dziś", sum((c) => c.at.slice(0, 10) === today)],
    ["Ten miesiąc", sum((c) => c.at.slice(0, 7) === m)],
    ["Od początku", sum(() => true)],
    ...agents.map((a) => [`${a.icon} ${a.name} (miesiąc)`, sum((c) => c.agent === a.id && c.at.slice(0, 7) === m)]),
  ];
  $("#cost-cards").replaceChildren(
    ...cards.map(([label, v]) => el("div", { class: "card" }, el("div", { class: "muted", text: label }), el("div", { class: "big", style: "font-size:26px;margin-top:6px", text: `$${v.toFixed(2)}` }))),
  );
}

/* ---------- ustawienia ---------- */
function fillSettings() {
  const s = state.settings;
  $("#s-model").value = s.model;
  $("#s-effort").value = s.effort;
  $("#s-budget").value = s.monthlyBudgetUsd;
  $("#s-workspace").value = s.workspaceDir;
  $("#s-roblox").value = s.robloxProjectDir;
  $("#s-obsurl").value = s.obsUrl;
  $("#s-ffmpeg").value = s.ffmpegPath;
  $("#s-apikey").value = "";
  $("#s-obspass").value = "";
  $("#s-key-state").textContent = state.hasApiKey
    ? "Klucz jest zapisany (zaszyfrowany na tym komputerze)."
    : "Brak klucza. Utworzysz go w konsoli Anthropic: platform.claude.com → API Keys.";
}

document.querySelectorAll("[data-pick]").forEach((b) =>
  b.addEventListener("click", async () => {
    const dir = await biuro.pickFolder();
    if (dir) $(`#${b.dataset.pick}`).value = dir;
  }),
);

$("#settings-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = {
    model: $("#s-model").value,
    effort: $("#s-effort").value,
    monthlyBudgetUsd: Number($("#s-budget").value) || 0,
    workspaceDir: $("#s-workspace").value.trim(),
    robloxProjectDir: $("#s-roblox").value.trim(),
    obsUrl: $("#s-obsurl").value.trim(),
    obsPassword: $("#s-obspass").value,
    ffmpegPath: $("#s-ffmpeg").value.trim() || "ffmpeg",
  };
  const key = $("#s-apikey").value.trim();
  if (key) payload.apiKey = key;
  await biuro.saveSettings(payload);
  fillSettings();
  const ok = $("#s-saved");
  ok.classList.remove("hidden");
  setTimeout(() => ok.classList.add("hidden"), 2000);
});

/* ---------- zdarzenia z procesu głównego ---------- */
function renderAll() {
  renderDashboard();
  renderNavAgents();
  renderOrders();
  renderCosts();
  if (current) $(`nav button[data-agent="${current}"]`)?.classList.add("active");
}

biuro.onEvent((e) => {
  switch (e.type) {
    case "state":
      state = e.state;
      renderAll();
      break;
    case "status":
      status[e.agent] = e.status;
      renderNavAgents();
      renderDashboard();
      if (current) $(`nav button[data-agent="${current}"]`)?.classList.add("active");
      if (e.agent === current) updateAgentStatus();
      break;
    case "text":
      if (e.agent !== current) break;
      if (!liveBubble) {
        liveBubble = bubble("assistant", "");
        $("#chat").append(liveBubble);
      }
      liveBubble.textContent += e.delta;
      $("#chat").scrollTop = $("#chat").scrollHeight;
      break;
    case "tool":
      if (e.agent !== current) break;
      liveBubble = null;
      $("#chat").append(bubble("tool", `🔧 ${e.summary}`));
      $("#chat").scrollTop = $("#chat").scrollHeight;
      break;
    case "approval":
      approvals.set(e.request.id, e.request);
      renderApprovals();
      break;
    case "error":
      if (e.agent === current) $("#chat").append(bubble("error", e.message));
      break;
    case "turn_end":
      if (e.agent === current) liveBubble = null;
      break;
  }
});

/* ---------- start ---------- */
(async () => {
  agents = await biuro.getAgents();
  state = await biuro.getState();
  for (const r of await biuro.pendingApprovals()) approvals.set(r.id, r);
  renderAll();
  renderApprovals();
})();
