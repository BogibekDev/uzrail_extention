// Fon xizmati: panelni ochadi, ishchi tabni boshqaradi, Telegram'ga xabar yuboradi,
// va content.js uchun "uxlash" taymerini beradi (yashirin tabda sahifa taymerlari sekinlashadi).
const TRAINS_URL = "https://eticket.uzrailpass.uz/uz/pages/trains-page";
const get = (keys) => new Promise((r) => chrome.storage.local.get(keys, r));
const set = (obj) => new Promise((r) => chrome.storage.local.set(obj, r));

// Kengaytma belgisi bosilganda popup.html ochiladi (manifest.json); to'liq panel o'sha yerdagi «Sozlash» tugmasidan.

async function sendTelegram(text) {
  const { settings = {} } = await get(["settings"]);
  if (!settings.tgToken || !settings.tgChat) return { ok: false, error: "Telegram token yoki chat ID kiritilmagan" };
  try {
    const r = await fetch(`https://api.telegram.org/bot${settings.tgToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: settings.tgChat, text }),
    });
    const j = await r.json();
    return j.ok ? { ok: true } : { ok: false, error: j.description || `HTTP ${r.status}` };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

function ping(tabId) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 1500);
    try {
      chrome.tabs.sendMessage(tabId, { type: "ping" }, (answer) => {
        void chrome.runtime.lastError;
        clearTimeout(timer);
        resolve(answer === "pong");
      });
    } catch (e) {
      clearTimeout(timer);
      resolve(false);
    }
  });
}

// Kengaytma o'rnatilganda yoki yangilanganda ishchi tabni qayta yuklaymiz (yangi skript ishga tushishi uchun).
chrome.runtime.onInstalled.addListener(async () => {
  const { engine = {} } = await get(["engine"]);
  if (engine.tabId == null) return;
  try {
    await chrome.tabs.reload(engine.tabId);
  } catch (e) {
    await set({ engine: { on: false, tabId: null } });
  }
});

// Ishchi tab: kengaytma faqat shu tabda saytni boshqaradi.
const SITE_TABS = "https://eticket.uzrailpass.uz/*";
const onLogin = (tab) => (tab.url || "").includes("/auth/login");

// Sayt login tokenini har bir tabning o'zida saqlaydi: boshqa tabda kirilgan bo'lsa ham yangi tab
// login so'raydi. Shuning uchun avval allaqachon kirilgan sayt tabini ishchi tab qilib olamiz.
async function ensureTab() {
  const { engine = {} } = await get(["engine"]);
  let current = null;
  if (engine.tabId != null) {
    try {
      current = await chrome.tabs.get(engine.tabId);
    } catch (e) {
      current = null; // tab yopilgan
    }
  }
  if (!current || onLogin(current)) {
    const tabs = await chrome.tabs.query({ url: SITE_TABS });
    const loggedIn = tabs.find((t) => !onLogin(t) && (!current || t.id !== current.id));
    if (loggedIn) current = loggedIn;
  }
  if (current) {
    if (current.id !== engine.tabId) await set({ engine: { ...engine, tabId: current.id } });
    // Kengaytma yangilangandan keyin eski tabdagi skript "o'lik" qoladi: javob bermasa tabni qayta yuklaymiz.
    if (!(await ping(current.id))) await chrome.tabs.reload(current.id);
    return current.id;
  }
  // Yangi oyna emas: siz ishlayotgan Chrome oynasida, fonda yangi tab ochiladi.
  const tab = await chrome.tabs.create({ url: TRAINS_URL, active: false });
  await set({ engine: { ...engine, tabId: tab.id } });
  return tab.id;
}

// Qo'riqchi: internet uzilganda yoki kompyuter uyqudan turganda ishchi tab xato sahifasida qolib ketishi
// mumkin (u yerda skript ishlamaydi). Har daqiqada tekshiramiz: kuzatuv yoqiq, lekin ishchi tab 45 soniyadan
// beri "tirikman" demagan bo'lsa, saytni qayta ochamiz. To'lov kutilayotgan bo'lsa tegmaymiz.
chrome.alarms.create("watchdog", { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== "watchdog") return;
  const { engine = {}, alive, run = {} } = await get(["engine", "alive", "run"]);
  if (!engine.on || engine.tabId == null || run.phase === "hold") return;
  if (alive && Date.now() - alive.at < 45000) return;
  try {
    await chrome.tabs.update(engine.tabId, { url: TRAINS_URL });
    await set({ status: "Ishchi tab javob bermadi: sayt qayta ochildi" });
  } catch (e) {
    await set({ engine: { on: false, tabId: null }, status: "Ishchi tab yopilgan, kuzatuv to'xtadi" });
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const { engine = {} } = await get(["engine"]);
  if (engine.tabId === tabId) await set({ engine: { on: false, tabId: null }, status: "Ishchi tab yopildi, kuzatuv to'xtadi" });
});

chrome.runtime.onMessage.addListener((m, sender, send) => {
  if (m.type === "version") {
    send(chrome.runtime.getManifest().version);
    return;
  }
  if (m.type === "whoami") {
    send(sender.tab ? sender.tab.id : null);
    return;
  }
  if (m.type === "sleep") {
    setTimeout(() => send("ok"), Math.min(Math.max(m.ms || 0, 0), 25000));
    return true;
  }
  if (m.type === "tg") {
    sendTelegram(m.text).then(send);
    return true;
  }
  if (m.type === "ensureTab") {
    ensureTab().then(send);
    return true;
  }
});
