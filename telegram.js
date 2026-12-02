// TuronUp Omni — Telegram bot webhook.
// Mijozlar botga yozadi → AI javob beradi. Egasi (/admin PAROL bilan ulangan) bildirishnoma oladi,
// bildirishnomaga reply qilib mijozga javob yozadi va tugmalar bilan boshqaradi.
const D = require('./_db');

const HELP = `TuronUp Omni — egasi uchun buyruqlar:

/stats — bugungi holat
/kutayotganlar — javob kutayotgan mijozlar
/qoralamalar — tasdiq kutayotgan javoblar
/ai_on, /ai_off — AI avtojavobni yoqish/o'chirish
/hammasi — har bir mijoz xabarini yuborish
/muhim — faqat muhimlarini (yangi mijoz, operator kerak, sotildi, qoralama)
/stop — bildirishnomalarni to'xtatish

💡 Mijozga javob yozish: bildirishnomani bosib turing → Reply → javobni yozing. Javob o'sha mijozga ketadi.`;

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(200).send('TuronUp Telegram webhook ishlayapti');
  let s;
  try { s = await D.getSettings(); } catch (e) { return res.status(200).json({ ok: false }); }
  if (!s.tg || req.headers['x-telegram-bot-api-secret-token'] !== s.tg.secret) return res.status(401).end();
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  try {
    const u = D.readBody(req);
    if (u.business_connection) await onBusiness(u.business_connection, s);
    else if (u.callback_query) await onCallback(u.callback_query, s);
    else if (u.message) await onMessage(u.message, s, host);
  } catch (e) {
    console.error('telegram webhook:', e.message);
  }
  return res.status(200).json({ ok: true }); // har doim 200, aks holda Telegram qayta yuboradi
};

const say = (s, chatId, text, extra = {}) => D.tgApi(s, 'sendMessage', { chat_id: chatId, text, disable_web_page_preview: true, ...extra });
const isOwner = (s, id) => !!(s.notify && String(s.notify.chat_id) === String(id));
const nameOf = m => [m.from && m.from.first_name, m.from && m.from.last_name].filter(Boolean).join(' ') || (m.from && m.from.username) || 'Telegram mijoz';

async function onMessage(m, s, host) {
  if (!m.chat || m.chat.type !== 'private') return;
  const text = (m.text || m.caption || '').trim();
  if (!text) return;

  // Egani ulash: /admin PAROL
  if (/^\/admin(\s|@|$)/.test(text)) {
    const tok = text.split(/\s+/)[1] || '';
    await D.tgApi(s, 'deleteMessage', { chat_id: m.chat.id, message_id: m.message_id }); // parol chatda qolmasin
    if (process.env.ADMIN_TOKEN && tok === process.env.ADMIN_TOKEN) {
      const notify = { chat_id: m.chat.id, name: nameOf(m), mode: (s.notify && s.notify.mode) || 'smart', host };
      await D.setSetting('notify', notify);
      s.notify = notify;
      // Tugmalar ishlashi uchun callback_query ham kelishi kerak
      await D.tgApi(s, 'setWebhook', { url: `https://${host}/api/telegram`, secret_token: s.tg.secret, allowed_updates: D.ALLOWED_UPDATES });
      await say(s, m.chat.id, `✅ Siz TuronUp egasi sifatida ulandingiz, ${notify.name}!\n\nEndi yangi mijozlar, operator kerak bo'lgan suhbatlar, sotuvlar va Claude qoralamalari haqida shu yerga xabar keladi.\n\n${HELP}`);
    } else {
      await say(s, m.chat.id, "❌ Parol noto'g'ri. Vercel'dagi ADMIN_TOKEN ni yozing: /admin PAROL");
    }
    return;
  }

  if (isOwner(s, m.chat.id)) return onOwner(m, text, s);

  // Oddiy mijoz
  const ex = await D.q(`conversations?channel=eq.tg&ext_id=eq.${D.enc(m.chat.id)}&select=id`);
  const conv = await D.upsertConv('tg', m.chat.id, nameOf(m));
  if (text.startsWith('/start')) {
    const biz = (s.general && s.general.biz) || "bizning do'kon";
    const hello = `Assalomu alaykum! ${biz} ga xush kelibsiz. Savolingizni yozing — darhol javob beraman.`;
    await D.addMessage(conv.id, 'c', text);
    let status = 'sent';
    try { await D.sendToChannel(conv, hello, s); } catch (e) { status = 'failed'; }
    await D.addMessage(conv.id, 'a', hello, status);
    if (!ex.length) await D.notifyAdmin(s, `🔔 Yangi mijoz botga kirdi\nTelegram · ${conv.name}\n\n#${conv.id}`, D.convButtons(s, conv));
    return;
  }
  await D.handleIncoming(conv, text, s, !ex.length);
}

