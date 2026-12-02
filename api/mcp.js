// TuronUp Omni — Claude uchun MCP konnektor (Streamable HTTP, JSON-RPC 2.0).
// Claude'da: Settings → Connectors → Add custom connector → https://SAYTINGIZ/api/mcp?key=MCP_KEY
// Xavfsizlik: Claude mijozga to'g'ridan-to'g'ri yubora olmaydi — faqat qoralama yozadi, egasi admin panelda tasdiqlaydi.
const D = require('./_db');

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const obj = (properties = {}, required = []) => ({ type: 'object', properties, required });
const str = d => ({ type: 'string', description: d });
const num = d => ({ type: 'number', description: d });

const TOOLS = [
  { name: 'get_stats', description: 'TuronUp umumiy statistikasi: suhbatlar soni kanallar va lid bosqichlari bo\'yicha, javob kutayotganlar, AI va operator javoblari, qoralamalar.', inputSchema: obj() },
  { name: 'list_conversations', description: 'Mijozlar bilan suhbatlar ro\'yxati (eng yangisi birinchi). Kanal, bosqich yoki faqat javob kutayotganlar bo\'yicha filtrlash mumkin.', inputSchema: obj({ channel: str('tg, ig, wa, fb, tt, yt yoki test'), stage: str('yangi, muloqot, taklif, sotildi, yoq'), waiting_only: { type: 'boolean', description: 'Faqat javob kutayotganlar' }, limit: num('Nechta (standart 30, ko\'pi 100)') }) },
  { name: 'get_conversation', description: 'Bitta suhbatning to\'liq yozishmasi va lid ma\'lumotlari.', inputSchema: obj({ conversation_id: num('Suhbat ID') }, ['conversation_id']) },
  { name: 'create_draft_reply', description: 'Mijozga javob QORALAMASINI yozadi. Mijozga darhol yuborilmaydi: biznes egasi Telegram\'dagi tugma yoki admin paneldagi "Qoralamalar" bo\'limi orqali tasdiqlaganda yuboriladi.', inputSchema: obj({ conversation_id: num('Suhbat ID'), text: str('Javob matni') }, ['conversation_id', 'text']) },
  { name: 'list_drafts', description: 'Tasdiq kutayotgan javob qoralamalari.', inputSchema: obj() },
  { name: 'update_lead_stage', description: 'Lid bosqichini o\'zgartiradi.', inputSchema: obj({ conversation_id: num('Suhbat ID'), stage: str('yangi, muloqot, taklif, sotildi, yoq') }, ['conversation_id', 'stage']) },
  { name: 'list_knowledge', description: 'AI javob berishda tayanadigan bilim bazasidagi savol-javoblar.', inputSchema: obj() },
  { name: 'add_knowledge', description: 'Bilim bazasiga yangi savol-javob qo\'shadi. AI keyingi javoblarda undan foydalanadi.', inputSchema: obj({ question: str('Savol'), answer: str('Javob') }, ['question', 'answer']) },
  { name: 'list_catalog', description: 'Mahsulotlar katalogi (nom, narx, tavsif).', inputSchema: obj() },
  { name: 'get_publish_targets', description: "Qaysi joylarga video/post/story joylash mumkinligini ko'rsatadi: Telegram kanal va Telegram story (TuronUp orqali). Instagram, TikTok va YouTube uchun HeyGen konnektorining publish_video_to_social_platforms tool'idan foydalaning.", inputSchema: obj() },
  { name: 'publish_to_telegram_channel', description: "Biznesning Telegram kanaliga video, rasm yoki matnli post joylaydi. Faqat biznes egasi aniq so'raganda ishlating. media_url — ochiq https manzil (masalan HeyGen videosining video_url'i).", inputSchema: obj({ media_url: str('Video yoki rasmning https manzili (matnli post uchun bo\'sh qoldiring)'), media_type: { type: 'string', enum: ['video', 'photo', 'none'], description: 'video, photo yoki none (faqat matn)' }, caption: str('Post matni (media bilan 1024 belgigacha)') }, ['media_type']) },
  { name: 'post_telegram_story', description: "Egasining Telegram akkauntiga story joylaydi (Telegram Business orqali, Premium kerak). Faqat egasi aniq so'raganda ishlating. Video story 60 soniyagacha, 30 MB gacha.", inputSchema: obj({ media_url: str('Video yoki rasmning https manzili'), media_type: { type: 'string', enum: ['video', 'photo'] }, caption: str('Story matni (ixtiyoriy)'), hours: { type: 'number', enum: [6, 12, 24, 48], description: 'Story necha soat turadi (standart 24)' } }, ['media_url', 'media_type']) },
  { name: 'add_catalog_item', description: 'Katalogga yangi mahsulot qo\'shadi.', inputSchema: obj({ name: str('Mahsulot nomi'), price: str("Narx, so'm"), details: str("O'lcham, rang, tavsif") }, ['name']) }
];

