// Kengaytma belgisi bosilganda ochiladigan kichik oyna: ishga tushirish, to'xtatish, holat.
const U = globalThis.UZ;
const S = U.store;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const bg = (m) => new Promise((r) => chrome.runtime.sendMessage(m, (x) => { void chrome.runtime.lastError; r(x); }));
const STATUS = { active: "🟢", stopped: "⏸", finished: "✅" };

async function render() {
  const { engine = {}, status = "", watches = [], alive, run = {} } = await S.get(["engine", "status", "watches", "alive", "run"]);
  $("toggle").textContent = engine.on ? "To'xtatish" : "Ishga tushirish";
  $("toggle").classList.toggle("primary", !engine.on);
  $("status").textContent = run.phase === "hold" ? "Joy band qilingan: ishchi tabda to'lovni yakunlang" : status;

  let problem = "";
  if (engine.tabId == null) problem = engine.on ? "Ishchi tab ochilmagan." : "";
  else if (!alive || Date.now() - alive.at > 12000) problem = "Ishchi tab javob bermayapti.";
  else if (alive.v !== U.VERSION) problem = `Ishchi tabda eski skript (${alive.v}): tabni qayta yuklang.`;
  else if (alive.login) problem = "Ishchi tab login so'rayapti.";
  $("health").textContent = problem ? "⚠️ " + problem : engine.tabId != null ? `Ishchi tab ulangan (v${U.VERSION}).` : "";
  $("health").className = problem ? "warn" : "muted";

  $("watches").innerHTML = watches.map((w) => `
    <div class="watch">
      <div class="title">${STATUS[w.status] || ""} #${w.id} · ${esc(w.from)} → ${esc(w.to)}</div>
      <div class="muted">${esc(w.date)} · ${esc(w.trains.join(", "))} · ${U.remaining(w).length}/${w.passengers.length} yo'lovchi qoldi</div>
      ${w.status === "finished" ? "" : `<div class="row"><button data-id="${w.id}" data-act="${w.status === "active" ? "stop" : "start"}">${w.status === "active" ? "To'xtatish" : "Davom ettirish"}</button></div>`}
    </div>`).join("") || `<p class="muted">Kuzatuv yo'q. «Sozlash»da yangi kuzatuv qo'shing.</p>`;
}

$("toggle").addEventListener("click", async () => {
  const { engine = {} } = await S.get(["engine"]);
  if (engine.on) {
    await S.set({ engine: { ...engine, on: false } });
  } else {
    const tabId = await bg({ type: "ensureTab" });
    await S.set({ engine: { on: true, tabId } });
  }
});

$("showWorker").addEventListener("click", async () => {
  const tabId = await bg({ type: "ensureTab" });
  try {
    const tab = await chrome.tabs.update(tabId, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  } catch (e) {
    $("health").textContent = "⚠️ Ishchi tabni ochib bo'lmadi";
  }
});

// To'liq panel: bor bo'lsa o'sha tabga o'tadi, bo'lmasa yangisini ochadi
$("openPanel").addEventListener("click", async () => {
  const url = chrome.runtime.getURL("panel.html");
  const [existing] = await chrome.tabs.query({ url });
  if (existing) {
    await chrome.tabs.update(existing.id, { active: true });
    await chrome.windows.update(existing.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url });
  }
  window.close();
});

$("watches").addEventListener("click", async (e) => {
  const { id, act } = e.target.dataset;
  if (!act) return;
  const { watches = [] } = await S.get(["watches"]);
  await S.set({ watches: watches.map((w) => (w.id === Number(id) ? { ...w, status: act === "stop" ? "stopped" : "active" } : w)) });
});

chrome.storage.onChanged.addListener(render);
render();
setInterval(render, 3000);
