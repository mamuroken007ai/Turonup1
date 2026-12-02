# TuronUp Omni — haqiqiy versiya (admin panel + Telegram + Claude konnektor)

## Fayllar
| Fayl | Vazifasi |
|---|---|
| `index.html` | Admin panel (token bilan kiriladi) |
| `api/_db.js` | Umumiy kod: baza, AI, kanallarga yuborish |
| `api/data.js` | Admin panel API |
| `api/telegram.js` | Telegram bot webhook — mijoz xabarlari shu yerga keladi |
| `api/mcp.js` | Claude konnektori (MCP) |
| `schema.sql` | Supabase baza tuzilmasi |
| `logos/` | Rasmiy logolar uchun papka |

---

## 1-qadam. Supabase (baza)
1. supabase.com → GitHub bilan kiring → **New project** → nomi `turonup`, parolni saqlab qo'ying, region: Frankfurt (eu-central-1).
2. Chapdagi **SQL Editor** → **New query** → `schema.sql` ichidagi matnni to'liq tashlang → **Run**. "Success" chiqishi kerak.
3. **Project Settings → API Keys**: **Project URL** va **Secret key** (yoki eski `service_role` key) ni nusxalab oling. Bu kalitni hech kimga bermang.

## 2-qadam. GitHub (eski fayllarni almashtirish)
1. Repodan eski `api/ai.js` ni o'chiring (u endi kerak emas).
2. Shu papkadagi hamma narsani (`index.html`, `api` papkasi, `logos` papkasi, `schema.sql`, `README.md`) Upload files oynasiga **sudrab tashlang** → Commit. Zip'ning o'zini yuklamang.

## 3-qadam. Vercel → Settings → Environment Variables
| Nomi | Qiymati |
|---|---|
| `SUPABASE_URL` | Supabase Project URL |
| `SUPABASE_SERVICE_KEY` | Supabase Secret key |
| `ANTHROPIC_API_KEY` | console.anthropic.com dan |
| `ADMIN_TOKEN` | Admin panel paroli — o'zingiz o'ylab toping, kamida 20 belgi |
| `MCP_KEY` | Claude konnektor kaliti — boshqa uzun maxfiy so'z |

Keyin **Deployments → oxirgisi → ⋯ → Redeploy**.

## 4-qadam. Admin panelga kirish
Saytingizni oching → `ADMIN_TOKEN` ni kiriting → Kirish.
**Sinov chatini ochish** tugmasi bilan AI'ni darhol sinab ko'ring.

## 5-qadam. Telegram botni ulash
1. Telegram'da **@BotFather** → `/newbot` → nom va username bering → token beradi.
2. Admin panel → **Kanallar** → Telegram kartasiga tokenni qo'ying → **Ulash**.
3. Botingizga Telegram'dan yozing — xabar inboxga tushadi, AI 24/7 javob beradi.

## 5.1-qadam. Bildirishnomalarni o'zingizga ulash
1. Botingizga Telegram'dan yozing: `/admin PAROL` (PAROL = Vercel'dagi `ADMIN_TOKEN`). Parolli xabar o'zi o'chadi.
2. Endi bot sizga yozadi: 🔔 yangi mijoz, ⚠️ operator kerak, 💰 sotildi, ✍️ Claude qoralamasi, ❗ yuborilmagan javob.
3. **Mijozga javob:** bildirishnomani bosib turing → Reply → yozing. Javob o'sha mijozga ketadi.
4. Tugmalar: ✅ Yuborish / 🗑 O'chirish (qoralama), 🤖 AI javob bersin, 👤 Men javob beraman, 📂 Panelda ochish.
5. Buyruqlar: `/stats`, `/kutayotganlar`, `/qoralamalar`, `/ai_on`, `/ai_off`, `/hammasi`, `/muhim`, `/stop`.

## 6-qadam. Claude konnektor
1. Admin panel → **Claude konnektor** → manzilni nusxalang.
2. claude.ai → Settings → Connectors → **Add custom connector** → URL'ni qo'ying → Add.
3. Claude'dan so'rang: "TuronUp'da kim javob kutyapti?" yoki "Dilnozaga javob qoralamasini yoz".
Claude faqat qoralama yozadi — mijozga yuborish uchun admin paneldagi **Qoralamalar** bo'limida tasdiqlaysiz.

## 6.1-qadam. Bitta buyruq bilan hamma tarmoqqa video va story
**Telegram kanal:**
1. Botingizni Telegram kanalingizga **admin** qiling ("Post joylash" ruxsati bilan).
2. Admin panel → Kanallar → Telegram → "Kanalga post" → `@kanalim` → Kanalni ulash.

**Telegram story (Premium kerak):**
1. Avval botga `/admin PAROL` yozgan bo'lishingiz kerak.
2. Telegram → Sozlamalar → **Telegram Business** → **Chatbotlar** → botingizni qo'shing → **Storilarni boshqarish** ruxsatini yoqing.
3. Bot "✅ Telegram Business ulandi" deb yozadi.

**Instagram, TikTok, YouTube — HeyGen konnektori orqali:**
1. Claude'da HeyGen konnektori yoqilgan bo'lsin.
2. Claude'ga yozing: "HeyGen'da Instagram, TikTok va YouTube akkauntlarimni ulash havolasini ber" → havolalarni ochib ulang.

**Endi Claude'ga bitta buyruq:**
> HeyGen'da AbuXay Market uchun 20 soniyalik vertikal reklama videosi yasa. Tayyor bo'lgach Instagram Reels, TikTok va YouTube Shorts'ga HeyGen orqali, Telegram kanalimga va 24 soatlik story'ga TuronUp orqali joyla.

Claude videoni yasaydi, joylashdan oldin nima qayerga ketishini bir marta aytib tasdiq so'raydi, keyin hammasiga joylaydi. Har bir joylashdan keyin bot sizga xabar beradi.

**Cheklovlar:** Telegram story video 60 soniyagacha va 30 MB gacha. Kanalga video 50 MB gacha. WhatsApp Status'ga API orqali joylab bo'lmaydi. Facebook sahifa keyingi bosqichda.

## Logolar
Siz yuborgan 6 ta logo `logos` papkasida tayyor turibdi: `tg.png`, `ig.png`, `wa.png`, `fb.png`, `tt.png`, `yt.png`.
Almashtirmoqchi bo'lsangiz, shu nomli faylni yangisi bilan almashtiring.

## Qo'shimcha qulayliklar
- Inboxda **Tayyor javob** ro'yxati — bilim bazasi va katalogdan bir bosishda javob qo'yiladi.
- Lidlar bo'limida **Excel (CSV) yuklab olish**.
- Telegram'dagi "📂 Panelda ochish" tugmasi to'g'ridan-to'g'ri o'sha suhbatni ochadi.

## Keyingi bosqichlar
- Instagram, Facebook, WhatsApp — Meta Developer ilovasi va App Review
- TikTok — Messaging Partner arizasi
- YouTube — izohlarga javob (Google Cloud)

## Xavfsizlik
- `ADMIN_TOKEN`, `MCP_KEY`, Supabase Secret key — faqat Vercel'da turadi, kodga yozilmaydi.
- Anthropic konsolida oylik xarajat limitini qo'ying.