async function onOwner(m, text, s) {
  const chat = m.chat.id;
  // Bildirishnomaga reply → mijozga javob
  if (m.reply_to_message) {
    const src = m.reply_to_message.text || m.reply_to_message.caption || '';
    const mm = src.match(/#(\d+)/);
    if (!mm) return say(s, chat, "Bu xabarda suhbat raqami (#123) yo'q. Mijoz haqidagi bildirishnomaga reply qiling.");
    const conv = await D.getConv(mm[1]);
    const r = await D.sendOperator(conv, text, s);
    return say(s, chat, r.status === 'sent' ? `✅ ${conv.name} ga yuborildi.` : `❌ Yuborilmadi: ${r.error}`);
  }
  const cmd = text.split(/[\s@]/)[0].toLowerCase();
  if (cmd === '/stats') {
    const o = await D.overview();
    const L = o.convs.filter(c => c.channel !== 'test');
    const st = k => L.filter(c => c.stage === k).length;
    return say(s, chat, `📊 TuronUp holati\n\nSuhbatlar: ${L.length}\nJavob kutmoqda: ${L.filter(c => c.waiting).length}\nOperatorda: ${L.filter(c => c.handoff).length}\nQoralamalar: ${o.drafts.length}\n\nYangi: ${st('yangi')} · Muloqotda: ${st('muloqot')} · Taklif: ${st('taklif')} · Sotildi: ${st('sotildi')}\n\nAI javoblari: ${o.stats.ai} · Operator: ${o.stats.op}\nAI avtojavob: ${s.general.ai_on !== false ? 'yoqilgan' : "o'chiq"}`);
  }
  if (cmd === '/kutayotganlar') {
    const o = await D.overview();
    const W = o.convs.filter(c => c.channel !== 'test' && (c.waiting || c.handoff)).slice(0, 10);
    if (!W.length) return say(s, chat, "✅ Hozir hech kim javob kutmayapti.");
    for (const c of W) {
      await D.notifyAdmin(s, `${c.handoff ? '👤 Operatorda' : '⏳ Kutmoqda'}\n${D.CHN[c.channel] || c.channel} · ${c.name}\n💬 «${D.cut(c.last && c.last.text)}»\n\n#${c.id} — javob uchun reply qiling`, D.convButtons(s, c));
    }
    return;
  }
  if (cmd === '/qoralamalar') {
    const o = await D.overview();
    if (!o.drafts.length) return say(s, chat, "Tasdiq kutayotgan qoralama yo'q.");
    const names = Object.fromEntries(o.convs.map(c => [c.id, c.name]));
    for (const d of o.drafts.slice(0, 10)) {
      await D.notifyAdmin(s, `✍️ Qoralama · ${names[d.conversation_id] || 'Mijoz'}\n«${D.cut(d.text, 1500)}»\n\n#${d.conversation_id}`, [[{ text: '✅ Yuborish', callback_data: 'ap:' + d.id }, { text: "🗑 O'chirish", callback_data: 'rj:' + d.id }]]);
    }
    return;
  }
  if (cmd === '/ai_on' || cmd === '/ai_off') {
    const g = Object.assign({}, s.general, { ai_on: cmd === '/ai_on' });
    await D.setSetting('general', g);
    return say(s, chat, g.ai_on ? '🤖 AI avtojavob yoqildi — mijozlarga 24/7 javob beradi.' : "⏸ AI avtojavob o'chirildi — endi har bir xabar sizga keladi.");
  }
  if (cmd === '/hammasi' || cmd === '/muhim') {
    const n = Object.assign({}, s.notify, { mode: cmd === '/hammasi' ? 'all' : 'smart' });
    await D.setSetting('notify', n);
    return say(s, chat, n.mode === 'all' ? '🔔 Endi har bir mijoz xabari va AI javobi sizga keladi.' : '🔕 Endi faqat muhim xabarlar keladi: yangi mijoz, operator kerak, sotildi, qoralama.');
  }
  if (cmd === '/stop') {
    await D.delSetting('notify');
    return say(s, chat, "Bildirishnomalar to'xtatildi. Qayta ulash: /admin PAROL");
  }
  return say(s, chat, HELP);
}

async function onCallback(cb, s) {
  const answer = text => D.tgApi(s, 'answerCallbackQuery', { callback_query_id: cb.id, text, show_alert: false });
  if (!isOwner(s, cb.from && cb.from.id)) return answer("Ruxsat yo'q");
  const [act, id] = String(cb.data || '').split(':');
  const clearButtons = () => cb.message && D.tgApi(s, 'editMessageReplyMarkup', { chat_id: cb.message.chat.id, message_id: cb.message.message_id, reply_markup: { inline_keyboard: [] } });
  try {
    if (act === 'ap') {
      const r = await D.approveDraft(id, s);
      await clearButtons();
      await answer(r.status === 'sent' ? 'Yuborildi ✅' : 'Yuborilmadi');
      return say(s, cb.from.id, r.status === 'sent' ? `✅ Qoralama ${r.conv.name} ga yuborildi.` : `❌ Yuborilmadi: ${r.error}`);
    }
    if (act === 'rj') {
      await D.q(`messages?id=eq.${D.enc(id)}&status=eq.draft`, { method: 'DELETE', prefer: 'return=minimal' });
      await clearButtons();
      return answer("Qoralama o'chirildi");
    }
    if (act === 'ai') {
      const conv = await D.getConv(id);
      await answer('AI javob yozmoqda…');
      const r = await D.autoReply(conv, s);
      return say(s, cb.from.id, r.status === 'sent' ? `🤖 ${conv.name} ga AI javobi yuborildi:\n«${D.cut(r.reply, 1500)}»` : `❌ Yuborilmadi: ${r.error}`);
    }
    if (act === 'ho1' || act === 'ho0') {
      await D.updateConv(id, { handoff: act === 'ho1' });
      return answer(act === 'ho1' ? "Suhbat sizda — AI jim turadi. Reply bilan javob yozing." : 'AI yana javob beradi');
    }
    return answer("Noma'lum amal");
  } catch (e) {
    return answer('Xato: ' + D.cut(e.message, 150));
  }
}

// Egasi botni Telegram Business → Chatbotlar'ga ulaganda yoki uzganda keladi
async function onBusiness(bc, s) {
  const uid = bc.user && bc.user.id;
  if (!isOwner(s, uid)) {
    if (bc.user_chat_id) await say(s, bc.user_chat_id, "Avval botga /admin PAROL deb yozib, o'zingizni egasi sifatida ulang, keyin Business ulanishini qayta yoqing.");
    return;
  }
  const rights = bc.rights || {};
  const b = { id: bc.id, name: [bc.user.first_name, bc.user.last_name].filter(Boolean).join(' '), enabled: !!bc.is_enabled, can_stories: !!rights.can_manage_stories };
  await D.setSetting('tg_business', b);
  await say(s, uid, !b.enabled ? "Telegram Business ulanishi o'chirildi — story joylash to'xtadi."
    : b.can_stories ? '✅ Telegram Business ulandi. Endi Claude orqali story joylash mumkin.'
    : "⚠️ Telegram Business ulandi, lekin \"Storilarni boshqarish\" ruxsati berilmagan. Sozlamalar → Telegram Business → Chatbotlar → botingiz → ruxsatlarni yoqing.");
}
