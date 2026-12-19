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
const UPLOAD_URL = { tiktok: "https://www.tiktok.com/tiktokstudio/upload", youtube: "https://studio.youtube.com/" };
const PLATFORM = { tiktok: "TikTok", youtube: "YouTube Shorts" };

let snap = null;
let current = null;

const fmt = (iso) => (iso ? new Date(iso).toLocaleString("pl-PL", { dateStyle: "short", timeStyle: "short" }) : "");
const agentById = (id) => snap?.agents.find((a) => a.id === id);
const decisionOf = (agentId, reqId) => snap.decisions[`${agentId}/${reqId}`];

/** Wszystkie prośby agentów z ich decyzją (lub bez). */
function allRequests() {
  return snap.agents.flatMap((a) => a.requests.map((r) => ({ agent: a, req: r, decision: decisionOf(a.id, r.id) })));
}

/* ---------- nawigacja ---------- */
function show(view, agentId) {
  document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
  document.querySelectorAll("nav button").forEach((b) => b.classList.remove("active"));
  current = agentId || null;
  if (agentId) {
    $("#view-agent").classList.add("active");
    $(`nav button[data-agent="${agentId}"]`)?.classList.add("active");
    renderAgent();
  } else {
    $(`#view-${view}`).classList.add("active");
    $(`nav button[data-view="${view}"]`)?.classList.add("active");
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

function openProject() {
  if (snap.projectUrl) biuro.openUrl(snap.projectUrl);
  else show("ustawienia");
}
$("#open-project").addEventListener("click", (e) => { e.preventDefault(); openProject(); });

/* ---------- pulpit ---------- */
function renderDashboard() {
  $("#agent-cards").replaceChildren(
    ...snap.agents.map((a) => {
      const open = a.tasks.filter((t) => t.status === "w_toku" || t.status === "nowe").length;
      const done = a.tasks.filter((t) => t.status === "gotowe").length;
      const waiting = a.requests.filter((r) => !decisionOf(a.id, r.id)).length;
      return el(
        "div",
        { class: "card", "data-agent": a.id },
        el("div", { class: "icon", text: a.icon }),
        el("h3", { text: a.name }),
        el("div", { class: "muted", text: a.role }),
        el("div", { class: "mt10" }, el("span", { class: `status ${a.status}`, text: STATUS_LABEL[a.status] })),
        a.statusText ? el("div", { class: "mt8", text: a.statusText }) : null,
        el(
          "div",
          { class: "stats" },
          el("div", {}, el("div", { class: "big", text: String(open) }), "w toku"),
          el("div", {}, el("div", { class: "big", text: String(done) }), "gotowe"),
          el("div", {}, el("div", { class: "big", text: String(waiting) }), "do decyzji"),
        ),
        el("div", { class: "updated", text: `Ostatnia zmiana: ${fmt(a.updatedAt)}` }),
      );
    }),
  );

  const recent = snap.agents
    .flatMap((a) => a.tasks.map((t) => ({ ...t, agentName: a.name })))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 25);
  $("#tasks-table tbody").replaceChildren(
    ...(recent.length
      ? recent.map((t) =>
          el(
            "tr",
            {},
            el("td", { text: t.agentName }),
            el("td", { text: t.title }),
            el("td", { text: TASK_LABEL[t.status] }),
            el("td", { class: "muted", text: t.result || "" }),
            el("td", { class: "muted", text: fmt(t.updatedAt) }),
          ),
        )
      : [el("tr", {}, el("td", { colspan: "5", class: "empty", text: "Brak zadań. Daj agentowi zadanie w jego wątku w Claude." }))]),
  );

  const probs = $("#problems");
  probs.classList.toggle("hidden", snap.problems.length === 0);
  probs.replaceChildren(
    el("div", { text: "Nie mogę odczytać niektórych plików (agent zapisał je z błędem):" }),
    ...snap.problems.map((p) => el("div", { class: "small", text: `${p.file}: ${p.error}` })),
  );

  const waiting = allRequests().filter((x) => !x.decision).length;
  $("#spend").replaceChildren(el("div", { text: `Folder: ${snap.officeDir}` }), el("div", { text: `Czeka na Ciebie: ${waiting}` }));
}

function renderNavAgents() {
  $("#nav-agents").replaceChildren(
    ...snap.agents.map((a) => el("button", { "data-agent": a.id }, `${a.icon} ${a.name}`, el("span", { class: `dot ${a.status}` }))),
  );
  if (current) $(`nav button[data-agent="${current}"]`)?.classList.add("active");
}

/* ---------- widok agenta ---------- */
function renderAgent() {
  const a = agentById(current);
  if (!a) return show("pulpit");
  $("#agent-title").textContent = `${a.icon} ${a.name}`;
  $("#agent-role").textContent = a.role;
  const s = $("#agent-status");
  s.className = `status ${a.status}`;
  s.textContent = STATUS_LABEL[a.status];
  $("#agent-statustext").textContent = a.statusText || "Brak opisu, co agent teraz robi.";
  $("#btn-thread").textContent = a.threadUrl ? "💬 Otwórz wątek w Claude" : "💬 Otwórz projekt w Claude";

  const tasks = [...a.tasks].sort((x, y) => y.updatedAt.localeCompare(x.updatedAt));
  $("#agent-tasks tbody").replaceChildren(
    ...(tasks.length
      ? tasks.map((t) => el("tr", {}, el("td", { text: t.title }), el("td", { text: TASK_LABEL[t.status] }), el("td", { class: "muted", text: t.result || "" })))
      : [el("tr", {}, el("td", { colspan: "3", class: "empty", text: "Brak zadań." }))]),
  );
  const log = [...a.log].sort((x, y) => y.at.localeCompare(x.at)).slice(0, 100);
  $("#agent-log").replaceChildren(
    ...(log.length
      ? log.map((l) => el("div", { class: "entry" }, el("div", { class: "when", text: fmt(l.at) }), el("div", { text: l.text })))
      : [el("div", { class: "muted", text: "Dziennik jest pusty." })]),
  );
  $("#agent-approvals").replaceChildren(
    ...allRequests().filter((x) => x.agent.id === a.id && !x.decision).map(requestCard),
  );
  const cmds = snap.commands.filter((c) => c.agent === a.id);
  $("#agent-commands").replaceChildren(
    ...cmds.map((c) =>
      el(
        "div",
        { class: "cmd" },
        el("span", { class: "muted small", text: fmt(c.createdAt) }),
        el("span", { class: "text", text: c.text }),
        el("button", { class: "ghost", text: "Usuń", on: { click: () => biuro.removeCommand(c.id) } }),
      ),
    ),
  );
}

$("#btn-thread").addEventListener("click", () => {
  const a = agentById(current);
  if (a?.threadUrl) biuro.openUrl(a.threadUrl);
  else openProject();
});

$("#cmd-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = $("#cmd-input").value.trim();
  if (!text || !current) return;
  await biuro.addCommand(current, text);
  $("#cmd-input").value = "";
});
$("#cmd-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    $("#cmd-form").requestSubmit();
  }
});

