const fs = require('fs');
const path = require('path');

(function loadEnvFile() {
  try {
    const envPath = path.join(__dirname, '.env');
    if (!fs.existsSync(envPath)) return;
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && (process.env[key] === undefined || process.env[key] === '')) {
        process.env[key] = val;
      }
    }
  } catch (_) {}
})();

const TG_BOT_TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || process.env.TG_BOT_TOKEN || process.env.BOT_TOKEN || '').trim();
const TG_CHAT_ID = String(process.env.TELEGRAM_CHAT_ID || process.env.TG_CHAT_ID || process.env.ADMIN_CHAT_ID || '').trim();
const TG_ADMIN_IDS_RAW = String(process.env.TELEGRAM_ADMIN_IDS || TG_CHAT_ID || '').trim();
const SERVER_BASE_URL = String(process.env.SERVER_BASE_URL || 'https://onexplay.site').replace(/\/+$/, '');
const INTERNAL_SERVER_URL = String(process.env.INTERNAL_SERVER_URL || `http://127.0.0.1:${process.env.PORT || 3000}`).replace(/\/+$/, '');
const ADMIN_SECRET = process.env.ADMIN_SECRET || '56upahos_';

// true = бот присылает уведомления о пополнениях ТОЛЬКО после реального зачисления (защита от спама пустыми заявками)
const NOTIFY_ONLY_PAID_DEPOSITS = String(process.env.NOTIFY_ONLY_PAID_DEPOSITS || 'true').toLowerCase() !== 'false';

const ALLOWED_ADMIN_IDS = new Set(
  TG_ADMIN_IDS_RAW
    .split(/[,\s;]+/)
    .map(s => s.trim())
    .filter(Boolean)
);
if (TG_CHAT_ID) {
  ALLOWED_ADMIN_IDS.add(TG_CHAT_ID);
}

// Состояние поиска игрока в разделе Поддержка: adminUserId -> { mode: 'support_search' }
const adminStates = new Map();

function getNotifyRecipients() {
  if (ALLOWED_ADMIN_IDS.size > 0) return Array.from(ALLOWED_ADMIN_IDS);
  return TG_CHAT_ID ? [TG_CHAT_ID] : [];
}

function getActorIdFromMsg(msgOrCb) {
  const fromId = String((msgOrCb && msgOrCb.from && msgOrCb.from.id) || '').trim();
  const chatId = String((msgOrCb && msgOrCb.chat && msgOrCb.chat.id) || '').trim();
  const cbChatId = String((msgOrCb && msgOrCb.message && msgOrCb.message.chat && msgOrCb.message.chat.id) || '').trim();
  return fromId || chatId || cbChatId || '';
}

function isAuthorizedAdminChat(msgOrCb) {
  if (ALLOWED_ADMIN_IDS.size === 0) return false;
  const chatId = String((msgOrCb && msgOrCb.chat && msgOrCb.chat.id) || '').trim();
  const fromId = String((msgOrCb && msgOrCb.from && msgOrCb.from.id) || '').trim();
  const cbFromId = String((msgOrCb && msgOrCb.message && msgOrCb.message.chat && msgOrCb.message.chat.id) || '').trim();
  return (
    (chatId && ALLOWED_ADMIN_IDS.has(chatId)) ||
    (fromId && ALLOWED_ADMIN_IDS.has(fromId)) ||
    (cbFromId && ALLOWED_ADMIN_IDS.has(cbFromId))
  );
}

