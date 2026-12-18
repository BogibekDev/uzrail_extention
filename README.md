# uzrail kuzatuvchi (Chrome kengaytmasi)

eticket.uzrailpass.uz saytida joy chiqishini kuzatadi va chiqqanda sizning Chrome'ingizda, sizning loginingiz bilan band qiladi. Shaxsiy foydalanish uchun.

## O'rnatish

1. Chrome'da `chrome://extensions` ni oching.
2. O'ng yuqorida **Developer mode**ni yoqing.
3. **Load unpacked** → shu papkani (`uzrail-extension`) tanlang.
4. Kengaytma belgisini bosing: kichik oyna ochiladi (ishga tushirish, to'xtatish, holat, kuzatuvlar). To'liq panel uchun undagi «Sozlash ↗» tugmasini bosing.

Kodni o'zgartirsangiz, `chrome://extensions` sahifasida kengaytmaning yangilash (↻) tugmasini bosing va ishchi tabni qayta yuklang.

## Ishlatish

1. **Sozlamalar**: Telegram bot tokeni va chat ID'ni yozing, «Saqlash», keyin «sinov xabari» bilan tekshiring.
2. **Ishga tushirish**: shu Chrome oynasida fonda yangi tab (ishchi tab) ochiladi; kirilgan sayt tabi allaqachon bo'lsa, o'sha ishlatiladi. Panel tepasidagi «Ishchi tabni ko'rsatish» tugmasi uni oldinga chiqaradi. Unda saytga o'zingiz kiring. Sozlamalarga sayt logini va parolini yozsangiz, sessiya tugaganda kengaytma o'zi qayta kiradi (5 daqiqada ko'pi bilan bir urinish).
3. **Yo'lovchilar → Saytdan yangilash**: ro'yxat saytdagi «Mening sayohatdagi hamrohlarim» bo'limidan o'qiladi. Kerakli yo'lovchiga chegirma turi (talaba / nafaqa) va JSHSHIRni yozing. Yangi yo'lovchini saytning o'zida qo'shasiz.
4. **Yangi kuzatuv**: stansiyalarni saytdagi nomi bilan yozing (TOSHKENT, URGENCH, HAZORASP…), sanani tanlang, «Poyezdlarni saytdan o'qish»ni bosing, poyezdlar va yo'lovchilarni bosish tartibida tanlang.

Joy chiqqanda kengaytma ishchi tabda: poyezd → joy → saqlangan yo'lovchi → chegirma (JSHSHIR) → «Joylarni band qilish» → «Tasdiqlash» → «Shaxsiy» va oferta → to'lov sahifasi. Shu yerda to'xtaydi va Telegram'ga xabar yuboradi. Kartani o'zingiz kiritasiz, keyin sahifaning chap pastidagi oynachada «To'ladim» yoki «To'lamadim»ni bosasiz.

## Muhim

- **Ishchi tab ochiq turishi kerak.** Uni yopmang; Mac uxlasa kuzatuv to'xtaydi. Chrome'ning Memory Saver rejimi fondagi tabni «uxlatib» qo'yishi mumkin: Settings → Performance → «Always keep these sites active» ro'yxatiga `eticket.uzrailpass.uz` ni qo'shing.
- **Har bir tabda alohida kirish.** Sayt login ma'lumotini tabning o'zida saqlaydi: boshqa tabda kirgan bo'lsangiz ham, yangi ochilgan ishchi oyna login so'raydi. Kengaytma avval allaqachon kirilgan sayt tabini qidirib, uni ishchi tab qilib oladi; topilmasa yangi oyna ochadi va unda kirish kerak bo'ladi.
- **Bitta akkaunt, bitta sessiya.** Shu akkaunt bilan boshqa joydan kirsangiz, ishchi tabdagi sessiya uziladi; kengaytma Telegram'ga «qayta kiring» deb yozadi.
- **Yo'lovchi hujjat raqami bilan bog'lanadi.** Bir xil ismli ikki yo'lovchi bo'lsa ham, kengaytma tanlagandan keyin hujjat raqamini tekshiradi.
- **JSHSHIR, Telegram tokeni va (yozgan bo'lsangiz) sayt paroli** Chrome'ning lokal xotirasida shifrlanmagan holda turadi (`chrome.storage.local`). Kompyuteringizni boshqalarga bermang.
- **Karta** kengaytmada saqlanmaydi va kiritilmaydi.
- Joy band qilingandan keyin xato chiqsa, kengaytma takror band qilmaslik uchun o'sha kuzatuvni to'xtatadi.

## Fayllar

| Fayl | Vazifasi |
|---|---|
| `manifest.json` | Kengaytma tavsifi va ruxsatlari |
| `background.js` | Panelni ochish, ishchi tab, Telegram xabarlari |
| `content.js` | Sayt sahifasida kuzatish va band qilish |
| `lib.js` | Umumiy mantiq: joy qoidalari, nomlarni solishtirish |
| `popup.html`, `popup.js` | Belgi bosilganda ochiladigan kichik oyna |
| `panel.html`, `panel.js`, `panel.css` | To'liq boshqaruv paneli |

## Holati

Saytda sinalgan (2026-12-18, kengaytma ishlatadigan bosish va yozish usuli bilan): stansiya qidiruvi va tanlash, sana, «Izlash», poyezdlar ro'yxatini o'qish, poyezdni tanlash, vagon turi va joy tanlash, «Davom etish», saqlangan yo'lovchini tanlash va hujjat raqamini tekshirish, «Men talabaman» → JSHSHIR oynasi.

Hali sinalmagan: JSHSHIR yuborilgandan keyingi javob, «Joylarni band qilish»dan to'lov sahifasigacha bo'lgan qadamlar (ular Python botda Playwright bilan o'tgan), avtomatik login, nafaqa belgisi. Xatolar panel pastidagi **Jurnal**da va Telegram'da ko'rinadi.
