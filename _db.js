// TuronUp Omni — umumiy funksiyalar: Supabase baza, AI javob, kanallarga yuborish.
// "_" bilan boshlangani uchun Vercel bu faylni alohida manzil qilmaydi.

const SB = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SK = process.env.SUPABASE_SERVICE_KEY || '';
const STAGES = ['yangi', 'muloqot', 'taklif', 'sotildi', 'yoq'];
const CHN = { tg: 'Telegram', ig: 'Instagram', wa: 'WhatsApp', fb: 'Facebook', tt: 'TikTok', yt: 'YouTube', test: 'Sinov chati' };
const enc = encodeURIComponent;

async function q(path, { method = 'GET', body, prefer } = {}) {
  if (!SB || !SK) throw new Error("SUPABASE_URL yoki SUPABASE_SERVICE_KEY o'rnatilmagan");
  const headers = { apikey: SK, 'Content-Type': 'application/json', Prefer: prefer || 'return=representation' };
  if (!SK.startsWith('sb_')) headers.Authorization = `Bearer ${SK}`;
  const r = await fetch(`${SB}/rest/v1/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text();
  if (!r.ok) throw new Error(`Baza xatosi ${r.status}: ${t.slice(0, 300)}`);
  return t ? JSON.parse(t) : null;
}

async function getSettings() {
  const rows = await q('settings?select=key,value');
  const s = { general: { biz: 'Mening biznesim', ai_on: true } };
  for (const r of rows || []) s[r.key] = r.value;
  return s;
}
async function setSetting(key, value) {
  await q('settings?on_conflict=key', { method: 'POST', body: { key, value }, prefer: 'resolution=merge-duplicates,return=minimal' });
}
async function delSetting(key) {
  await q(`settings?key=eq.${enc(key)}`, { method: 'DELETE', prefer: 'return=minimal' });
}

async function upsertConv(channel, extId, name) {
  const rows = await q('conversations?on_conflict=channel,ext_id', {
    method: 'POST',
    body: { channel, ext_id: String(extId), name: String(name || '').slice(0, 120), updated_at: new Date().toISOString() },
    prefer: 'resolution=merge-duplicates,return=representation'
  });
  return rows[0];
}
async function getConv(id) {
  const r = await q(`conversations?id=eq.${enc(id)}&select=*`);
  if (!r || !r.length) throw new Error('Suhbat topilmadi');
  return r[0];
}
async function updateConv(id, patch) {
  await q(`conversations?id=eq.${enc(id)}`, { method: 'PATCH', body: patch, prefer: 'return=minimal' });
}
async function addMessage(convId, role, text, status = 'sent') {
  const r = await q('messages', { method: 'POST', body: { conversation_id: convId, role, text: String(text).slice(0, 4000), status } });
  await updateConv(convId, { updated_at: new Date().toISOString() });
  return r[0];
}
async function getMessages(convId, limit = 300) {
  return q(`messages?conversation_id=eq.${enc(convId)}&select=id,role,text,status,created_at&order=created_at.asc&limit=${limit}`);
}

// Ro'yxat, oxirgi xabarlar, qoralamalar va statistika — admin panel va Claude uchun bitta manba
async function overview() {
  const [convs, recent, drafts] = await Promise.all([
    q('conversations?select=*&order=updated_at.desc&limit=300'),
    q('messages?select=conversation_id,role,status,text,created_at&order=created_at.desc&limit=3000'),
    q('messages?status=eq.draft&select=id,conversation_id,text,created_at&order=created_at.desc')
  ]);
  const last = {};
  let ai = 0, op = 0;
  for (const m of recent) {
    if (m.status === 'draft') continue;
    if (!last[m.conversation_id]) last[m.conversation_id] = m;
    if (m.role === 'a') ai++;
    if (m.role === 'o') op++;
  }
  for (const c of convs) {
    const l = last[c.id];
    c.last = l ? { role: l.role, text: l.text, at: l.created_at, status: l.status } : null;
    c.waiting = !!(l && l.role === 'c' && !c.handoff);
  }
  return { convs, drafts, stats: { ai, op } };
}

// ---------- AI ----------
async function generateReply(conv, s) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY o'rnatilmagan");
  const [kb, cat, msgs] = await Promise.all([
    q('kb?select=q,a&order=id'),
    q('catalog?select=name,price,details&order=id'),
    q(`messages?conversation_id=eq.${enc(conv.id)}&status=eq.sent&select=role,text&order=created_at.desc&limit=12`)
  ]);
  const biz = (s.general && s.general.biz) || 'Biznes';
  const system = `Sen "${biz}" biznesining 24/7 ishlaydigan AI-sotuvchisisan. Kanal: ${CHN[conv.channel] || conv.channel}.
QOIDALAR: Faqat BILIM BAZASI va KATALOGga tayan; narx, o'lcham yoki faktni o'zingdan to'qima. Javob topilmasa, mijoz shikoyat qilsa yoki odam bilan gaplashmoqchi bo'lsa: handoff=true va muloyim ayt, operator tez orada javob beradi. Mijoz qaysi tilda yozsa (o'zbek, rus, ingliz), o'sha tilda javob ber. 1–3 gap, iliq ohang, oxirida sotuvni davom ettiruvchi savol.
BILIM BAZASI:
${(kb || []).map(k => '- S: ' + k.q + '\n  J: ' + k.a).join('\n') || "(bo'sh)"}
KATALOG:
${(cat || []).map(p => '- ' + p.name + ' — ' + (p.price || '?') + " so'm (" + (p.details || '') + ')').join('\n') || "(bo'sh)"}
Faqat JSON qaytar, boshqa matnsiz: {"reply":"...","handoff":false,"stage":"muloqot","phone":""}
stage: narx so'radi yoki tanlayapti = taklif; buyurtma berdi yoki manzil/telefon yozdi = sotildi; aks holda muloqot. phone: mijoz telefon yozgan bo'lsa.`;
  const dialog = (msgs || []).reverse().map(m => (m.role === 'c' ? 'Mijoz: ' : 'Sotuvchi: ') + m.text).join('\n');
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: process.env.AI_MODEL || 'claude-haiku-5-5',
      max_tokens: 600,
      system,
      messages: [{ role: 'user', content: 'SUHBAT:\n' + dialog + '\n\nSotuvchining keyingi javobini JSON qilib yoz.' }]
    })
  });
  const j = await r.json();
  if (!r.ok) throw new Error('AI xatosi: ' + ((j.error && j.error.message) || r.status));
  const text = (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  try {
    const a = text.indexOf('{'), b = text.lastIndexOf('}');
    const o = JSON.parse(text.slice(a, b + 1));
    if (o && o.reply) return o;
  } catch (e) { /* oddiy matn qaytgan */ }
  return { reply: text.trim(), handoff: false };
}

// ---------- Kanallarga yuborish ----------
async function sendToChannel(conv, text, s) {
  if (conv.channel === 'test') return;
  if (conv.channel === 'tg') {
    if (!s.tg || !s.tg.token) throw new Error('Telegram bot ulanmagan');
    const r = await fetch(`https://api.telegram.org/bot${s.tg.token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: conv.ext_id, text })
    });
    const j = await r.json();
    if (!j.ok) throw new Error('Telegram: ' + j.description);
    return;
  }
  throw new Error((CHN[conv.channel] || conv.channel) + ' hali ulanmagan (rasmiy ruxsat kerak)');
}