async function tgApi(method, payload) {
  if (!TG_BOT_TOKEN) return null;
  const res = await fetch(`https://api.telegram.org/bot${TG_BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {})
  });
  return res.json();
}

function escHtml(v) {
  return String(v === undefined || v === null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildSupportChatUrl(userId) {
  return `${SERVER_BASE_URL}/support-chat?userId=${encodeURIComponent(userId)}&token=${encodeURIComponent(ADMIN_SECRET)}`;
}

// ТОЛЬКО 3 РАЗДЕЛА: Пополнения, Выводы, Поддержка
function getAdminReplyKeyboard() {
  return {
    keyboard: [
      [{ text: '📥 Пополнения' }, { text: '📤 Выводы' }],
      [{ text: '💬 Поддержка' }]
    ],
    resize_keyboard: true,
    is_persistent: true
  };
}

function parseDepositDetails(detailsStr) {
  try {
    const obj = JSON.parse(detailsStr || '{}');
    return {
      orderId: obj.orderId || '',
      bankName: obj.bankName || '',
      bonusRub: Number(obj.bonusRub || 0),
      promo: obj.promo || ''
    };
  } catch (e) {
    return { orderId: '', bankName: '', bonusRub: 0, promo: '' };
  }
}

function formatBankBadge(method, bankName) {
  const raw = String(bankName || method || 'СБП').trim();
  const low = raw.toLowerCase();
  if (low.includes('usdt') || low.includes('bsc') || low.includes('крипт') || low.includes('crypto')) return '🪙 Крипта USDT';
  if (low.includes('т-банк') || low.includes('tbank') || low.includes('t-bank') || low.includes('тиньк')) return '🟡 Т-Банк';
  if (low.includes('ozon') || low.includes('озон')) return '🔵 OZON Банк';
  if (low.includes('альф') || low.includes('alfa')) return '🔴 Альфа-Банк';
  if (low.includes('псб') || low.includes('psb')) return '🟠 ПСБ';
  if (low.includes('юмо') || low.includes('юмани') || low.includes('yoomoney')) return '🟣 ЮMoney';
  if (low.includes('сбп') || low.includes('sbp')) return '⚡ СБП (Cactus Pay)';
  if (low.includes('втб') || low.includes('vtb')) return '🔷 ВТБ';
  if (low.includes('card') || low.includes('карт')) return '💳 Карта';
  return `🏦 ${raw}`;
}

function parseWithdrawDetails(detailsStr) {
  const raw = String(detailsStr || '').trim();
  const parts = raw.split('|').map(s => s.trim()).filter(Boolean);
  return { wallet: parts[0] || raw, feeLine: parts[1] || '' };
}

function formatTxCardText(tx, user) {
  const isWithdraw = tx.type === 'withdraw';
  const det = !isWithdraw ? parseDepositDetails(tx.details) : null;
  const wdDet = isWithdraw ? parseWithdrawDetails(tx.details) : null;
  const statusMap = {
    pending: '⏳ Ожидает проверки',
    approved: isWithdraw ? '✅ Выплачено' : '✅ Зачислено (Авто)',
    rejected: '❌ Отклонено',
    cancelled: '⚪ Отменено'
  };
  const stLabel = statusMap[tx.status] || tx.status;
  const methodStr = String(tx.method || 'СБП');
  const bankBadge = formatBankBadge(methodStr, det && det.bankName);
  const isCrypto = methodStr.toLowerCase().includes('usdt') || methodStr.toLowerCase().includes('крипт') || methodStr.toLowerCase().includes('bsc');
  const currSym = isCrypto ? '$' : '₽';
  const curReal = user ? Number(user.real_balance || 0).toFixed(2) : '—';
  const curBonus = user ? Number(user.bonus_balance || 0).toFixed(2) : '—';

  if (isWithdraw) {
    return [
      `📤 <b>ВЫВОД #${escHtml(tx.id)}</b>`,
      `📌 Статус: <b>${escHtml(stLabel)}</b>`,
      `━━━━━━━━━━━━━━━━━━━━`,
      `👤 <b>Игрок:</b> ${escHtml(tx.username || 'Игрок')} (ID: <code>${escHtml(tx.user_id || '—')}</code>)`,
      `🏦 <b>Банк:</b> ${escHtml(bankBadge)}`,
      `💰 <b>К выплате:</b> <code>${Number(tx.amount || 0).toFixed(2)} ${currSym}</code>`,
      wdDet && wdDet.wallet ? `💳 <b>Реквизиты:</b> <code>${escHtml(wdDet.wallet)}</code>` : null,
      wdDet && wdDet.feeLine ? `📉 <b>Детали:</b> ${escHtml(wdDet.feeLine)}` : null,
      `💼 <b>Баланс:</b> ${curReal} ₽ (бонус: ${curBonus} ₽)`,
      tx.created_at ? `🕒 <b>Время:</b> ${escHtml(tx.created_at)}` : null
    ].filter(Boolean).join('\n');
  }

  return [
    `📥 <b>ПОПОЛНЕНИЕ #${escHtml(tx.id)}</b>`,
    `📌 Статус: <b>${escHtml(stLabel)}</b>`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `👤 <b>Игрок:</b> ${escHtml(tx.username || 'Игрок')} (ID: <code>${escHtml(tx.user_id || '—')}</code>)`,
    `🏦 <b>Способ:</b> ${escHtml(bankBadge)}`,
    `💰 <b>Сумма:</b> <code>${Number(tx.amount || 0).toFixed(2)} ${currSym}</code>`,
    det && det.orderId ? `🧾 <b>№ заявки:</b> <code>${escHtml(det.orderId)}</code>` : null,
    det && det.bonusRub > 0 ? `🎁 <b>Бонус:</b> +${Number(det.bonusRub).toFixed(2)} ₽` : null,
    det && det.promo ? `🎟 <b>Промокод:</b> <code>${escHtml(det.promo)}</code>` : null,
    `💼 <b>Баланс:</b> ${curReal} ₽ (бонус: ${curBonus} ₽)`,
    tx.created_at ? `🕒 <b>Время:</b> ${escHtml(tx.created_at)}` : null
  ].filter(Boolean).join('\n');
}

