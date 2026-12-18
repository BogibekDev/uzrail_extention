// Umumiy mantiq: content.js va panel.js ikkalasi ham ishlatadi.
(function (root) {
  const CAR_LABELS = { plaskart: "Plaskart", kupe: "Kupe", sv: "SV", sit: "O'tiradigan", any: "Farqi yo'q" };
  const BERTH_LABELS = { any: "Farqi yo'q", lower: "Past", upper: "Yuqori" };
  const SIDE_LABELS = { any: "Yon joy ham bo'ladi", no: "Yon joysiz", only: "Faqat yon joy" };
  const NODISC_LABELS = {
    continue: "chegirma berilmasa ham to'liq narxda olinsin",
    stop: "chegirma berilmasa olinmasin",
    ask: "chegirma berilmasa har safar so'ralsin",
  };
  // Bir nechta yo'lovchi qanday olinadi
  const MODE_LABELS = {
    flex: "Nechta joy chiqsa, navbat bo'yicha shuncha kishiga",
    single: "Bittadan: har bir yo'lovchiga alohida buyurtma",
    all: "Birga: hammaga yetarli joy bitta vagonda chiqquncha kutilsin",
  };
  // eski kuzatuvlarda faqat `separate` bor edi
  const modeOf = (w) => w.mode || (w.separate ? "flex" : "all");
  // yo'lovchining chegirma turi -> [nomi, saytdagi belgi matni]
  const DISCOUNTS = { yes: ["talaba", "Men talabaman"], pension: ["nafaqa", "Men nafaqadaman"] };
  const SITE_CAR_TEXT = { plaskart: "Plaskartli", kupe: "Kupe", sv: "SV" };
  const MONTHS = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"];

  function carKey(text) {
    const t = (text || "").toLowerCase().trim();
    if (t.includes("плац") || t.includes("plas") || t.includes("plats")) return "plaskart";
    if (t.includes("купе") || t.includes("kupe")) return "kupe";
    if (t.startsWith("св") || t.startsWith("sv") || t.includes("люкс")) return "sv";
    return "sit";
  }

  // [o'rin, yon joymi]
  function classify(key, n) {
    if (key === "plaskart") return [n % 2 ? "lower" : "upper", n >= 37];
    if (key === "kupe") return [n % 2 ? "lower" : "upper", false];
    return ["lower", false];
  }

  function seatOk(key, n, berth, side) {
    const [b, isSide] = classify(key, n);
    if (berth !== "any" && b !== berth) return false;
    if (side === "no" && isSide) return false;
    if (side === "only" && !isSide) return false;
    return true;
  }

  function chooseSeats(free, key, berth, side, count) {
    const ok = free.filter((n) => seatOk(key, n, berth, side)).sort((a, b) => a - b);
    return ok.length >= count ? ok.slice(0, count) : [];
  }

  const remaining = (w) => w.passengers.filter((k) => !(w.done || []).includes(k));
  const searchKey = (w) => `${normName(w.from)}|${normName(w.to)}|${w.date}`;
  const routeKey = (w) => `${normName(w.from)}|${normName(w.to)}`;

  // Poyezd raqamini solishtirish uchun: o'xshash belgilar bir xil hisoblanadi (kirill "З" va "3" raqami,
  // lotin va kirill A/А, O/О va h.k.), chunki qo'lda terganda ularni adashtirish oson.
  const LOOKALIKE = { "З": "3", "О": "0", "O": "0", "А": "A", "В": "B", "Е": "E", "К": "K", "М": "M", "Н": "H", "Р": "P", "С": "C", "Т": "T", "Х": "X" };
  const normTrain = (s) => (s || "").toUpperCase().replace(/\s+/g, "").replace(/./g, (c) => LOOKALIKE[c] || c);

  // Yetarli joyi bor poyezdlar (kuzatuvdagi tartibda, saytdagi aniq raqami bilan) va holat imzosi.
  // skip = yaqinda mos joy topilmagan poyezdlar.
  function candidates(trains, w, need, skip) {
    const wanted = w.trains.map(normTrain);
    const skipped = (skip || []).map(normTrain);
    const found = [];
    const sig = [];
    for (const t of trains) {
      const pos = wanted.indexOf(normTrain(t.number));
      if (pos < 0) continue;
      for (const car of t.cars) {
        if (w.car !== "any" && car.key !== w.car) continue;
        sig.push(`${t.number}:${car.key}:${car.free}`);
        if (car.free >= need && !skipped.includes(normTrain(t.number)) && !found.some((f) => f.number === t.number)) found.push({ pos, number: t.number });
      }
    }
    return { cand: found.sort((a, b) => a.pos - b.pos).map((f) => f.number), sig: sig.sort().join(",") };
  }

  function normName(s) {
    return (s || "").toUpperCase().replace(/[ʻʼ’‘`']/g, "").replace(/\s+/g, " ").trim();
  }
  const normDoc = (s) => (s || "").toUpperCase().replace(/[^A-Z0-9А-Я]/g, "");
  const tokens = (s) => normName(s).split(" ").filter(Boolean);
  // Ro'yxatdagi qisqa ism ("BOGIBEK Matyaqubov") to'liq FIO ichida bormi
  const nameMatches = (optionText, fio) => {
    const f = tokens(fio);
    const o = tokens(optionText);
    return o.length > 0 && o.every((x) => f.includes(x));
  };

  function dateLabel(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    const dd = String(d).padStart(2, "0");
    const mon = MONTHS[m - 1];
    // sayt kunni ba'zan "1", ba'zan "01" ko'rinishida yozadi: ikkalasini ham qabul qilamiz
    return {
      y, m, d,
      aria: [...new Set([` ${d}-${mon}, ${y}`, ` ${dd}-${mon}, ${y}`])],
      header: [...new Set([`${dd} ${mon.toUpperCase()}, ${y}`, `${d} ${mon.toUpperCase()}, ${y}`])],
    };
  }

  const mask = (v, keep = 3) => (v ? "•".repeat(Math.max(0, v.length - keep)) + v.slice(-keep) : "—");

  const store = {
    get: (keys) => new Promise((r) => chrome.storage.local.get(keys, r)),
    set: (obj) => new Promise((r) => chrome.storage.local.set(obj, r)),
  };

  async function log(text) {
    const { log: old = [] } = await store.get(["log"]);
    const t = new Date().toLocaleTimeString("uz", { hour12: false });
    await store.set({ log: [{ t, text }, ...old].slice(0, 80) });
  }

  const DEFAULT_SETTINGS = { tgToken: "", tgChat: "", pollMin: 2, pollMax: 7, holdMin: 12, autoOffer: true, sitePhone: "", sitePassword: "" };

  const VERSION = "0.3.6"; // manifest.json dagi versiya bilan bir xil bo'lsin

  root.UZ = {
    VERSION,
    MODE_LABELS, modeOf,
    CAR_LABELS, BERTH_LABELS, SIDE_LABELS, NODISC_LABELS, DISCOUNTS, SITE_CAR_TEXT, MONTHS, DEFAULT_SETTINGS,
    carKey, classify, seatOk, chooseSeats, remaining, searchKey, routeKey, normTrain, candidates, normName, normDoc, nameMatches,
    dateLabel, mask, store, log,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