/* ---------- prośby o zgodę ---------- */
function requestCard({ agent, req }) {
  const pub = req.kind === "publikacja";
  return el(
    "div",
    { class: "approval" },
    el("div", { class: "who", text: `${agent.icon} ${agent.name} · ${pub ? `publikacja na ${PLATFORM[req.platform] || "?"}` : "prosi o zgodę"} · ${fmt(req.createdAt)}` }),
    el("div", { class: "req-title", text: req.title }),
    req.details ? el("div", { class: "desc", text: req.details }) : null,
    pub && req.description ? el("div", { class: "desc", text: req.description }) : null,
    pub && req.hashtags?.length ? el("div", { class: "muted", text: req.hashtags.join(" ") }) : null,
    el(
      "div",
      { class: "actions mt10" },
      el("button", { class: "ok", text: "Zatwierdź", on: { click: () => biuro.decide(agent.id, req.id, "zatwierdzone") } }),
      el("button", {
        class: "danger",
        text: "Odrzuć",
        on: {
          click: (e) => {
            // window.prompt nie działa w Electronie, więc pole na uwagę pokazujemy w karcie.
            const actions = e.target.closest(".actions");
            const note = el("input", { placeholder: "Co zmienić? (opcjonalnie)", class: "grow" });
            actions.replaceChildren(
              note,
              el("button", { class: "danger", text: "Odrzuć", on: { click: () => biuro.decide(agent.id, req.id, "odrzucone", note.value.trim() || undefined) } }),
              el("button", { class: "ghost", text: "Anuluj", on: { click: () => renderAll() } }),
            );
            note.focus();
          },
        },
      }),
      req.video ? el("button", { class: "ghost", text: "Pokaż plik", on: { click: () => biuro.showFile(req.video) } }) : null,
    ),
  );
}