function buildTxKeyboard(txId, status, txType) {
  if (status !== 'pending') return { inline_keyboard: [] };
  const isWithdraw = txType === 'withdraw';
  return {
    inline_keyboard: [
      [
        { text: isWithdraw ? '✅ Выплачено' : '✅ Пришёл — зачислить', callback_data: `tx_approve:${txId}` },
        { text: isWithdraw ? '❌ Отклонить и вернуть' : '❌ Не пришёл', callback_data: `tx_reject:${txId}` }
      ],
      [{ text: '🔄 Обновить статус', callback_data: `tx_refresh:${txId}` }]
    ]
  };
}

async function sendAdminHtmlAlert(htmlText) {
  const recipients = getNotifyRecipients();
  if (!TG_BOT_TOKEN || recipients.length === 0 || !htmlText) return false;
  let sentAny = false;
  for (const targetChatId of recipients) {
    try {
      const r = await tgApi('sendMessage', {
        chat_id: targetChatId,
        text: String(htmlText),
        parse_mode: 'HTML'
      });
      if (r && r.ok) sentAny = true;
    } catch (_) {}
  }
  return sentAny;
}

async function sendTxAlertToBot(sql, tx, options = {}) {
  const recipients = getNotifyRecipients();
  if (!TG_BOT_TOKEN || recipients.length === 0 || !tx) return false;

  // Защита от спама пустыми заявками: неоплаченные депозиты не шлём в бот
  if (
    tx.type === 'deposit' &&
    tx.status === 'pending' &&
    NOTIFY_ONLY_PAID_DEPOSITS &&
    !options.forcePending
  ) {
    return true;
  }

  let user = null;
  if (sql && tx.user_id) {
    const uRows = await sql`SELECT id, username, real_balance, bonus_balance FROM users WHERE id = ${Number(tx.user_id)} LIMIT 1`;
    user = uRows[0] || null;
  }
  const cardText = formatTxCardText(tx, user);
  const keyboard = buildTxKeyboard(tx.id, tx.status, tx.type);
  let sentAny = false;
  for (const targetChatId of recipients) {
    try {
      const r = await tgApi('sendMessage', {
        chat_id: targetChatId,
        text: cardText,
        parse_mode: 'HTML',
        reply_markup: keyboard
      });
      if (r && r.ok) sentAny = true;
    } catch (_) {}
  }
  return sentAny;
}

async function sendDepositAlertToBot(sql, tx) {
  return sendTxAlertToBot(sql, tx);
}