const short = c => ({ id: c.id, channel: D.CHN[c.channel] || c.channel, name: c.name, stage: c.stage, handoff_to_operator: c.handoff, phone: c.phone || null, waiting_for_reply: c.waiting, last_message: c.last ? { from: c.last.role === 'c' ? 'mijoz' : c.last.role === 'a' ? 'AI' : 'operator', text: c.last.text, at: c.last.at } : null });

async function call(name, a) {
  switch (name) {
    case 'get_stats': {
      const o = await D.overview();
      const by = (f) => o.convs.reduce((m, c) => (m[f(c)] = (m[f(c)] || 0) + 1, m), {});
      return { conversations: o.convs.length, by_channel: by(c => D.CHN[c.channel] || c.channel), by_stage: by(c => c.stage), waiting_for_reply: o.convs.filter(c => c.waiting).length, handed_to_operator: o.convs.filter(c => c.handoff).length, ai_replies: o.stats.ai, operator_replies: o.stats.op, drafts_pending: o.drafts.length };
    }
    case 'list_conversations': {
      const o = await D.overview();
      let L = o.convs;
      if (a.channel) L = L.filter(c => c.channel === a.channel);
      if (a.stage) L = L.filter(c => c.stage === a.stage);
      if (a.waiting_only) L = L.filter(c => c.waiting);
      return L.slice(0, Math.min(Number(a.limit) || 30, 100)).map(short);
    }
    case 'get_conversation': {
      const [c, msgs] = await Promise.all([D.getConv(a.conversation_id), D.getMessages(a.conversation_id, 200)]);
      return { id: c.id, channel: D.CHN[c.channel] || c.channel, name: c.name, stage: c.stage, phone: c.phone, handoff_to_operator: c.handoff, messages: msgs.map(m => ({ from: m.role === 'c' ? 'mijoz' : m.role === 'a' ? 'AI' : 'operator', text: m.text, status: m.status, at: m.created_at })) };
    }
    case 'create_draft_reply': {
      const t = String(a.text || '').trim();
      if (!t) throw new Error("Matn bo'sh");
      const c = await D.getConv(a.conversation_id);
      const m = await D.addMessage(c.id, 'o', t, 'draft');
      const s = await D.getSettings();
      await D.notifyAdmin(s, `✍️ Claude javob qoralamasi\n${D.CHN[c.channel] || c.channel} · ${c.name}\n«${D.cut(t, 1500)}»\n\n#${c.id}`,
        [[{ text: '✅ Yuborish', callback_data: 'ap:' + m.id }, { text: "🗑 O'chirish", callback_data: 'rj:' + m.id }]]);
      return { draft_id: m.id, conversation: c.name, note: s.notify ? "Qoralama saqlandi va egasiga Telegram'da tasdiqlash tugmalari bilan yuborildi. Egasi tasdiqlagach mijozga ketadi." : "Qoralama saqlandi. Mijozga egasi admin paneldagi Qoralamalar bo'limida tasdiqlagandan keyin yuboriladi." };
    }
    case 'list_drafts': {
      const o = await D.overview();
      const names = Object.fromEntries(o.convs.map(c => [c.id, c.name]));
      return o.drafts.map(d => ({ draft_id: d.id, conversation_id: d.conversation_id, customer: names[d.conversation_id] || null, text: d.text, at: d.created_at }));
    }
    case 'update_lead_stage': {
      if (!D.STAGES.includes(a.stage)) throw new Error('Bosqich: ' + D.STAGES.join(', '));
      await D.getConv(a.conversation_id);
      await D.updateConv(a.conversation_id, { stage: a.stage });
      return { ok: true, conversation_id: a.conversation_id, stage: a.stage };
    }
    case 'list_knowledge':
      return (await D.q('kb?select=id,q,a&order=id')).map(k => ({ id: k.id, question: k.q, answer: k.a }));
    case 'add_knowledge': {
      const qq = String(a.question || '').trim(), aa = String(a.answer || '').trim();
      if (!qq || !aa) throw new Error('Savol va javob kerak');
      const r = await D.q('kb', { method: 'POST', body: { q: qq.slice(0, 500), a: aa.slice(0, 2000) } });
      return { ok: true, id: r[0].id };
    }
    case 'list_catalog':
      return D.q('catalog?select=id,name,price,details&order=id');
    case 'add_catalog_item': {
      const n = String(a.name || '').trim();
      if (!n) throw new Error('Mahsulot nomi kerak');
      const r = await D.q('catalog', { method: 'POST', body: { name: n.slice(0, 200), price: String(a.price || '').slice(0, 50), details: String(a.details || '').slice(0, 500) } });
      return { ok: true, id: r[0].id };
    }
    case 'get_publish_targets': {
      const s = await D.getSettings();
      return {
        telegram_channel: s.tg_channel ? { ready: true, title: s.tg_channel.title, username: s.tg_channel.username || null } : { ready: false, how: "Admin panel → Kanallar → Telegram kanal: botni kanalga admin qiling va kanal manzilini kiriting" },
        telegram_story: s.tg_business && s.tg_business.enabled && s.tg_business.can_stories ? { ready: true, account: s.tg_business.name } : { ready: false, how: "Telegram → Sozlamalar → Telegram Business → Chatbotlar → botni qo'shing va \"Storilarni boshqarish\" ruxsatini bering (Premium kerak)" },
        instagram_tiktok_youtube: "HeyGen konnektori orqali: get_publish_fields → publish_video_to_social_platforms (Instagram Reels, TikTok, YouTube Shorts)",
        not_available: "Facebook sahifa va WhatsApp Status hali ulanmagan (WhatsApp statusga API orqali joylab bo'lmaydi)"
      };
    }
    case 'publish_to_telegram_channel':
      return D.publishTelegramChannel(await D.getSettings(), a);
    case 'post_telegram_story':
      return D.postTelegramStory(await D.getSettings(), a);
    default:
      throw Object.assign(new Error("Noma'lum tool: " + name), { rpc: -32602 });
  }
}