function renderApprovals() {
  const list = allRequests().filter((x) => !x.decision && x.req.kind !== "publikacja");
  const total = allRequests().filter((x) => !x.decision).length;
  const badge = $("#badge-approvals");
  badge.textContent = String(total);
  badge.classList.toggle("hidden", total === 0);
  $("#approvals-list").replaceChildren(
    ...(list.length ? list.map(requestCard) : [el("p", { class: "muted", text: "Nic nie czeka na zatwierdzenie. Publikacje są w osobnej zakładce." })]),
  );
}

/* ---------- publikacje ---------- */
function renderPubs() {
  const list = allRequests()
    .filter((x) => x.req.kind === "publikacja")
    .sort((a, b) => b.req.createdAt.localeCompare(a.req.createdAt));
  const box = $("#pubs-list");
  if (!list.length) {
    box.replaceChildren(el("p", { class: "muted", text: "Brak publikacji. Poproś agenta Marketing o przygotowanie." }));
    return;
  }
  box.replaceChildren(
    ...list.map((x) => {
      const { agent, req, decision } = x;
      if (!decision) return requestCard(x);
      const actions = [];
      if (decision.decision === "zatwierdzone") {
        actions.push(
          el("button", {
            class: "primary",
            text: `Wrzuć na ${PLATFORM[req.platform] || "platformę"}`,
            on: { click: () => { if (req.video) biuro.showFile(req.video); if (UPLOAD_URL[req.platform]) biuro.openUrl(UPLOAD_URL[req.platform]); } },
          }),
          el("button", { class: "ghost", text: "Kopiuj opis", on: { click: () => navigator.clipboard.writeText(`${req.title}\n\n${req.description || ""}\n\n${(req.hashtags || []).join(" ")}`) } }),
          el("button", { class: "ok", text: "Oznacz jako opublikowane", on: { click: () => biuro.decide(agent.id, req.id, "opublikowane") } }),
        );
      }
      const label = { zatwierdzone: "zatwierdzone", odrzucone: "odrzucone", opublikowane: "opublikowane ✓" }[decision.decision];
      return el(
        "div",
        { class: "pub" },
        el("div", { class: "meta", text: `${PLATFORM[req.platform] || "?"} · ${label} · ${req.plannedAt || "bez daty"} · ${req.video || ""}` }),
        el("h3", { class: "pub-title", text: req.title }),
        req.description ? el("div", { class: "desc", text: req.description }) : null,
        el("div", { class: "muted", text: (req.hashtags || []).join(" ") }),
        decision.note ? el("div", { class: "muted", text: `Uwaga: ${decision.note}` }) : null,
        el("div", { class: "actions mt10" }, ...actions),
      );
    }),
  );
}