// Уведомление о новом сообщении в поддержку — сразу с прямой ссылкой в чат на сайте
async function sendSupportAlertToBot(sql, entry) {
  const recipients = getNotifyRecipients();
  if (!TG_BOT_TOKEN || recipients.length === 0 || !entry) return false;
  const uid = Number(entry.user_id || 0);
  const uname = escHtml(entry.username || 'Игрок');
  const text = [
    `💬 <b>НОВОЕ СООБЩЕНИЕ В ПОДДЕРЖКУ</b>`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `👤 <b>Игрок:</b> ${uname} (ID: <code>${uid || '—'}</code>)`,
    `✉️ <b>Сообщение:</b>\n<blockquote>${escHtml(entry.message || '')}</blockquote>`,
    entry.created_at ? `🕒 <b>Время:</b> ${escHtml(entry.created_at)}` : null
  ].filter(Boolean).join('\n');

  const keyboard = uid > 0
    ? { inline_keyboard: [[{ text: '💬 Открыть чат с игроком', url: buildSupportChatUrl(uid) }]] }
    : { inline_keyboard: [] };

  let sentAny = false;
  for (const targetChatId of recipients) {
    try {
      const r = await tgApi('sendMessage', {
        chat_id: targetChatId,
        text,
        parse_mode: 'HTML',
        reply_markup: keyboard
      });
      if (r && r.ok) sentAny = true;
    } catch (_) {}
  }
  return sentAny;
}

