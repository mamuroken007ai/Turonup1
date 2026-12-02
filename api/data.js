// TuronUp Omni — admin panel API. Har bir so'rovda x-admin-token sarlavhasi kerak.
const crypto = require('crypto');
const D = require('./_db');

module.exports = async (req, res) => {
  if (!D.isAdmin(req)) return res.status(401).json({ error: "Admin token noto'g'ri" });
  try {
    if (req.method === 'GET') {
      const view = req.query.view || 'state';
      if (view === 'state') return res.status(200).json(await state(req));
      if (view === 'conv') {
        const id = req.query.id;
        const [conv, msgs] = await Promise.all([D.getConv(id), D.getMessages(id)]);
        return res.status(200).json({ conv, msgs });
      }
      return res.status(400).json({ error: "Noma'lum view" });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Faqat GET yoki POST' });

    const b = D.readBody(req);
    const s = await D.getSettings();
    const txt = v => String(v || '').trim();

    switch (b.action) {
      case 'reply': {
        const t = txt(b.text); if (!t) throw new Error("Xabar bo'sh");
        const conv = await D.getConv(b.id);
        return res.status(200).json(await D.sendOperator(conv, t, s));
      }
      case 'ai_reply': {
        const conv = await D.getConv(b.id);
        return res.status(200).json(await D.autoReply(conv, s));
      }
      case 'test': {
        const t = txt(b.text); if (!t) throw new Error("Xabar bo'sh");
        const conv = await D.upsertConv('test', 'admin', 'Sinov chati');
        await D.addMessage(conv.id, 'c', t);
        const r = await D.autoReply(conv, s);
        return res.status(200).json({ id: conv.id, ...r });
      }
      case 'approve': {
        const r = await D.approveDraft(b.mid, s);
        return res.status(200).json({ status: r.status, error: r.error });
      }
      case 'notify_mode': {
        if (!s.notify) throw new Error('Avval botga /admin PAROL deb yozing');
        await D.setSetting('notify', Object.assign({}, s.notify, { mode: b.mode === 'all' ? 'all' : 'smart' }));
        return res.status(200).json({ ok: true });
      }
      case 'notify_off':
        await D.delSetting('notify');
        return res.status(200).json({ ok: true });
      case 'notify_test':
        if (!s.notify) throw new Error('Avval botga /admin PAROL deb yozing');
        await D.notifyAdmin(s, '✅ Sinov: TuronUp bildirishnomalari ishlayapti!');
        return res.status(200).json({ ok: true });
      case 'reject':
        await D.q(`messages?id=eq.${D.enc(b.mid)}&status=eq.draft`, { method: 'DELETE', prefer: 'return=minimal' });
        return res.status(200).json({ ok: true });
      case 'stage':
        if (!D.STAGES.includes(b.stage)) throw new Error("Noto'g'ri bosqich");
        await D.updateConv(b.id, { stage: b.stage });
        return res.status(200).json({ ok: true });
      case 'handoff':
        await D.updateConv(b.id, { handoff: !!b.value });
        return res.status(200).json({ ok: true });
      case 'kb_add':
        if (!txt(b.q) || !txt(b.a)) throw new Error('Savol va javob kerak');
        await D.q('kb', { method: 'POST', body: { q: txt(b.q).slice(0, 500), a: txt(b.a).slice(0, 2000) }, prefer: 'return=minimal' });
        return res.status(200).json({ ok: true });
      case 'kb_del':
        await D.q(`kb?id=eq.${D.enc(b.id)}`, { method: 'DELETE', prefer: 'return=minimal' });
        return res.status(200).json({ ok: true });
      case 'cat_add':
        if (!txt(b.name)) throw new Error('Mahsulot nomi kerak');
        await D.q('catalog', { method: 'POST', body: { name: txt(b.name).slice(0, 200), price: txt(b.price).slice(0, 50), details: txt(b.details).slice(0, 500) }, prefer: 'return=minimal' });
        return res.status(200).json({ ok: true });
      case 'cat_del':
        await D.q(`catalog?id=eq.${D.enc(b.id)}`, { method: 'DELETE', prefer: 'return=minimal' });
        return res.status(200).json({ ok: true });
      case 'settings': {
        const g = Object.assign({}, s.general);
        if (b.biz !== undefined && txt(b.biz)) g.biz = txt(b.biz).slice(0, 100);
        if (b.ai_on !== undefined) g.ai_on = !!b.ai_on;
        await D.setSetting('general', g);
        return res.status(200).json({ general: g });
      }
      case 'tg_connect': {
        const token = txt(b.token);
        if (!/^\d+:[\w-]{20,}$/.test(token)) throw new Error("Bot token formati noto'g'ri. BotFather bergan tokenni to'liq nusxalang.");
        const me = await (await fetch(`https://api.telegram.org/bot${token}/getMe`)).json();
        if (!me.ok) throw new Error('Telegram tokenni qabul qilmadi: ' + me.description);
        const secret = crypto.randomBytes(24).toString('hex');
        const host = req.headers['x-forwarded-host'] || req.headers.host;
        const wh = await (await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: `https://${host}/api/telegram`, secret_token: secret, allowed_updates: D.ALLOWED_UPDATES, drop_pending_updates: true })
        })).json();
        if (!wh.ok) throw new Error('Webhook o\'rnatilmadi: ' + wh.description);
        await D.setSetting('tg', { token, secret, username: me.result.username });
        return res.status(200).json({ username: me.result.username });
      }
      case 'tg_channel': {
        if (!s.tg || !s.tg.token) throw new Error('Avval Telegram botni ulang');
        let ch = txt(b.channel).replace(/^https?:\/\/t\.me\//i, '');
        if (!ch) throw new Error('Kanal manzilini yozing, masalan @kanalim');
        if (!/^-?\d+$/.test(ch) && !ch.startsWith('@')) ch = '@' + ch;
        const chat = await D.tgApi(s, 'getChat', { chat_id: ch });
        if (!chat || !chat.ok) throw new Error('Kanal topilmadi: ' + (chat && chat.description));
        const botId = Number(s.tg.token.split(':')[0]);
        const mem = await D.tgApi(s, 'getChatMember', { chat_id: chat.result.id, user_id: botId });
        const st = mem && mem.ok && mem.result;
        if (!st || st.status !== 'administrator' || st.can_post_messages === false) throw new Error("Botni kanalga admin qiling va \"Post joylash\" ruxsatini bering, keyin qayta urining.");
        const v = { id: chat.result.id, title: chat.result.title || ch, username: chat.result.username || '' };
        await D.setSetting('tg_channel', v);
        return res.status(200).json(v);
      }
      case 'tg_channel_off':
        await D.delSetting('tg_channel');
        return res.status(200).json({ ok: true });
      case 'tg_disconnect':
        if (s.tg && s.tg.token) { try { await fetch(`https://api.telegram.org/bot${s.tg.token}/deleteWebhook`); } catch (e) { /* baribir o'chiramiz */ } }
        await D.delSetting('tg');
        await D.delSetting('notify');
        return res.status(200).json({ ok: true });
      default:
        return res.status(400).json({ error: "Noma'lum amal" });
    }
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};

async function state(req) {
  const [s, o, kb, cat] = await Promise.all([
    D.getSettings(), D.overview(), D.q('kb?select=*&order=id'), D.q('catalog?select=*&order=id')
  ]);
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  return {
    settings: {
      general: s.general,
      tg: s.tg ? { username: s.tg.username || '', connected: !!s.tg.token } : null,
      notify: s.notify ? { name: s.notify.name || '', mode: s.notify.mode || 'smart' } : null,
      tg_channel: s.tg_channel ? { title: s.tg_channel.title, username: s.tg_channel.username } : null,
      tg_business: s.tg_business ? { name: s.tg_business.name, enabled: s.tg_business.enabled, can_stories: s.tg_business.can_stories } : null
    },
    convs: o.convs, drafts: o.drafts, stats: o.stats, kb, cat,
    env: { ai: !!process.env.ANTHROPIC_API_KEY, mcp: !!process.env.MCP_KEY },
    mcp_url: process.env.MCP_KEY ? `https://${host}/api/mcp?key=${encodeURIComponent(process.env.MCP_KEY)}` : ''
  };
}