async function handle(m) {
  const isRequest = m && m.id !== undefined && m.id !== null;
  if (!m || m.jsonrpc !== '2.0' || !m.method) return isRequest ? err(m.id, -32600, 'Invalid Request') : null;
  if (!isRequest) return null; // notifications/initialized va boshqa bildirishnomalar
  switch (m.method) {
    case 'initialize': {
      const v = m.params && m.params.protocolVersion;
      return ok(m.id, {
        protocolVersion: VERSIONS.includes(v) ? v : VERSIONS[1],
        capabilities: { tools: {} },
        serverInfo: { name: 'turonup-omni', version: '1.0.0' },
        instructions: "TuronUp Omni CRM: mijozlar suhbatlari (Telegram, Instagram, WhatsApp, Facebook, TikTok, YouTube), lidlar, bilim bazasi va katalog. Mijozga javobni faqat qoralama sifatida yozing — egasi tasdiqlaydi. Kontent joylash: egasi 'hamma tarmoqqa joyla' desa, avval get_publish_targets'ni chaqiring; Instagram, TikTok, YouTube uchun HeyGen konnektoridan (publish_video_to_social_platforms), Telegram kanal va story uchun shu konnektordan foydalaning. Ochiq joylashdan oldin nimani qayerga joylashingizni egaga bir marta qisqa aytib, tasdig'ini oling."
      });
    }
    case 'ping': return ok(m.id, {});
    case 'tools/list': return ok(m.id, { tools: TOOLS });
    case 'tools/call': {
      const p = m.params || {};
      if (!TOOLS.some(t => t.name === p.name)) return err(m.id, -32602, "Noma'lum tool: " + p.name);
      try {
        const r = await call(p.name, p.arguments || {});
        return ok(m.id, { content: [{ type: 'text', text: JSON.stringify(r, null, 2) }] });
      } catch (e) {
        return ok(m.id, { content: [{ type: 'text', text: 'Xato: ' + e.message }], isError: true });
      }
    }
    default: return err(m.id, -32601, 'Method not found: ' + m.method);
  }
}
const ok = (id, result) => ({ jsonrpc: '2.0', id, result });
const err = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });

module.exports = async (req, res) => {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Faqat POST' }); }
  const key = process.env.MCP_KEY;
  if (!key || (req.query && req.query.key) !== key) return res.status(401).json({ error: 'Kalit noto\'g\'ri' });
  let body;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; } catch (e) { return res.status(400).json(err(null, -32700, 'Parse error')); }
  const batch = Array.isArray(body);
  const out = [];
  for (const m of (batch ? body : [body])) { const r = await handle(m); if (r) out.push(r); }
  if (!out.length) return res.status(202).end();
  res.setHeader('Content-Type', 'application/json');
  return res.status(200).send(JSON.stringify(batch ? out : out[0]));
};

module.exports._handle = handle; // sinov uchun