async function applyTxDecisionViaServer(txId, action) {
  const res = await fetch(`${INTERNAL_SERVER_URL}/api/admin/tx-status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-admin-token': ADMIN_SECRET },
    body: JSON.stringify({ txId: Number(txId), action })
  });
  return res.json();
}

async function listTransactionsByType(sql, txType) {
  if (!sql) return [];
  if (txType === 'deposit') {
    return sql`
      SELECT * FROM transactions_log
      WHERE type = 'deposit' AND status = 'approved'
      ORDER BY id DESC LIMIT 10
    `;
  }
  return sql`
    SELECT * FROM transactions_log
    WHERE type = ${txType} AND status = 'pending'
    ORDER BY id DESC LIMIT 15
  `;
}

// Список игроков для раздела Поддержка + кнопка поиска
async function sendSupportPlayersList(sql, chatId) {
  let rows = [];
  if (sql) {
    rows = await sql`
      SELECT u.id, u.username, MAX(s.id) AS last_msg_id
      FROM users u
      LEFT JOIN support_messages s ON s.user_id = u.id
      GROUP BY u.id, u.username
      ORDER BY last_msg_id DESC NULLS LAST, u.id DESC
      LIMIT 12
    `;
  }
  const buttons = rows.map(u => ([
    { text: `👤 ${u.username} (ID: ${u.id})`, callback_data: `sup_pick:${u.id}` }
  ]));
  buttons.push([{ text: '🔍 Поиск игрока по ID или нику', callback_data: 'sup_search' }]);

  await tgApi('sendMessage', {
    chat_id: chatId,
    text: '💬 <b>ПОДДЕРЖКА ONEX</b>\n\nВыберите игрока из списка или найдите через поиск — откроется прямая ссылка на чат на сайте:',
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: buttons }
  });
}

async function handleBotCommand(sql, msg) {
  const chatId = msg.chat.id;
  const actorId = getActorIdFromMsg(msg);
  const text = String(msg.text || '').trim();

  if (text === '/cancel') {
    adminStates.delete(actorId);
    await tgApi('sendMessage', { chat_id: chatId, text: '❎ Поиск отменён.', reply_markup: getAdminReplyKeyboard() });
    return;
  }

  const isMenu = ['📥 Пополнения', '📤 Выводы', '💬 Поддержка', '/start', '/help', '/deposits', '/withdraws', '/chats'].includes(text);
  if (isMenu) adminStates.delete(actorId);

  const st = adminStates.get(actorId);
  if (st && st.mode === 'support_search' && !text.startsWith('/')) {
    adminStates.delete(actorId);
    if (!sql) return;
    const numId = parseInt(text.replace(/\D/g, ''), 10);
    let rows = [];
    if (numId > 0 && String(numId) === text.trim()) {
      rows = await sql`SELECT id, username FROM users WHERE id = ${numId} LIMIT 1`;
    }
    if (!rows.length) {
      rows = await sql`SELECT id, username FROM users WHERE LOWER(username) LIKE LOWER(${'%' + text + '%'}) ORDER BY id DESC LIMIT 8`;
    }
    if (!rows.length) {
      await tgApi('sendMessage', {
        chat_id: chatId,
        text: `🔍 Игрок <code>${escHtml(text)}</code> не найден.`,
        parse_mode: 'HTML',
        reply_markup: getAdminReplyKeyboard()
      });
      return;
    }
    const buttons = rows.map(u => ([
      { text: `💬 Чат с ${u.username} (ID: ${u.id})`, url: buildSupportChatUrl(u.id) }
    ]));
    await tgApi('sendMessage', {
      chat_id: chatId,
      text: `🔍 Найдено игроков: <b>${rows.length}</b>. Нажмите, чтобы открыть чат на сайте:`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: buttons }
    });
    return;
  }

  if (text === '/start' || text === '/help') {
    await tgApi('sendMessage', {
      chat_id: chatId,
      text: '🛡 <b>Панель управления ONEX</b>\n\nДоступные разделы:\n• <b>📥 Пополнения</b> (последние зачисления)\n• <b>📤 Выводы</b> (ожидающие выплаты)\n• <b>💬 Поддержка</b>',
      parse_mode: 'HTML',
      reply_markup: getAdminReplyKeyboard()
    });
    return;
  }

  if (text === '📥 Пополнения' || text === '/deposits') {
    const paid = await listTransactionsByType(sql, 'deposit');
    if (!paid.length) {
      await tgApi('sendMessage', { chat_id: chatId, text: '📭 Зачисленных пополнений пока нет.', reply_markup: getAdminReplyKeyboard() });
      return;
    }
    for (const tx of paid) await sendTxAlertToBot(sql, tx);
    return;
  }

  if (text === '📤 Выводы' || text === '/withdraws') {
    const pending = await listTransactionsByType(sql, 'withdraw');
    if (!pending.length) {
      await tgApi('sendMessage', { chat_id: chatId, text: '✅ Ожидающих выводов сейчас нет.', reply_markup: getAdminReplyKeyboard() });
      return;
    }
    for (const tx of pending) await sendTxAlertToBot(sql, tx);
    return;
  }

  if (text === '💬 Поддержка' || text === '/chats') {
    await sendSupportPlayersList(sql, chatId);
  }
}

async function handleBotCallback(sql, cbQuery) {
  const data = String(cbQuery.data || '');
  const msg = cbQuery.message;
  const actorId = getActorIdFromMsg(cbQuery);
  const authorized = isAuthorizedAdminChat(msg) || (actorId && ALLOWED_ADMIN_IDS.has(actorId));
  if (!msg || !authorized) {
    await tgApi('answerCallbackQuery', { callback_query_id: cbQuery.id, text: 'Нет доступа', show_alert: true });
    return;
  }

  const parts = data.split(':');
  const cmd = parts[0];

  if (cmd === 'sup_search') {
    adminStates.set(actorId, { mode: 'support_search' });
    await tgApi('answerCallbackQuery', { callback_query_id: cbQuery.id });
    await tgApi('sendMessage', {
      chat_id: msg.chat.id,
      text: '🔍 Напишите <b>ID</b> или <b>ник/почту</b> игрока (или /cancel для отмены):',
      parse_mode: 'HTML'
    });
    return;
  }

  if (cmd === 'sup_pick') {
    const uid = Number(parts[1] || 0);
    await tgApi('answerCallbackQuery', { callback_query_id: cbQuery.id });
    if (!uid || !sql) return;
    const uRows = await sql`SELECT id, username FROM users WHERE id = ${uid} LIMIT 1`;
    const u = uRows[0];
    if (!u) return;
    await tgApi('sendMessage', {
      chat_id: msg.chat.id,
      text: `💬 Чат с игроком <b>${escHtml(u.username)}</b> (ID: <code>${u.id}</code>)\n\nНажмите кнопку ниже — откроется живой чат на сайте ONEX:`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [[{ text: '💬 Открыть чат с игроком', url: buildSupportChatUrl(u.id) }]]
      }
    });
    return;
  }

  const txId = Number(parts[1] || 0);
  if (!txId || !sql) {
    await tgApi('answerCallbackQuery', { callback_query_id: cbQuery.id, text: 'Заявка не найдена' });
    return;
  }

  if (cmd === 'tx_approve' || cmd === 'tx_reject' || cmd === 'dep_approve' || cmd === 'dep_reject') {
    const isApprove = cmd === 'tx_approve' || cmd === 'dep_approve';
    const apiRes = await applyTxDecisionViaServer(txId, isApprove ? 'approve' : 'reject');
    if (!apiRes || !apiRes.ok) {
      await tgApi('answerCallbackQuery', { callback_query_id: cbQuery.id, text: (apiRes && apiRes.error) || 'Ошибка', show_alert: true });
      return;
    }
    const txRows = await sql`SELECT * FROM transactions_log WHERE id = ${txId} LIMIT 1`;
    const tx = txRows[0];
    let user = null;
    if (tx && tx.user_id) {
      const uRows = await sql`SELECT id, username, real_balance, bonus_balance FROM users WHERE id = ${Number(tx.user_id)} LIMIT 1`;
      user = uRows[0] || null;
    }
    if (tx) {
      await tgApi('editMessageText', {
        chat_id: msg.chat.id,
        message_id: msg.message_id,
        text: formatTxCardText(tx, user),
        parse_mode: 'HTML',
        reply_markup: buildTxKeyboard(tx.id, tx.status, tx.type)
      }).catch(() => {});
    }
    await tgApi('answerCallbackQuery', { callback_query_id: cbQuery.id, text: isApprove ? 'Подтверждено!' : 'Отклонено' });
    return;
  }

  if (cmd === 'tx_refresh' || cmd === 'dep_refresh') {
    const txRows = await sql`SELECT * FROM transactions_log WHERE id = ${txId} LIMIT 1`;
    const tx = txRows[0];
    if (!tx) return;
    let user = null;
    if (tx.user_id) {
      const uRows = await sql`SELECT id, username, real_balance, bonus_balance FROM users WHERE id = ${Number(tx.user_id)} LIMIT 1`;
      user = uRows[0] || null;
    }
    await tgApi('editMessageText', {
      chat_id: msg.chat.id,
      message_id: msg.message_id,
      text: formatTxCardText(tx, user),
      parse_mode: 'HTML',
      reply_markup: buildTxKeyboard(tx.id, tx.status, tx.type)
    }).catch(() => {});
    await tgApi('answerCallbackQuery', { callback_query_id: cbQuery.id, text: `Статус: ${tx.status}` });
  }
}

function startDepositBotPolling(sql) {
  if (!TG_BOT_TOKEN || ALLOWED_ADMIN_IDS.size === 0) return;
  let offset = 0;
  let running = false;
  async function pollStep() {
    if (running) return;
    running = true;
    try {
      const res = await fetch(`https://api.telegram.org/bot${TG_BOT_TOKEN}/getUpdates?timeout=25&offset=${offset}`);
      const data = await res.json();
      if (data && data.ok && Array.isArray(data.result)) {
        for (const upd of data.result) {
          offset = Math.max(offset, Number(upd.update_id || 0) + 1);
          if (upd.message && isAuthorizedAdminChat(upd.message)) {
            await handleBotCommand(sql, upd.message);
          } else if (upd.callback_query) {
            await handleBotCallback(sql, upd.callback_query);
          }
        }
      }
    } catch (e) {
      await new Promise(r => setTimeout(r, 2000));
    } finally {
      running = false;
      setTimeout(pollStep, 250);
    }
  }
  pollStep();
  console.log('Telegram ONEX Bot started (Deposits, Withdraws, Support)');
}

module.exports = {
  sendDepositAlertToBot,
  sendTxAlertToBot,
  sendSupportAlertToBot,
  sendAdminHtmlAlert,
  startDepositBotPolling
};
