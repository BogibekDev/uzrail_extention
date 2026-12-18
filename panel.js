// Boshqaruv paneli: sozlamalar, yo'lovchilar, kuzatuvlar.
const U = globalThis.UZ;
const S = U.store;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const bg = (m) => new Promise((r) => chrome.runtime.sendMessage(m, (x) => { void chrome.runtime.lastError; r(x); }));

let state = {};
let pickedTrains = []; // tanlangan poyezdlar, bosish tartibida
let pickedPass = []; // tanlangan yo'lovchilar (key), bosish tartibida
let probeId = 0;

const STATUS = { active: "🟢 ishlayapti", stopped: "⏸ to'xtatilgan", finished: "✅ tugagan" };

function fillSelect(id, labels, order) {
  $(id).innerHTML = order.map((k) => `<option value="${k}">${esc(labels[k])}</option>`).join("");
}

async function load() {
  state = await S.get(["settings", "passengers", "watches", "engine", "status", "log", "probe", "sync"]);
  state.settings = { ...U.DEFAULT_SETTINGS, ...(state.settings || {}) };
  state.passengers = state.passengers || [];
  state.watches = state.watches || [];
  state.engine = state.engine || { on: false, tabId: null };
}

function renderHeader() {
  $("toggle").textContent = state.engine.on ? "To'xtatish" : "Ishga tushirish";
  $("toggle").classList.toggle("primary", !state.engine.on);
  $("status").textContent = state.status || "";
}

// Ishchi tab holati: tirikmi, versiyasi to'g'rimi, login so'rayaptimi
let bgVersion = null;
async function workerProblem() {
  const { alive, engine = {} } = await S.get(["alive", "engine"]);
  if (bgVersion !== U.VERSION) return `Kengaytma to'liq yangilanmagan (fon: ${bgVersion || "javob yo'q"}, panel: ${U.VERSION}). chrome://extensions da ↻ ni bosing va bu sahifani qayta yuklang.`;
  if (engine.tabId == null) return "Ishchi tab hali ochilmagan.";
  if (!alive || Date.now() - alive.at > 12000) return "Ishchi tab javob bermayapti.";
  if (alive.v !== U.VERSION) return `Ishchi tabda eski skript ishlayapti (${alive.v}).`;
  if (alive.login) return "Ishchi tab login so'rayapti: aynan o'sha tabda saytga kiring.";
  return "";
}

async function renderHealth() {
  const problem = await workerProblem();
  $("health").textContent = problem ? "⚠️ " + problem : `Ishchi tab ulangan (v${U.VERSION}).`;
  $("health").className = problem ? "warn" : "muted";
}