// Mijozga AI javob: yozadi, yuboradi, lid bosqichini suradi
async function autoReply(conv, s) {
  const o = await generateReply(conv, s);
  const reply = String(o.reply || '').trim() || 'Rahmat! Operator tez orada javob beradi.';
  let status = 'sent', error = null;
  try { await sendToChannel(conv, reply, s); } catch (e) { status = 'failed'; error = e.message; }
  await addMessage(conv.id, 'a', reply, status);
  const patch = {};
  if (o.handoff) patch.handoff = true;
  const ni = STAGES.indexOf(o.stage), ci = STAGES.indexOf(conv.stage);
  if (ni > ci && ni < 4) patch.stage = o.stage;
  if (o.phone) patch.phone = String(o.phone).slice(0, 30);
  if (Object.keys(patch).length) await updateConv(conv.id, patch);
  return { reply, status, error, ...patch };
}

// Operator yoki tasdiqlangan qoralama xabari
async function sendOperator(conv, text, s) {
  let status = 'sent', error = null;
  try { await sendToChannel(conv, text, s); } catch (e) { status = 'failed'; error = e.message; }
  await addMessage(conv.id, 'o', text, status);
  await updateConv(conv.id, { handoff: false });
  return { status, error };
}

// ---------- Telegram API va egaga bildirishnomalar ----------
async function tgApi(s, method, payload) {
  if (!s.tg || !s.tg.token) return null;
  try {
    const r = await fetch(`https://api.telegram.org/bot${s.tg.token}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
    });
    return await r.json();
  } catch (e) { return null; }
}

async function notifyAdmin(s, text, buttons) {
  if (!s.notify || !s.notify.chat_id) return;
  const payload = { chat_id: s.notify.chat_id, text: String(text).slice(0, 4000), disable_web_page_preview: true };
  if (buttons && buttons.length) payload.reply_markup = { inline_keyboard: buttons };
  await tgApi(s, 'sendMessage', payload);
}

function convButtons(s, conv) {
  const rows = [[
    { text: '🤖 AI javob bersin', callback_data: 'ai:' + conv.id },
    conv.handoff ? { text: "🤖 AI'ga qaytarish", callback_data: 'ho0:' + conv.id } : { text: '👤 Men javob beraman', callback_data: 'ho1:' + conv.id }
  ]];
  if (s.notify && s.notify.host) rows.push([{ text: '📂 Panelda ochish', url: `https://${s.notify.host}/#c${conv.id}` }]);
  return rows;
}

const cut = (t, n = 300) => { t = String(t || ''); return t.length > n ? t.slice(0, n) + '…' : t; };
const TAG = id => `\n\n#${id} — mijozga javob yozish uchun shu xabarga reply qiling`;

// Har qanday kanaldan kelgan mijoz xabari: saqlaydi, AI javob beradi, egaga xabar qiladi
async function handleIncoming(conv, text, s, isNew) {
  await addMessage(conv.id, 'c', text);
  const mode = (s.notify && s.notify.mode) || 'smart';
  let r = null;
  if (s.general && s.general.ai_on !== false && !conv.handoff) {
    try { r = await autoReply(conv, s); } catch (e) { r = { status: 'failed', error: e.message, reply: '' }; }
  }
  const head = `${CHN[conv.channel] || conv.channel} · ${conv.name}`;
  const said = `\n💬 «${cut(text)}»`;
  if (r && r.handoff) {
    await notifyAdmin(s, `⚠️ Operator kerak\n${head}${said}\n🤖 «${cut(r.reply)}»${TAG(conv.id)}`, convButtons(s, { ...conv, handoff: true }));
  } else if (r && r.stage === 'sotildi') {
    await notifyAdmin(s, `💰 Sotildi!\n${head}${r.phone ? ' · ' + r.phone : ''}${said}${TAG(conv.id)}`, convButtons(s, conv));
  } else if (r && r.status === 'failed') {
    await notifyAdmin(s, `❗ Javob yuborilmadi\n${head}${said}\nSabab: ${cut(r.error, 200)}${TAG(conv.id)}`, convButtons(s, conv));
  } else if (isNew || mode === 'all' || !r) {
    const title = isNew ? '🔔 Yangi mijoz' : '💬 Yangi xabar';
    const tail = r ? `\n🤖 «${cut(r.reply)}»` : conv.handoff ? '\n(Suhbat sizda — AI javob bermaydi)' : "\n(AI o'chiq — javobni siz yozing)";
    await notifyAdmin(s, `${title}\n${head}${said}${tail}${TAG(conv.id)}`, convButtons(s, conv));
  }
  return r;
}

// Qoralamani tasdiqlash (admin panel ham, Telegram tugmasi ham shuni ishlatadi)
async function approveDraft(mid, s) {
  const rows = await q(`messages?id=eq.${enc(mid)}&status=eq.draft&select=*`);
  if (!rows.length) throw new Error('Qoralama topilmadi yoki allaqachon yuborilgan');
  const m = rows[0];
  const conv = await getConv(m.conversation_id);
  let status = 'sent', error = null;
  try { await sendToChannel(conv, m.text, s); } catch (e) { status = 'failed'; error = e.message; }
  await q(`messages?id=eq.${enc(m.id)}`, { method: 'PATCH', body: { status, role: 'o', created_at: new Date().toISOString() }, prefer: 'return=minimal' });
  await updateConv(conv.id, { updated_at: new Date().toISOString(), handoff: false });
  return { status, error, conv };
}

// ---------- Telegram kanal va story'ga joylash ----------
const ALLOWED_UPDATES = ['message', 'callback_query', 'business_connection'];

async function fetchMedia(url, maxMb) {
  if (!/^https:\/\//i.test(url || '')) throw new Error("Media manzili https:// bilan boshlanishi kerak");
  const r = await fetch(url);
  if (!r.ok) throw new Error('Faylni yuklab bo\'lmadi: HTTP ' + r.status);
  const buf = await r.arrayBuffer();
  if (buf.byteLength > maxMb * 1024 * 1024) throw new Error(`Fayl ${maxMb} MB dan katta`);
  return buf;
}

async function tgMultipart(s, method, fields, fileField, buf, filename) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null) fd.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
  if (buf) fd.append(fileField, new Blob([buf]), filename);
  const r = await fetch(`https://api.telegram.org/bot${s.tg.token}/${method}`, { method: 'POST', body: fd });
  const j = await r.json();
  if (!j.ok) throw new Error('Telegram: ' + j.description);
  return j;
}

// Kanalga video, rasm yoki matn joylaydi. Avval URL bilan, bo'lmasa faylni o'zi yuklab yuboradi.
async function publishTelegramChannel(s, { media_url, media_type = 'video', caption = '' }) {
  if (!s.tg || !s.tg.token) throw new Error('Telegram bot ulanmagan');
  if (!s.tg_channel || !s.tg_channel.id) throw new Error('Telegram kanal ulanmagan — admin panel → Kanallar');
  const chat_id = s.tg_channel.id;
  const cap = String(caption || '').slice(0, 1024);
  let j;
  if (media_type === 'none' || !media_url) {
    if (!cap) throw new Error("Matn bo'sh");
    j = await tgApi(s, 'sendMessage', { chat_id, text: String(caption).slice(0, 4096) });
    if (!j || !j.ok) throw new Error('Telegram: ' + (j && j.description));
  } else {
    const method = media_type === 'photo' ? 'sendPhoto' : 'sendVideo';
    const field = media_type === 'photo' ? 'photo' : 'video';
    const extra = media_type === 'photo' ? {} : { supports_streaming: true };
    j = await tgApi(s, method, { chat_id, [field]: media_url, caption: cap, ...extra });
    if (!j || !j.ok) {
      const buf = await fetchMedia(media_url, 49);
      j = await tgMultipart(s, method, { chat_id, caption: cap, ...extra }, field, buf, media_type === 'photo' ? 'post.jpg' : 'post.mp4');
    }
  }
  const mid = j.result && j.result.message_id;
  const link = s.tg_channel.username ? `https://t.me/${s.tg_channel.username}/${mid}` : null;
  await notifyAdmin(s, `📢 Telegram kanalga joylandi: ${s.tg_channel.title}${link ? '\n' + link : ''}`);
  return { ok: true, message_id: mid, link };
}

// Story: Telegram Business orqali egasining akkauntiga (Premium kerak)
async function postTelegramStory(s, { media_url, media_type = 'video', caption = '', hours = 24 }) {
  if (!s.tg || !s.tg.token) throw new Error('Telegram bot ulanmagan');
  const b = s.tg_business;
  if (!b || !b.id || !b.enabled) throw new Error("Story uchun botni Telegram Business'ga ulang: Sozlamalar → Telegram Business → Chatbotlar (Premium kerak)");
  if (!b.can_stories) throw new Error("Botga \"Storilarni boshqarish\" ruxsatini bering: Telegram Business → Chatbotlar");
  const period = { 6: 21600, 12: 43200, 24: 86400, 48: 172800 }[Number(hours)] || 86400;
  const isPhoto = media_type === 'photo';
  const buf = await fetchMedia(media_url, isPhoto ? 10 : 30);
  const content = isPhoto ? { type: 'photo', photo: 'attach://media' } : { type: 'video', video: 'attach://media' };
  const j = await tgMultipart(s, 'postStory', { business_connection_id: b.id, content, active_period: period, caption: String(caption || '').slice(0, 2048) || undefined }, 'media', buf, isPhoto ? 'story.jpg' : 'story.mp4');
  await notifyAdmin(s, `📸 Telegram story joylandi (${period / 3600} soat)`);
  return { ok: true, story_id: j.result && j.result.id, hours: period / 3600 };
}

function isAdmin(req) {
  const t = process.env.ADMIN_TOKEN;
  return !!t && req.headers['x-admin-token'] === t;
}
function readBody(req) {
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  return b || {};
}

module.exports = {
  q, enc, STAGES, CHN, getSettings, setSetting, delSetting, upsertConv, getConv, updateConv,
  addMessage, getMessages, overview, generateReply, sendToChannel, autoReply, sendOperator, isAdmin, readBody,
  tgApi, notifyAdmin, convButtons, handleIncoming, approveDraft, cut,
  ALLOWED_UPDATES, publishTelegramChannel, postTelegramStory
};
