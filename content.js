// Sayt sahifasida ishlaydigan qism. Faqat "ishchi tab"da harakat qiladi.
// Holat chrome.storage.local da turadi, shuning uchun sahifa qayta yuklansa ham davom etadi.
(() => {
  const U = globalThis.UZ;
  const S = U.store;
  const BASE = "https://eticket.uzrailpass.uz";
  const TRAINS = BASE + "/uz/pages/trains-page";
  const PASSENGERS = BASE + "/uz/cabinet/passengers";
  const KEYS = ["settings", "passengers", "watches", "run", "probe", "sync", "engine", "stq"];

  let myTab = null;
  let busy = false;
  let evaluated = false; // shu yuklanishda natijalar o'qildimi
  let waitUntil = 0;
  let holdShown = "";
  let isWorker = false;

  // ---------- yordamchilar ----------
  const bg = (m) =>
    new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(m, (x) => {
          void chrome.runtime.lastError;
          resolve(x);
        });
      } catch (e) {
        resolve(undefined);
      }
    });
  // Uxlash fon xizmati orqali: yashirin tabda setTimeout sekinlashadi.
  const sleep = async (ms) => {
    const t0 = Date.now();
    const ok = await bg({ type: "sleep", ms });
    if (ok !== "ok" && Date.now() - t0 < ms) await new Promise((r) => setTimeout(r, ms - (Date.now() - t0)));
  };
  const rand = (a, b) => a + Math.random() * (b - a);
  const q = (sel, root = document) => root.querySelector(sel);
  const qa = (sel, root = document) => [...root.querySelectorAll(sel)];
  const visible = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  const text = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : "");
  const here = (part) => location.href.includes(part);
  async function waitFor(fn, ms, every = 200) {
    const end = Date.now() + ms;
    for (;;) {
      const v = fn();
      if (v) return v;
      if (Date.now() >= end) return null;
      await sleep(every);
    }
  }
  function click(el) {
    el.scrollIntoView({ block: "center" });
    for (const type of ["mousedown", "mouseup", "click"]) {
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
    }
  }
  // Maydonga xuddi klaviaturadan terilgandek yozadi: bosish va fokus hodisalari, keyin harfma-harf.
  // Saytning stansiya ro'yxati faqat shunda ochiladi (qiymatni birdaniga qo'yish yetmaydi) - saytda tekshirilgan.
  async function typeInto(el, value) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    click(el);
    el.focus();
    el.dispatchEvent(new FocusEvent("focus"));
    el.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    setter.call(el, "");
    el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward" }));
    let typed = "";
    for (const ch of value) {
      const key = { bubbles: true, cancelable: true, key: ch };
      el.dispatchEvent(new KeyboardEvent("keydown", key));
      el.dispatchEvent(new KeyboardEvent("keypress", key));
      typed += ch;
      setter.call(el, typed);
      el.dispatchEvent(new InputEvent("input", { bubbles: true, data: ch, inputType: "insertText" }));
      el.dispatchEvent(new KeyboardEvent("keyup", key));
      await sleep(40);
    }
  }
  // Ko'rinib turgan, yozuvi aynan `label` bo'lgan element (tugma bo'lsa tugmaning o'zi)
  function byText(label, sel = "button, a, span, div, strong, label") {
    const all = qa(sel).filter((e) => visible(e) && text(e) === label);
    const el = all.find((e) => !all.some((o) => o !== e && e.contains(o))); // eng ichki element
    return el ? el.closest("button") || el : null;
  }
  const toast = () => text(qa(".toast-message, .ngx-toastr, .toast, [role=alert]").find(visible));
  const tg = (t) => bg({ type: "tg", text: t });
  let lastStatus = "";
  async function say(t) {
    if (t !== lastStatus) {
      lastStatus = t;
      await S.set({ status: t });
    }
    showBox(t);
  }
  async function note(t) {
    await U.log(t);
    await say(t);
  }

  // ---------- sahifadagi kichik holat oynasi ----------
  function showBox(message, buttons) {
    let box = q("#uzx-box");
    if (!box) {
      box = document.createElement("div");
      box.id = "uzx-box";
      box.style.cssText =
        "position:fixed;left:12px;bottom:12px;z-index:2147483647;max-width:360px;background:#12202f;color:#fff;" +
        "font:13px/1.4 system-ui,sans-serif;padding:10px 12px;border-radius:10px;box-shadow:0 4px 18px rgba(0,0,0,.35);white-space:pre-wrap";
      document.documentElement.appendChild(box);
    }
    const sig = message + "|" + (buttons || []).map((b) => b[0]).join(",");
    if (box.dataset.sig === sig) return;
    box.dataset.sig = sig;
    box.textContent = "🚆 " + message;
    for (const [label, fn] of buttons || []) {
      const b = document.createElement("button");
      b.textContent = label;
      b.style.cssText = "display:block;width:100%;margin-top:8px;padding:7px;border:0;border-radius:7px;background:#3fbf9f;color:#04281f;font-weight:600;cursor:pointer";
      b.addEventListener("click", fn);
      box.appendChild(b);
    }
  }
  const hideBox = () => q("#uzx-box") && q("#uzx-box").remove();

  // Sahifada Ha/Yo'q so'raydi (Telegram'ga ham xabar boradi); javob bo'lmasa `seconds`dan keyin "yo'q".
  async function ask(question, seconds = 90) {
    let answer = null;
    await tg("❓ " + question + `\n\nBrauzer oynasida ${seconds} soniya ichida javob bering, aks holda to'xtayman.`);
    showBox(question, [
      ["✅ Ha, davom et", () => (answer = true)],
      ["❌ Yo'q, to'xta", () => (answer = false)],
    ]);
    await waitFor(() => answer !== null, seconds * 1000, 300);
    return answer === true;
  }

  // ---------- qidiruv ----------
  async function setStation(selector, name) {
    const inp = q(selector);
    if (!inp) throw new Error("Qidiruv maydoni topilmadi");
    await typeInto(inp, name.slice(0, 30));
    const want = U.normName(name);
    // Avval mashhur stansiyalar ro'yxati chiqadi; kerakli nom paydo bo'lguncha kutamiz.
    const item = await waitFor(() => qa("li.search-trains__dropdown__item").find((li) => U.normName(text(li)) === want), 10000, 250);
    if (!item) {
      const seen = qa("li.search-trains__dropdown__item").map(text).slice(0, 6).join(", ");
      throw new Error(`Saytda «${name}» stansiyasi topilmadi (chiqqanlari: ${seen || "hech narsa"})`);
    }
    click(item);
    await sleep(300);
  }

  async function doSearch(w) {
    if (!here("/pages/trains-page")) {
      location.href = TRAINS;
      await sleep(4000);
      return;
    }
    if (!(await waitFor(() => q(".search-trains__input--from"), 10000))) throw new Error("Qidiruv formasi ochilmadi");
    // Yo'nalish o'zgarmagan bo'lsa (faqat sana boshqa), stansiyalarni qayta termaymiz: sahifada ular turibdi.
    const shown = (sessionStorage.getItem("uzx_search") || "").split("|");
    const sameRoute =
      shown.length === 3 && `${shown[0]}|${shown[1]}` === U.routeKey(w) && q(".search-trains__input--from").value.trim() && q(".search-trains__input--to").value.trim();
    if (!sameRoute) {
      await setStation(".search-trains__input--from", w.from);
      await setStation(".search-trains__input--to", w.to);
    }
    const d = U.dateLabel(w.date);
    // Sana yozuvi ustidagi shaffof qatlam bosishni qabul qiladi.
    click(q("datepicker-adapter .datepicker__modal"));
    if (!(await waitFor(() => q("ngb-datepicker"), 5000))) throw new Error("Kalendar ochilmadi");
    const cell = () =>
      qa("ngb-datepicker .ngb-dp-day:not(.hidden)").find((c) => d.aria.some((a) => (c.getAttribute("aria-label") || "").endsWith(a)));
    for (let i = 0; i < 8 && !cell(); i++) {
      click(q('ngb-datepicker button[aria-label="Next month"]'));
      await sleep(250);
    }
    if (!cell()) throw new Error(`Kalendarda ${w.date} sanasi topilmadi`);
    click(cell().firstElementChild || cell());
    await sleep(200);
    sessionStorage.setItem("uzx_search", U.searchKey(w));
    sessionStorage.setItem("uzx_fresh", "1"); // natijalar «Izlash» bosilib olingan
    click(q('form.search-trains__form button[type="submit"]'));
    await sleep(6000); // odatda sahifa qayta yuklanadi; yuklanmasa natijalarni shu yerda o'qiymiz
    evaluated = false;
  }

  // Sahifada ko'rsatilayotgan natijalar shu qidiruvnikimi
  function shownFor(w) {
    if (!here("/pages/trains-page") || sessionStorage.getItem("uzx_search") !== U.searchKey(w)) return false;
    const page = document.body.innerText.toUpperCase();
    return U.dateLabel(w.date).header.some((h) => page.includes(h));
  }

  function readTrains() {
    const out = [];
    for (const row of qa("li.direction__item")) {
      const lines = row.innerText.split("\n").map((x) => x.trim()).filter(Boolean);
      const numEl = q(".info__value span", row);
      const m = numEl && /^\d{2,4}\S{1,2}$/.test(text(numEl)) ? [0, 0, text(numEl)] : row.innerText.match(/(^|\s)(\d{2,4}[A-ZА-ЯЁ]{1,2})(\s|$)/);
      if (!m) continue;
      const cars = [];
      for (let i = 0; i < lines.length - 1; i++) {
        if (/^\d+$/.test(lines[i + 1]) && !/\d/.test(lines[i])) cars.push({ key: U.carKey(lines[i]), type: lines[i], free: Number(lines[i + 1]) });
      }
      out.push({ number: m[2], dep: lines[0] || "", brand: text(q(".info__badge", row)), cars });
    }
    return out;
  }

  // ---------- kuzatuv ----------
  async function watchTick(st) {
    const active = (st.watches || []).filter((w) => w.status === "active" && U.remaining(w).length);
    if (!active.length) return say("Faol kuzatuv yo'q");
    if (!here("/pages/trains-page")) {
      location.href = TRAINS;
      await sleep(4000);
      return;
    }
    const run = st.run || {};
    if (!evaluated) {
      await waitFor(() => q("li.direction__item"), 8000);
      const shown = active.filter(shownFor);
      if (shown.length) {
        const trains = readTrains();
        for (const w of shown) {
          const need = U.modeOf(w) === "all" ? U.remaining(w).length : 1;
          const stale = (run.stale || {})[w.id];
          const fresh = stale && Date.now() < stale.until ? stale : null;
          const { cand, sig } = U.candidates(trains, w, need, fresh ? fresh.trains || [] : []);
          if (cand.length && !(fresh && fresh.block && fresh.sig === sig)) {
            // Sayt band qilishdan oldin «Izlash» bosilgan bo'lishini talab qiladi (aks holda
            // "poyezdni qaytadan qidiring" deb rad etadi). Sahifa yangilanib olingan natijadan
            // band qilmaymiz: avval qidiruvni «Izlash» bilan qayta bajaramiz.
            if (sessionStorage.getItem("uzx_fresh") === "1") return startBooking(st, w, cand[0], sig, trains);
            await note(`Kuzatuv #${w.id}: ${cand[0]} poyezdida joy chiqdi, qidiruvni yangilab band qilaman`);
            return doSearch(w);
          }
        }
        await say(`${new Date().toLocaleTimeString("uz", { hour12: false })} tekshirildi: mos joy yo'q (${shown.map((w) => "#" + w.id).join(", ")})`);
      }
      evaluated = true;
      const s = { ...U.DEFAULT_SETTINGS, ...(st.settings || {}) };
      waitUntil = Date.now() + rand(Number(s.pollMin) || 2, Number(s.pollMax) || 7) * 1000;
    }
    if (Date.now() < waitUntil) return;
    const rr = ((run.rr || 0) + 1) % active.length;
    await S.set({ run: { ...run, phase: "watch", rr } });
    const next = active[rr];
    if (shownFor(next)) {
      sessionStorage.setItem("uzx_fresh", "0"); // natijalar sahifani yangilash bilan olinadi
      location.reload(); // sahifa o'sha qidiruvni o'zi qayta bajaradi
      await sleep(6000);
    } else {
      await doSearch(next);
    }
  }

  async function startBooking(st, w, train, sig) {
    // Rejimlar: single = faqat navbatdagi bitta yo'lovchi; flex = qolgan hammasi nomzod, nechta joy
    // topilsa shuncha kishiga olinadi (joy tanlashda aniqlanadi); all = hammasi birga.
    const pids = U.modeOf(w) === "single" ? U.remaining(w).slice(0, 1) : U.remaining(w);
    const row = qa("li.direction__item").find((r) => U.normTrain(text(q(".info__value span", r))) === U.normTrain(train) || r.innerText.includes(train));
    const link = row && qa("a", row).find((a) => text(a) === "Poyezdni tanlash");
    if (!link) return;
    const run = { ...(st.run || {}), phase: "seats", watchId: w.id, pids, train, sig, t: Date.now(), reserved: false, notes: [] };
    await S.set({ run });
    await note(`Kuzatuv #${w.id}: ${train} poyezdida joy chiqdi, band qilishni boshladim`);
    click(link);
    await sleep(1500);
  }

  // ---------- band qilish ----------
  async function setPhase(run, phase, extra = {}) {
    const next = { ...run, ...extra, phase, t: Date.now() };
    await S.set({ run: next });
    return next;
  }

  // Bu poyezdda mos joy topilmadi: uni 90 soniya o'tkazib yuboramiz
  async function noSeats(st, run) {
    const old = (run.stale || {})[run.watchId];
    const trains = [...new Set([...(old && Date.now() < old.until ? old.trains || [] : []), run.train])];
    const stale = { ...(run.stale || {}), [run.watchId]: { trains, until: Date.now() + 90000 } };
    await S.set({ run: { rr: run.rr || 0, stale, phase: "watch" } });
    await note(`Kuzatuv #${run.watchId}: ${run.train} poyezdida mos o'rin topilmadi, kuzatishda davom etaman`);
    location.href = TRAINS;
    await sleep(4000);
  }

  async function doSeats(st, run, w) {
    if (!(await waitFor(() => q(".cars__card"), 20000))) throw new Error("Vagonlar ro'yxati ochilmadi");
    const want = run.pids.length; // eng ko'pi bilan shuncha joy kerak
    const least = U.modeOf(w) === "all" ? want : 1; // "birga" rejimda hammasi bitta vagonda bo'lishi shart
    if (U.SITE_CAR_TEXT[w.car]) {
      const typeCard = qa(".car-types__card").find((c) => text(c).toLowerCase().includes(U.SITE_CAR_TEXT[w.car].toLowerCase()));
      if (!typeCard) return noSeats(st, run);
      click(typeCard);
      await sleep(600);
    }
    // i-vagonni ochib, undagi mos bo'sh joylarni qaytaradi
    const openCar = async (i) => {
      const card = qa(".cars__card")[i];
      if (!card) return null;
      click(card);
      await sleep(700);
      if (!(await waitFor(() => q("svg.train-wagon"), 8000))) return null;
      const key = U.carKey(text(q(".car-info__item .fs-medium")));
      if (w.car !== "any" && key !== w.car) return null;
      const free = qa("svg.train-wagon g.seats > g.free:not(.disabled):not(.selected)").map((g) => Number(g.id)).filter((n) => n > 0);
      const ok = free.filter((n) => U.seatOk(key, n, w.berth, w.side)).sort((a, b) => a - b);
      return { card, key, ok };
    };
    // Vagonlarni ko'rib chiqamiz: hammaga yetadigani topilsa o'sha, bo'lmasa eng ko'p mos joyi bori
    const total = qa(".cars__card").length;
    let best = { i: -1, n: 0 };
    for (let i = 0; i < total && best.n < want; i++) {
      const car = await openCar(i);
      const n = car ? Math.min(car.ok.length, want) : 0;
      if (n > best.n) best = { i, n };
    }
    if (best.n < least) return noSeats(st, run);
    // Tanlangan vagonda joylarni belgilaymiz; sayt qo'ymasa, bittadan kamaytirib qayta urinamiz
    for (let count = best.n; count >= least; count--) {
      const car = await openCar(best.i);
      if (!car || car.ok.length < count) continue;
      const chosen = car.ok.slice(0, count);
      for (const seat of chosen) {
        const g = q(`svg.train-wagon g.seats > g[id="${seat}"]`);
        if (g) g.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        await sleep(300);
      }
      if (qa("svg.train-wagon g.seats > g.selected").length !== chosen.length) {
        qa("svg.train-wagon g.seats > g.selected").forEach((g) => g.dispatchEvent(new MouseEvent("click", { bubbles: true })));
        await sleep(300);
        continue;
      }
      const next = qa("button").find((b) => visible(b) && !b.disabled && text(b) === "Davom etish");
      if (!next) throw new Error("«Davom etish» tugmasi faol emas");
      const carNo = text(q("strong", car.card));
      await setPhase(run, "passenger", { car: carNo, seats: chosen, carType: car.key, pids: run.pids.slice(0, count) });
      if (count < want) await note(`Kuzatuv #${run.watchId}: ${count} ta mos joy topildi, navbatdagi ${count} yo'lovchiga olaman; qolganlar uchun kuzatish davom etadi`);
      click(next);
      await sleep(1000);
      return;
    }
    return noSeats(st, run);
  }

  // Sahifada yangi paydo bo'lgan xabarlarni (xato oynachalari, bildirishnomalar) yig'adi.
  // Faqat gap ko'rinishidagi matnlar olinadi (bo'sh joyli, 12+ belgi) va faqat band qilish sahifasida:
  // sayt boshqa sahifaga o'tganda chiziladigan tugma va yozuvlar xabar emas.
  function watchMessages() {
    const found = [];
    const obs = new MutationObserver((list) => {
      if (!here("/cars-page")) return;
      for (const m of list) {
        const nodes = m.type === "characterData" ? [m.target.parentElement] : [...m.addedNodes];
        for (const n of nodes) {
          if (!n || n.nodeType !== 1 || n.id === "uzx-box" || (n.closest && n.closest("#uzx-box"))) continue;
          const t = text(n);
          if (t.length >= 12 && t.length <= 220 && t.includes(" ") && !found.includes(t)) found.push(t);
        }
      }
    });
    obs.observe(document.body, { childList: true, subtree: true, characterData: true });
    return {
      stop() {
        obs.disconnect();
        console.info("uzrail: band qilishdan keyingi sayt xabarlari:", found);
        return found.slice(0, 3).join(" | ").slice(0, 320);
      },
    };
  }

  // i-chipta bloki ichida saqlangan yo'lovchini tanlaydi va hujjat raqami bilan tekshiradi
  async function pickSaved(block, p) {
    const select = q("ng-select.form__select", block);
    if (!select) throw new Error("«saqlangan yo'lovchilar» ro'yxati topilmadi");
    const docInput = q('input[formcontrolname="doc"]', block);
    const tried = new Set();
    for (let attempt = 0; attempt < 6; attempt++) {
      click(q(".ng-select-container", select) || select);
      const options = await waitFor(() => {
        const o = qa(".ng-dropdown-panel .ng-option");
        return o.length ? o : null;
      }, 5000);
      if (!options) throw new Error("Saqlangan yo'lovchilar ro'yxati ochilmadi");
      const idx = options.findIndex((o, n) => !tried.has(n) && U.nameMatches(text(o), p.fio));
      if (idx < 0) break;
      tried.add(idx);
      click(options[idx]);
      await waitFor(() => U.normDoc(docInput && docInput.value).length > 4, 4000);
      if (!p.doc || U.normDoc(docInput && docInput.value) === U.normDoc(p.doc)) return;
    }
    throw new Error(`Saytdagi saqlanganlar ichida «${p.fio}» topilmadi (ro'yxatni yangilang)`);
  }

  async function applyDiscount(block, p, policy, notes) {
    const [title, labelText] = U.DISCOUNTS[p.discount];
    const refuse = async (reason) => {
      const agreed =
        policy === "continue" ? true : policy === "stop" ? false : await ask(`${p.fio} uchun ${title} chegirmasi qo'llanmadi.\nSabab: ${reason}\n\nChegirmasiz (to'liq narxda) davom etaymi?`);
      if (!agreed) throw new Error(`${p.fio}: ${title} chegirmasi qo'llanmadi (${reason}), chegirmasiz davom etilmadi`);
      notes.push(`${p.fio}: CHEGIRMASIZ, to'liq narxda (${reason})`);
    };
    const label = qa(".student__text", block).find((e) => text(e).includes(labelText));
    if (!label) return refuse("sayt bu yo'lovchiga chegirma belgisini ko'rsatmadi");
    click(label);
    const box = await waitFor(() => qa(".modal-layer input.modal-input").find(visible), 8000);
    if (!box) {
      if (p.discount === "pension") return void notes.push(`${p.fio}: nafaqa belgisi bosildi (sayt JSHSHIR so'ramadi)`);
      throw new Error(`«${labelText}» bosildi, lekin JSHSHIR oynasi ochilmadi`);
    }
    if (!p.jshshir) throw new Error(`${p.fio}: sayt JSHSHIR so'rayapti, lekin u kengaytmada saqlanmagan`);
    const modal = box.closest(".modal-layer");
    await typeInto(box, p.jshshir);
    const send = await waitFor(() => qa("button.modal-send", modal).find((b) => !b.disabled), 5000);
    if (!send) throw new Error("JSHSHIR oynasida «Yuborish» tugmasi faollashmadi (raqam 14 ta ekanini tekshiring)");
    click(send);
    // Chegirma qo'llanganini belgining o'zidan tekshiramiz: sayt uni yoqib qo'yadi (input.checked).
    const mark = () => {
      const el = qa(".student__text", block).find((e) => text(e).includes(labelText));
      const input = el && el.closest("label") && q("input", el.closest("label"));
      return { on: !!(input && input.checked), cls: el ? (el.closest("label").className + " / " + ((q(".checkbox-rect", el.closest("label")) || {}).className || "")) : "belgi yo'q" };
    };
    const popupBtn = () => qa("button").find((b) => visible(b) && text(b) === "Davom etish");
    // Javobni kutamiz: xabar oynasi chiqishi, belgi yoqilishi, yoki JSHSHIR oynasi yopilib 8 soniya jim turishi
    let result = "timeout";
    let closedAt = 0;
    for (const end = Date.now() + 30000; Date.now() < end; ) {
      if (popupBtn()) { result = "popup"; break; }
      if (mark().on) { result = "applied"; break; }
      if (!visible(modal)) {
        closedAt = closedAt || Date.now();
        if (Date.now() - closedAt > 8000) { result = "silent"; break; }
      }
      await sleep(250);
    }
    if (result === "timeout") throw new Error(`Sayt ${title} chegirmasi so'roviga javob bermadi` + (toast() ? `: ${toast()}` : ""));

    if (result === "popup") {
      const popup = popupBtn();
      let msg = "";
      for (let node = popup.parentElement, i = 0; node && i < 4 && !msg; node = node.parentElement, i++) {
        msg = text(node).replace("Davom etish", "").trim().slice(0, 300);
      }
      const failed = ["xato", "topilmadi", "mavjud emas", "emas", "rad", "ошибк", "не найден", "error", "not found"].some((k) => msg.toLowerCase().includes(k));
      if (failed) await refuse(`sayt javobi: «${msg || "matn yo'q"}»`);
      click(popup);
      await sleep(800);
      if (visible(modal)) {
        modal.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        await sleep(500);
      }
      if (visible(modal)) throw new Error("JSHSHIR oynasini yopib bo'lmadi");
      if (failed) return;
      if (mark().on) return void notes.push(`${p.fio}: ${title} chegirmasi qo'llandi (sayt javobi: ${msg || "xabar chiqmadi"})`);
      await U.log(`Chegirma belgisi holati: checked=${mark().on}, class=${mark().cls}`);
      return refuse(`sayt «${msg || "xabar chiqmadi"}» dedi, lekin chegirma belgisi yoqilmadi`);
    }
    if (result === "applied") return void notes.push(`${p.fio}: ${title} chegirmasi qo'llandi (belgi yoqildi)`);
    // "silent": oyna yopildi, lekin sayt na xabar berdi, na belgini yoqdi
    await U.log(`Chegirma belgisi holati: checked=${mark().on}, class=${mark().cls}`);
    return refuse("JSHSHIR yuborildi, lekin sayt chegirma qo'llanganini tasdiqlamadi (belgi yoqilmadi)");
  }

  async function doPassengers(st, run, w) {
    const blocks = qa("app-pages-passenger-add");
    if (blocks.length < run.pids.length) throw new Error("Yo'lovchi formalari soni yetarli emas");
    const notes = [...(run.notes || [])];
    for (let i = 0; i < run.pids.length; i++) {
      const p = (st.passengers || []).find((x) => x.key === run.pids[i]);
      if (!p) throw new Error("Kuzatuvdagi yo'lovchi kengaytma ro'yxatida yo'q");
      await pickSaved(blocks[i], p);
      await sleep(400);
      if (U.DISCOUNTS[p.discount]) await applyDiscount(blocks[i], p, w.noDiscount || "ask", notes);
    }
    run = await setPhase(run, "passenger", { notes });
    const reserve = byText("Joylarni band qilish");
    if (!reserve) throw new Error("«Joylarni band qilish» tugmasi topilmadi");
    const seen = watchMessages();
    click(reserve);
    // tasdiqlash sahifasi ochilsa - muvaffaqiyat; sayt boshqa sahifaga qaytarsa - rad etilgan
    const where = await waitFor(() => (here("/confirm-page") ? "ok" : !here("/cars-page") ? "left" : null), 25000);
    const messages = seen.stop();
    if (where !== "ok") {
      if (here("/auth/login")) throw new Error("Saytdagi sessiya tugagan, qayta kiring");
      const back = where === "left" ? " Sayt qidiruv sahifasiga qaytarib yubordi." : "";
      throw new Error("Sayt band qilishni qabul qilmadi." + back + (messages || toast() ? ` Sayt xabari: ${messages || toast()}` : " Sayt xabar ko'rsatmadi."));
    }
    await setPhase(run, "confirm", { reserved: true });
  }

  async function doConfirm(st, run) {
    const s = { ...U.DEFAULT_SETTINGS, ...(st.settings || {}) };
    const ok = await waitFor(() => qa("button").find((b) => visible(b) && text(b) === "Tasdiqlash"), 10000);
    if (!ok) throw new Error("«Tasdiqlash» tugmasi topilmadi");
    click(ok);
    if (!(await waitFor(() => qa("h1,h2,h3,div,span").find((e) => visible(e) && text(e) === "Buyurtmani rasmiylashtirish"), 10000))) {
      throw new Error("To'lov usuli oynasi ochilmadi");
    }
    const personal = byText("Shaxsiy", "strong, span, div, p, label");
    if (!personal) throw new Error("«Shaxsiy» karta varianti topilmadi");
    click(personal);
    await sleep(500);
    if (!s.autoOffer) return enterHold(st, run, "Ofertani o'zingiz belgilab, to'lovni davom ettiring.");
    // To'lash tugmasi: "245 140 so'm to'lash" (summa bilan). Karta variantlari ham tugma va ularda ham
    // "to'lash" so'zi bor, shuning uchun raqam borligini talab qilamiz.
    const payBtn = () => qa("button").find((b) => visible(b) && !b.disabled && /\d[\d\s]*so.m\s+to.lash/i.test(text(b)));
    // Oferta katakchasi: yozuvida "qabul qilaman" bo'lgan eng ichki blok ichidagi checkbox
    const offerBox = () => {
      const holders = qa("label, div").filter((e) => visible(e) && text(e).includes("qabul qilaman") && q("input[type=checkbox]", e));
      const inner = holders.find((e) => !holders.some((o) => o !== e && e.contains(o)));
      return inner ? { holder: inner, input: q("input[type=checkbox]", inner) } : null;
    };
    const offer = await waitFor(offerBox, 4000);
    if (offer && !offer.input.checked) {
      offer.input.click(); // yashirin haqiqiy checkbox
      if (!(await waitFor(payBtn, 2000)) && !offerBox().input.checked) {
        // zaxira: ko'rinib turgan katakchani (checkbox yonidagi element) bosamiz
        const rect = offer.input.nextElementSibling || offer.holder.firstElementChild || offer.holder;
        click(rect);
      }
    }
    const pay = await waitFor(payBtn, 4000);
    if (!pay) return enterHold(st, run, "Ofertani belgilab bo'lmadi: uni o'zingiz belgilab, to'lovni davom ettiring.");
    click(pay);
    if (!(await waitFor(() => here("/pages/payment"), 25000))) throw new Error(toast() || "To'lov sahifasi ochilmadi");
    return enterHold(st, run, "To'lov sahifasi ochiq: kartani kiriting.");
  }

  async function enterHold(st, run, hint) {
    const s = { ...U.DEFAULT_SETTINGS, ...(st.settings || {}) };
    const w = (st.watches || []).find((x) => x.id === run.watchId) || {};
    const names = run.pids.map((k) => ((st.passengers || []).find((p) => p.key === k) || {}).fio || k).join(", ");
    const priceMatch = document.body.innerText.match(/(?:BUYURTMA NARXI|Buyurtma narxi):?\s*([\d\s]{3,})\s*so/i);
    const price = run.price || (priceMatch ? priceMatch[1].replace(/\s+/g, " ").trim() + " so'm" : "");
    const summary =
      `Band qilindi (kuzatuv #${run.watchId})\n${w.from} → ${w.to}, ${w.date}\n` +
      `Poyezd ${run.train}, vagon ${run.car || "?"}, joy ${(run.seats || []).join(", ") || "?"}\nYo'lovchi: ${names}` +
      (price ? `\nNarx: ${price}` : "") +
      (run.notes || []).map((n) => `\nℹ️ ${n}`).join("");
    await setPhase(run, "hold", { holdUntil: run.holdUntil || Date.now() + (Number(s.holdMin) || 12) * 60000, summary, hint, price });
    await U.log(summary.split("\n").join("; "));
    await tg(`🎫 ${summary}\n\n${hint} ${Number(s.holdMin) || 12} daqiqa bor.`);
  }

  async function finishHold(paid) {
    const st = await S.get(KEYS);
    const run = st.run || {};
    const watches = (st.watches || []).map((w) => {
      if (w.id !== run.watchId || !paid) return w;
      const done = [...new Set([...(w.done || []), ...(run.pids || [])])];
      return { ...w, done, status: U.remaining({ ...w, done }).length ? w.status : "finished" };
    });
    await S.set({ watches, run: { rr: run.rr || 0, stale: run.stale || {}, phase: "watch" } });
    await note(paid ? `Kuzatuv #${run.watchId}: chipta olindi deb belgilandi` : `Kuzatuv #${run.watchId}: to'lanmadi, kuzatish davom etadi`);
    if (paid) await tg(`✅ Kuzatuv #${run.watchId}: chipta olindi deb belgilandi.`);
    sessionStorage.removeItem("uzx_search");
    holdShown = "";
    location.href = TRAINS;
  }

  async function holdUI(run) {
    if (Date.now() > (run.holdUntil || 0)) {
      await tg(`⏱ Kuzatuv #${run.watchId}: band qilish muddati o'tdi, to'lanmagan deb hisoblayman.`);
      return finishHold(false);
    }
    const left = Math.max(0, Math.round(((run.holdUntil || 0) - Date.now()) / 60000));
    const msg = `${run.summary || "Band qilingan"}\n\n${run.hint || ""}\n(taxminan ${left} daqiqa qoldi)`;
    if (holdShown === msg) return;
    holdShown = msg;
    showBox(msg, [
      ["✅ To'ladim", () => finishHold(true)],
      ["❌ To'lamadim, kuzatishni davom ettir", () => finishHold(false)],
    ]);
  }

  // Xato: joy band qilingan bo'lsa to'xtab foydalanuvchini kutamiz, aks holda kuzatishga qaytamiz
  async function fail(st, run, e) {
    const msg = String((e && e.message) || e).slice(0, 300);
    if (run.reserved) {
      const watches = (st.watches || []).map((w) => (w.id === run.watchId ? { ...w, status: "stopped" } : w));
      await S.set({ watches });
      await U.log(`Kuzatuv #${run.watchId}: joy band qilindi, lekin keyingi qadamda xato: ${msg}`);
      await tg(`⚠️ Kuzatuv #${run.watchId}: joy saytda BAND QILINDI, lekin to'lov sahifasigacha yetib bo'lmadi (${msg}). Brauzer oynasida qo'lda davom eting. Takror band qilmaslik uchun kuzatuv to'xtatildi.`);
      return enterHold(st, run, `Xato: ${msg}\nQo'lda davom eting. Kuzatuv to'xtatildi.`);
    }
    const stale = { ...(run.stale || {}), [run.watchId]: { trains: [], sig: run.sig, block: true, until: Date.now() + 90000 } };
    await S.set({ run: { rr: run.rr || 0, stale, phase: "watch" } });
    await note(`Kuzatuv #${run.watchId}: band qilib bo'lmadi: ${msg}`);
    await tg(`⚠️ Kuzatuv #${run.watchId}: band qilib bo'lmadi.\n${msg}`);
    sessionStorage.removeItem("uzx_search");
    await sleep(2500);
    location.href = TRAINS;
    await sleep(4000);
  }

  async function booking(st) {
    const run = st.run;
    const w = (st.watches || []).find((x) => x.id === run.watchId);
    try {
      if (!w) throw new Error("Kuzatuv o'chirilgan");
      if (here("/pages/payment")) return await enterHold(st, { ...run, reserved: true }, "To'lov sahifasi ochiq: kartani kiriting.");
      if (here("/confirm-page")) return await doConfirm(st, run.reserved ? run : await setPhase(run, "confirm", { reserved: true }));
      if (here("/cars-page")) {
        const form = qa('input[formcontrolname="lastname"]').find(visible);
        if (form) return await doPassengers(st, run, w);
        if (run.phase === "seats") return await doSeats(st, run, w);
        if (Date.now() - (run.t || 0) > 30000) throw new Error("Yo'lovchi formasi ochilmadi");
        return;
      }
      if (here("/auth/login")) throw new Error("Saytdagi sessiya tugagan, qayta kiring");
      if (Date.now() - (run.t || 0) > 30000) throw new Error("Keyingi sahifa ochilmadi");
    } catch (e) {
      await fail(st, run, e);
    }
  }

  // ---------- panel so'rovlari ----------
  // Saytdagi "Mening sayohatdagi hamrohlarim" jadvalidan yo'lovchilarni o'qiydi
  async function doSync(st) {
    if (!here("/cabinet/passengers")) {
      location.href = PASSENGERS;
      await sleep(4000);
      return;
    }
    await say("Saqlangan yo'lovchilar o'qilmoqda…");
    await waitFor(() => q(".added-passengers tbody tr"), 10000);
    // jadval bo'lib-bo'lib chizilishi mumkin: qatorlar soni o'zgarishdan to'xtaguncha kutamiz
    for (let i = 0, prev = -1; i < 15; i++) {
      const n = qa(".added-passengers tbody tr").length;
      if (n && n === prev) break;
      prev = n;
      await sleep(500);
    }
    const old = st.passengers || [];
    const list = qa(".added-passengers tbody tr").map((tr) => {
      const td = qa("td", tr).map(text);
      const doc = U.normDoc((td[3] || "").split(":").pop());
      const fio = td[0] || "";
      const key = doc || U.normName(fio) + "|" + (td[1] || "");
      const prev = old.find((p) => p.key === key) || {};
      return { key, fio, birth: td[1] || "", doc, discount: prev.discount || "no", jshshir: prev.jshshir || "" };
    }).filter((p) => p.fio);
    await S.set({ passengers: list, sync: { status: "done", at: Date.now(), count: list.length } });
    await note(`Saytdan ${list.length} ta saqlangan yo'lovchi o'qildi`);
    location.href = TRAINS;
    await sleep(4000);
  }

  // Javobni faqat so'rov hali o'sha bo'lsa yozadi: shu orada panel yangi so'rov yuborgan bo'lsa,
  // eski javob uni bosib ketmasligi kerak (yangisi keyingi qadamda bajariladi).
  async function answerStq(r, result) {
    const { stq } = await S.get(["stq"]);
    if (stq && stq.id === r.id) await S.set({ stq: { ...r, ...result } });
  }

  // Panel uchun: stansiya nomini saytning qidiruv maydonidan izlaydi
  async function doStations(st) {
    const r = st.stq;
    try {
      if (!here("/pages/trains-page")) {
        location.href = TRAINS;
        await sleep(4000);
        return;
      }
      await say(`Stansiya qidirilmoqda: ${r.q}`);
      const inp = await waitFor(() => q(".search-trains__input--from"), 10000);
      if (!inp) throw new Error("Qidiruv formasi ochilmadi");
      await typeInto(inp, r.q.slice(0, 30));
      // Avval mashhur stansiyalar chiqadi; natija kelib, ro'yxat o'zgarishdan to'xtaguncha kutamiz.
      await sleep(1200);
      let names = [];
      let prev = null;
      for (let i = 0; i < 12; i++) {
        names = qa("li.search-trains__dropdown__item").map(text).filter(Boolean);
        if (names.length && names.join("|") === prev) break;
        prev = names.join("|");
        await sleep(400);
      }
      sessionStorage.removeItem("uzx_search"); // maydon o'zgardi: kuzatuv qidiruvni qaytadan bajaradi
      await answerStq(r, { status: "done", names: [...new Set(names)].slice(0, 30) });
      await say(`Stansiya qidiruvi tugadi: ${names.length} ta variant`);
    } catch (e) {
      await answerStq(r, { status: "error", error: String((e && e.message) || e).slice(0, 200) });
    }
  }

  // Panel uchun: berilgan yo'nalish va sanadagi poyezdlar ro'yxati
  async function doProbe(st) {
    const p = st.probe;
    try {
      if (shownFor(p)) {
        await waitFor(() => q("li.direction__item"), 8000);
        const { probe: now } = await S.get(["probe"]);
        if (now && now.id === p.id) await S.set({ probe: { ...p, status: "done", trains: readTrains() } });
        return say("Poyezdlar ro'yxati panelga yuborildi");
      }
      if ((p.tries || 0) >= 3) throw new Error("Qidiruv natijasi chiqmadi");
      await S.set({ probe: { ...p, tries: (p.tries || 0) + 1 } });
      await say("Poyezdlar qidirilmoqda…");
      await doSearch(p);
    } catch (e) {
      await S.set({ probe: { ...p, status: "error", error: String((e && e.message) || e).slice(0, 300) } });
    }
  }

  // Sozlamalarda telefon va parol bo'lsa, login sahifasida o'zi kiradi (5 daqiqada ko'pi bilan bir marta).
  async function tryLogin(st) {
    const s = { ...U.DEFAULT_SETTINGS, ...(st.settings || {}) };
    if (!s.sitePhone || !s.sitePassword) return false;
    const { loginTry = 0 } = await S.get(["loginTry"]);
    if (Date.now() - loginTry < 300000) return false; // noto'g'ri parol bilan qayta-qayta urinmaslik uchun
    await S.set({ loginTry: Date.now() });
    await say("Saytga qayta kiryapman…");
    const loginField = () => qa('form input:not([type="password"])').find(visible);
    if (!(await waitFor(loginField, 8000))) return false;
    const isEmail = s.sitePhone.includes("@");
    if (isEmail) {
      // login sahifasida ikkita yorliq bor: TELEFON va POCHTA
      const tab = qa("button, a, div, span, li").find((e) => visible(e) && /^pochta$/i.test(text(e)));
      if (!tab) {
        await note("Avtomatik kirish: «Pochta» yorlig'i topilmadi, o'zingiz kiring");
        return false;
      }
      click(tab);
      await sleep(600);
    }
    const login = loginField();
    const pass = qa('input[type="password"]').find(visible);
    if (!login || !pass) return false;
    await typeInto(login, isEmail ? s.sitePhone.trim() : s.sitePhone.replace(/\D/g, "").slice(-9));
    await sleep(300);
    await typeInto(pass, s.sitePassword);
    const btn = await waitFor(() => qa("button").find((b) => visible(b) && !b.disabled && /^kirish$/i.test(text(b))), 4000);
    if (!btn) {
      await note("Avtomatik kirish: «Kirish» tugmasi faollashmadi, o'zingiz kiring");
      return false;
    }
    click(btn);
    if (await waitFor(() => !here("/auth/login"), 20000, 500)) {
      await S.set({ loginTry: 0 });
      await note("Saytga qayta kirildi");
      return true;
    }
    await note("Avtomatik kirish o'tmadi" + (toast() ? `: ${toast()}` : "") + ". O'zingiz kiring; 5 daqiqadan keyin yana urinaman.");
    return false;
  }

  // ---------- asosiy sikl ----------
  async function step() {
    const st = await S.get(KEYS);
    const engine = st.engine || {};
    if (myTab == null) myTab = await bg({ type: "whoami" });
    if (myTab == null || engine.tabId !== myTab) {
      isWorker = false;
      return hideBox();
    }
    isWorker = true;
    const run = st.run || {};
    if (run.phase === "hold") return holdUI(run);
    if (here("/auth/login")) {
      if (await tryLogin(st)) return;
      await say("Saytga kiring: sessiya tugagan.");
      const last = Number(sessionStorage.getItem("uzx_login_note") || 0);
      if (st.stq && st.stq.status === "pending") {
        await answerStq(st.stq, { status: "error", error: "ishchi tab login so'rayapti. Sayt har bir tabda alohida kirishni talab qiladi: aynan ishchi oynada kiring" });
      }
      if (engine.on && Date.now() - last > 600000) {
        sessionStorage.setItem("uzx_login_note", String(Date.now()));
        await tg("🔑 Saytdagi sessiya tugagan. Ishchi tabda qayta kiring, kuzatuv shundan keyin davom etadi.");
      }
      if (run.phase && run.phase !== "watch") await booking(st);
      return;
    }
    if (run.phase && run.phase !== "watch") return booking(st);
    if (st.sync && st.sync.status === "pending") return doSync(st);
    if (st.stq && st.stq.status === "pending") return doStations(st);
    if (st.probe && st.probe.status === "pending") return doProbe(st);
    if (!engine.on) return say("Kuzatuv to'xtatilgan (panelda ishga tushiring)");
    try {
      await watchTick(st);
    } catch (e) {
      await note("Kuzatuvda xato: " + String((e && e.message) || e).slice(0, 300));
      sessionStorage.removeItem("uzx_search");
      await sleep(5000);
    }
  }

  // fon xizmati skript tirikligini shu orqali tekshiradi
  chrome.runtime.onMessage.addListener((m, sender, send) => {
    if (m && m.type === "ping") send("pong");
  });

  // Yurak urishi: panel shu yozuv orqali ishchi tab tirikligini va versiyasini biladi.
  // Asosiy sikldan alohida ishlaydi, chunki bitta qadam (masalan qidiruv) 10-20 soniya davom etishi mumkin.
  (async function heartbeat() {
    for (;;) {
      if (isWorker) await S.set({ alive: { v: U.VERSION, at: Date.now(), login: here("/auth/login") } });
      await sleep(2000);
    }
  })();

  (async function loop() {
    for (;;) {
      if (!busy) {
        busy = true;
        try {
          await step();
        } catch (e) {
          console.warn("uzrail:", e);
        } finally {
          busy = false;
        }
      }
      await sleep(700);
    }
  })();
})();