// Ishchi tabni tayyorlaydi: yo'q bo'lsa ochadi, skripti eski yoki o'lik bo'lsa qayta yuklaydi.
async function ensureWorker() {
  await bg({ type: "ensureTab" });
  for (let i = 0; i < 2; i++) {
    for (let t = 0; t < 30; t++) {
      const problem = await workerProblem();
      if (!problem || /login|to'liq yangilanmagan/.test(problem)) return problem;
      await new Promise((r) => setTimeout(r, 500));
    }
    const { engine = {} } = await S.get(["engine"]);
    if (engine.tabId != null) {
      try { await chrome.tabs.reload(engine.tabId); } catch (e) { /* tab yo'q */ }
    }
  }
  return workerProblem();
}

function renderSettings() {
  const s = state.settings;
  for (const k of ["tgToken", "tgChat", "pollMin", "pollMax", "holdMin", "sitePhone", "sitePassword"]) $(k).value = s[k];
  $("autoOffer").checked = !!s.autoOffer;
}

function renderPassengers() {
  const rows = state.passengers.map((p, i) => `
    <tr>
      <td>${esc(p.fio)}<div class="muted">${esc(p.birth)} · ${esc(U.mask(p.doc))}</div></td>
      <td><select data-i="${i}" data-f="discount">
        <option value="no"${p.discount === "no" ? " selected" : ""}>Chegirma yo'q</option>
        <option value="yes"${p.discount === "yes" ? " selected" : ""}>Talaba</option>
        <option value="pension"${p.discount === "pension" ? " selected" : ""}>Nafaqa</option>
      </select></td>
      <td><input data-i="${i}" data-f="jshshir" type="password" inputmode="numeric" maxlength="14" placeholder="JSHSHIR (14 raqam)" value="${esc(p.jshshir)}"></td>
    </tr>`);
  $("passengers").innerHTML = state.passengers.length
    ? `<tr><th>Yo'lovchi</th><th>Chegirma</th><th>JSHSHIR</th></tr>${rows.join("")}`
    : `<tr><td class="muted">Ro'yxat bo'sh. Saytga kirib, «Saytdan yangilash»ni bosing.</td></tr>`;
  renderPassPick();
}

function renderPassPick() {
  pickedPass = pickedPass.filter((k) => state.passengers.some((p) => p.key === k));
  $("passPick").innerHTML = state.passengers.map((p) => {
    const n = pickedPass.indexOf(p.key);
    const mark = U.DISCOUNTS[p.discount] ? ` (${U.DISCOUNTS[p.discount][0]})` : "";
    return `<span class="chip${n >= 0 ? " on" : ""}" data-key="${esc(p.key)}">${n >= 0 ? n + 1 + ". " : ""}${esc(p.fio)}${esc(mark)}</span>`;
  }).join("") || `<span class="muted">Avval yo'lovchilar ro'yxatini saytdan yangilang.</span>`;
}

function renderTrainList(trains) {
  $("trainList").innerHTML = (trains || []).map((t) => {
    const n = pickedTrains.indexOf(t.number);
    const cars = t.cars.map((c) => `${c.type} ${c.free}`).join(", ") || "joy yo'q";
    return `<span class="chip${n >= 0 ? " on" : ""}" data-num="${esc(t.number)}">${n >= 0 ? n + 1 + ". " : ""}${esc(t.dep)} · ${esc(t.number)} · ${esc(cars)}</span>`;
  }).join("");
  $("wTrains").value = pickedTrains.join(", ");
}

function watchLine(w) {
  const names = w.passengers.map((k) => {
    const p = state.passengers.find((x) => x.key === k);
    return ((w.done || []).includes(k) ? "✅ " : "") + (p ? p.fio : "(ro'yxatda yo'q)");
  });
  const hasDisc = w.passengers.some((k) => U.DISCOUNTS[(state.passengers.find((x) => x.key === k) || {}).discount]);
  return `
    <div class="watch">
      <div class="title">#${w.id} · ${esc(w.from)} → ${esc(w.to)} · ${esc(w.date)} <span class="muted">${STATUS[w.status] || w.status}</span></div>
      <div>Poyezdlar: ${esc(w.trains.join(", "))}</div>
      <div>Vagon: ${esc(U.CAR_LABELS[w.car])}; o'rin: ${esc(U.BERTH_LABELS[w.berth])}; ${esc(U.SIDE_LABELS[w.side])}</div>
      <div>Yo'lovchilar: ${esc(names.join("; "))}</div>
      <div class="muted">${esc(w.passengers.length > 1 ? U.MODE_LABELS[U.modeOf(w)] : "Bitta yo'lovchi")}${hasDisc ? "; " + esc(U.NODISC_LABELS[w.noDiscount || "ask"]) : ""}</div>
      <div class="row">
        ${w.status === "active" ? `<button data-act="stop" data-id="${w.id}">To'xtatish</button>` : `<button data-act="start" data-id="${w.id}">Davom ettirish</button>`}
        <button class="danger" data-act="del" data-id="${w.id}">O'chirish</button>
      </div>
    </div>`;
}

function renderWatches() {
  $("watches").innerHTML = state.watches.map(watchLine).join("") || `<p class="muted">Hali kuzatuv yo'q.</p>`;
}

function renderLog() {
  $("log").textContent = (state.log || []).map((l) => `${l.t}  ${l.text}`).join("\n");
}

function renderAll() {
  renderHeader(); renderSettings(); renderPassengers(); renderWatches(); renderLog();
}

// ---------- hodisalar ----------
$("toggle").addEventListener("click", async () => {
  await load();
  if (state.engine.on) {
    await S.set({ engine: { ...state.engine, on: false } });
  } else {
    const tabId = await bg({ type: "ensureTab" });
    await S.set({ engine: { on: true, tabId } });
  }
});

// Ishchi tabni oldinga chiqaradi (u boshqa oynalar ortida qolib ketgan bo'lishi mumkin)
$("showWorker").addEventListener("click", async () => {
  const tabId = await bg({ type: "ensureTab" });
  try {
    const tab = await chrome.tabs.update(tabId, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  } catch (e) {
    $("health").textContent = "⚠️ Ishchi tabni ochib bo'lmadi: " + e.message;
  }
});

$("saveSettings").addEventListener("click", async () => {
  const s = {
    tgToken: $("tgToken").value.trim(),
    tgChat: $("tgChat").value.trim(),
    pollMin: Math.max(1, Number($("pollMin").value) || 2),
    pollMax: Math.max(1, Number($("pollMax").value) || 7),
    holdMin: Math.max(1, Number($("holdMin").value) || 12),
    autoOffer: $("autoOffer").checked,
    sitePhone: $("sitePhone").value.includes("@") ? $("sitePhone").value.trim() : $("sitePhone").value.replace(/\D/g, ""),
    sitePassword: $("sitePassword").value,
  };
  if (s.pollMax < s.pollMin) s.pollMax = s.pollMin;
  await S.set({ settings: s, loginTry: 0 });
  $("settingsMsg").textContent = "Saqlandi";
});

$("testTg").addEventListener("click", async () => {
  $("settingsMsg").textContent = "Yuborilmoqda…";
  const r = await bg({ type: "tg", text: "uzrail kuzatuvchi: sinov xabari ✅" });
  $("settingsMsg").textContent = r && r.ok ? "Yuborildi" : "Xato: " + ((r && r.error) || "javob yo'q");
});

$("sync").addEventListener("click", async () => {
  $("syncMsg").textContent = "Ishchi tab tekshirilmoqda…";
  const problem = await ensureWorker();
  if (problem) return void ($("syncMsg").textContent = problem);
  await S.set({ sync: { status: "pending", at: Date.now() } });
  $("syncMsg").textContent = "Ishchi tabda o'qilmoqda…";
});

$("passengers").addEventListener("change", async (e) => {
  const el = e.target;
  if (!el.dataset.f) return;
  await load();
  const p = state.passengers[Number(el.dataset.i)];
  if (!p) return;
  p[el.dataset.f] = el.dataset.f === "jshshir" ? el.value.replace(/\D/g, "").slice(0, 14) : el.value;
  await S.set({ passengers: state.passengers });
});

$("passPick").addEventListener("click", (e) => {
  const key = e.target.dataset.key;
  if (!key) return;
  if (pickedPass.includes(key)) pickedPass = pickedPass.filter((k) => k !== key);
  else if (pickedPass.length < 4) pickedPass.push(key);
  renderPassPick();
});

$("trainList").addEventListener("click", (e) => {
  const num = e.target.dataset.num;
  if (!num) return;
  pickedTrains = pickedTrains.includes(num) ? pickedTrains.filter((n) => n !== num) : [...pickedTrains, num];
  renderTrainList((state.probe || {}).trains);
});

$("wTrains").addEventListener("change", () => {
  pickedTrains = $("wTrains").value.split(",").map((x) => x.trim().toUpperCase()).filter(Boolean);
  renderTrainList((state.probe || {}).trains);
});

// ---------- stansiya qidiruvi (saytning o'z ro'yxatidan, ishchi tab orqali) ----------
const QUICK = ["TOSHKENT", "URGENCH", "HAZORASP", "SAMARQAND", "BUXORO", "XIVA"];
const SIDES = { from: { input: "wFrom", box: "fromSug" }, to: { input: "wTo", box: "toSug" } };
let stqId = 0;
let stqSide = "from";
let stqTimer = null;

function showSuggestions(side, names, message) {
  const box = $(SIDES[side].box);
  box.innerHTML = message
    ? `<span class="muted">${esc(message)}</span>`
    : names.map((n) => `<span class="chip" data-name="${esc(n)}">${esc(n)}</span>`).join("");
}

function wireStation(side) {
  const input = $(SIDES[side].input);
  const quick = () => showSuggestions(side, QUICK);
  input.addEventListener("focus", () => { if (!input.value.trim()) quick(); });
  input.addEventListener("input", () => {
    clearTimeout(stqTimer);
    const qv = input.value.trim();
    if (qv.length < 2) return quick();
    showSuggestions(side, [], "qidirilmoqda…");
    stqTimer = setTimeout(async () => {
      stqId = Date.now();
      stqSide = side;
      const myId = stqId;
      const problem = await ensureWorker();
      if (myId !== stqId) return;
      if (problem) return showSuggestions(side, [], problem);
      await S.set({ stq: { id: myId, q: qv, status: "pending" } });
      setTimeout(async () => {
        const { stq, status } = await S.get(["stq", "status"]);
        if (myId !== stqId || !stq || stq.id !== myId || stq.status !== "pending") return;
        showSuggestions(side, [], `Ishchi tabdan javob kelmadi (holati: ${status || "noma'lum"}). Ishchi oynani tekshiring: sayt ochiqmi, kirilganmi. Kerak bo'lsa uni qayta yuklang.`);
      }, 20000);
    }, 700); // yozish to'xtagach 700 ms kutib, keyin so'rov yuboriladi
  });
  $(SIDES[side].box).addEventListener("click", (e) => {
    if (!e.target.dataset.name) return;
    input.value = e.target.dataset.name;
    showSuggestions(side, [], "");
    $(SIDES[side].box).innerHTML = "";
  });
}

function readRoute() {
  const from = $("wFrom").value.trim().toUpperCase();
  const to = $("wTo").value.trim().toUpperCase();
  const date = $("wDate").value;
  if (!from || !to || !date) return { error: "Qayerdan, qayerga va sanani to'ldiring" };
  if (from === to) return { error: "Jo'nash va borish stansiyasi bir xil bo'lmasin" };
  if (date < new Date().toISOString().slice(0, 10)) return { error: "O'tgan sana bo'lmasin" };
  return { from, to, date };
}

$("probe").addEventListener("click", async () => {
  const r = readRoute();
  if (r.error) return void ($("probeMsg").textContent = r.error);
  pickedTrains = [];
  renderTrainList([]);
  probeId = Date.now();
  $("probeMsg").textContent = "Ishchi tab tekshirilmoqda…";
  const problem = await ensureWorker();
  if (problem) return void ($("probeMsg").textContent = problem);
  await S.set({ probe: { ...r, id: probeId, status: "pending", tries: 0 } });
  $("probeMsg").textContent = "Ishchi tabda qidirilmoqda… (10–20 soniya)";
});

$("addWatch").addEventListener("click", async () => {
  const r = readRoute();
  const trains = $("wTrains").value.split(",").map((x) => x.trim().toUpperCase()).filter(Boolean);
  let error = r.error;
  if (!error && !trains.length) error = "Kamida bitta poyezd tanlang yoki raqamini yozing";
  if (!error && !pickedPass.length) error = "Kamida bitta yo'lovchi tanlang";
  if (error) return void ($("watchMsg").textContent = error);
  await load();
  const id = state.watches.reduce((m, w) => Math.max(m, w.id), 0) + 1;
  const car = $("wCar").value;
  const watch = {
    id, from: r.from, to: r.to, date: r.date, trains, passengers: [...pickedPass], done: [], status: "active",
    car,
    berth: car === "sv" ? "any" : $("wBerth").value,
    side: car === "plaskart" || car === "any" ? $("wSide").value : "any",
    mode: pickedPass.length === 1 ? "single" : $("wMode").value,
    separate: pickedPass.length === 1 || $("wMode").value !== "all",
    noDiscount: $("wNoDisc").value,
  };
  await S.set({ watches: [...state.watches, watch] });
  pickedTrains = []; pickedPass = [];
  $("watchMsg").textContent = "";
  $("newWatch").open = false;
  renderTrainList([]); renderPassPick();
});

$("watches").addEventListener("click", async (e) => {
  const { act, id } = e.target.dataset;
  if (!act) return;
  await load();
  let watches = state.watches;
  if (act === "del") {
    if (!confirm(`#${id} kuzatuv o'chirilsinmi?`)) return;
    watches = watches.filter((w) => w.id !== Number(id));
  } else {
    watches = watches.map((w) => (w.id === Number(id) ? { ...w, status: act === "stop" ? "stopped" : "active" } : w));
  }
  await S.set({ watches });
});

chrome.storage.onChanged.addListener(async (changes) => {
  await load();
  if (changes.engine || changes.status) renderHeader();
  if (changes.passengers) renderPassengers();
  if (changes.watches || changes.passengers) renderWatches();
  if (changes.log) renderLog();
  if (changes.sync && state.sync && state.sync.status === "done") $("syncMsg").textContent = `${state.sync.count} ta yo'lovchi o'qildi`;
  if (changes.stq) {
    const { stq } = await S.get(["stq"]);
    if (stq && stq.id === stqId && stq.status !== "pending") {
      if (stq.status === "error") showSuggestions(stqSide, [], "Xato: " + stq.error);
      else if (!stq.names.length) showSuggestions(stqSide, [], "Topilmadi. Boshqacha yozib ko'ring (lotin yoki kirill).");
      else showSuggestions(stqSide, stq.names);
    }
  }
  if (changes.probe && state.probe && state.probe.id === probeId) {
    const p = state.probe;
    if (p.status === "done") {
      $("probeMsg").textContent = p.trains.length ? "Poyezdlarni bosish tartibida tanlang" : "Bu sanada poyezd topilmadi";
      renderTrainList(p.trains);
    } else if (p.status === "error") {
      $("probeMsg").textContent = "Xato: " + p.error + ". Poyezd raqamlarini qo'lda yozishingiz mumkin.";
    }
  }
});

(async () => {
  fillSelect("wCar", U.CAR_LABELS, ["plaskart", "kupe", "sv", "any"]);
  fillSelect("wBerth", U.BERTH_LABELS, ["lower", "upper", "any"]);
  fillSelect("wSide", U.SIDE_LABELS, ["any", "no", "only"]);
  fillSelect("wMode", U.MODE_LABELS, ["flex", "single", "all"]);
  wireStation("from");
  wireStation("to");
  await load();
  renderAll();
  bgVersion = await bg({ type: "version" });
  renderHealth();
  setInterval(renderHealth, 3000);
})();