/* ---------- zlecenia ---------- */
function renderOrders() {
  const sel = $("#order-agent");
  const chosen = sel.value;
  sel.replaceChildren(el("option", { value: "", text: "— agent —" }), ...snap.agents.map((a) => el("option", { value: a.id, text: a.name })));
  sel.value = chosen;
  const name = (id) => agentById(id)?.name ?? "—";
  const list = [...snap.orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  $("#orders-table tbody").replaceChildren(
    ...(list.length
      ? list.map((o) => {
          const s = el("select", { on: { change: (e) => biuro.updateOrder(o.id, e.target.value) } });
          ORDER_STATUS.forEach((v) => {
            const opt = el("option", { value: v, text: ORDER_LABEL[v] });
            if (v === o.status) opt.selected = true;
            s.append(opt);
          });
          const give = o.agent
            ? el("button", {
                class: "ghost",
                text: "Daj agentowi",
                on: { click: () => biuro.addCommand(o.agent, `Zlecenie ${o.id} od klienta ${o.client}: ${o.description}`).then(() => show(null, o.agent)) },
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
            el("td", {}, give),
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

/* ---------- ustawienia ---------- */
async function fillSettings() {
  const s = await biuro.settings();
  $("#s-office").value = s.officeDir;
  $("#s-project").value = s.projectUrl;
}

document.querySelectorAll("[data-pick]").forEach((b) =>
  b.addEventListener("click", async () => {
    const dir = await biuro.pickFolder();
    if (dir) $(`#${b.dataset.pick}`).value = dir;
  }),
);
$("#open-office").addEventListener("click", (e) => { e.preventDefault(); biuro.openPath("."); });

$("#settings-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  await biuro.saveSettings({ officeDir: $("#s-office").value.trim(), projectUrl: $("#s-project").value.trim() });
  const ok = $("#s-saved");
  ok.classList.remove("hidden");
  setTimeout(() => ok.classList.add("hidden"), 2000);
});

/* ---------- aktualizacje ---------- */
let version = "";
let updateState = { state: "brak" };

function renderUpdate() {
  const u = updateState;
  const text = $("#update-text");
  const btn = $("#update-btn");
  btn.disabled = false;
  $("#update").classList.toggle("has-new", u.state === "dostepna" || u.state === "gotowa");
  const ver = `Wersja ${version}`;
  switch (u.state) {
    case "sprawdzam": text.textContent = `${ver} · sprawdzam…`; btn.disabled = true; btn.textContent = "🔄 Sprawdzam…"; break;
    case "aktualna": text.textContent = `${ver} · masz najnowszą`; btn.textContent = "🔄 Sprawdź aktualizacje"; break;
    case "dostepna": text.textContent = `Dostępna wersja ${u.version}`; btn.textContent = "⬇ Aktualizuj"; break;
    case "pobieram": text.textContent = `Pobieram… ${u.percent}%`; btn.disabled = true; btn.textContent = "⬇ Pobieram…"; break;
    case "gotowa": text.textContent = `Wersja ${u.version} pobrana`; btn.textContent = "✅ Uruchom ponownie i zainstaluj"; break;
    case "blad":
    case "niedostepne": text.textContent = `${ver} · ${u.message}`; btn.textContent = "🔄 Sprawdź ponownie"; break;
    default: text.textContent = ver; btn.textContent = "🔄 Sprawdź aktualizacje";
  }
}

$("#update-btn").addEventListener("click", async () => {
  if (updateState.state === "dostepna") await biuro.updateDownload();
  else if (updateState.state === "gotowa") await biuro.updateInstall();
  else await biuro.updateCheck();
});

biuro.onUpdate((u) => {
  updateState = u;
  renderUpdate();
});

/* ---------- odświeżanie ---------- */
function renderAll() {
  renderNavAgents();
  renderDashboard();
  renderApprovals();
  renderPubs();
  renderOrders();
  if (current) renderAgent();
}

biuro.onSnapshot((s) => {
  snap = s;
  renderAll();
});

(async () => {
  version = await biuro.appVersion();
  updateState = await biuro.updateState();
  renderUpdate();
  snap = await biuro.snapshot();
  renderAll();
})();
