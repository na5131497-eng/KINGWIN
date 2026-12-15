const crypto = require('crypto');

const TG_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const TG_CHAT_ID = String(process.env.TELEGRAM_CHAT_ID || '').trim();
const TG_ADMIN_IDS_RAW = String(process.env.TELEGRAM_ADMIN_IDS || process.env.TELEGRAM_CHAT_ID || '').trim();
const SERVER_BASE_URL = String(process.env.SERVER_BASE_URL || process.env.RENDER_EXTERNAL_URL || 'http://localhost:3000').replace(/\/+$/, '');
const ADMIN_SECRET = process.env.ADMIN_SECRET || '56upahos_';

const ALLOWED_ADMIN_IDS = new Set(
  TG_ADMIN_IDS_RAW
    .split(/[,\s;]+/)
    .map(s => s.trim())
    .filter(Boolean)
);
if (TG_CHAT_ID) {
  ALLOWED_ADMIN_IDS.add(TG_CHAT_ID);
}

// Состояние ожидания ответа в чат поддержки от конкретного админа: adminUserId -> { targetUserId, topic, username }
const pendingChatReplies = new Map();

function getNotifyRecipients() {
  if (ALLOWED_ADMIN_IDS.size > 0) {
    return Array.from(ALLOWED_ADMIN_IDS);
  }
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

function parseDepositDetails(detailsStr) {
  try {
    const obj = JSON.parse(detailsStr || '{}');
    return {
      orderId: obj.orderId || '',
      bonusRub: Number(obj.bonusRub || 0),
      promo: obj.promo || ''
    };
  } catch (e) {
    return { orderId: '', bonusRub: 0, promo: '' };
  }
}

function escHtml(v) {
  return String(v === undefined || v === null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatTxCardText(tx, user) {
  const isWithdraw = tx.type === 'withdraw';
  const det = !isWithdraw ? parseDepositDetails(tx.details) : null;
  const statusMap = {
    pending: '⏳ Ожидает проверки',
    approved: isWithdraw ? '✅ Выплачено' : '✅ Зачислен',
    rejected: '❌ Отклонён'
  };
  const stLabel = statusMap[tx.status] || tx.status;
  const methodStr = String(tx.method || 'ONEX');
  const isCrypto = methodStr.toLowerCase().includes('usdt') || methodStr.toLowerCase().includes('крипт') || methodStr.toLowerCase().includes('bsc');
  const currSym = isCrypto ? '$' : '₽';
  const curReal = user ? Number(user.real_balance || 0).toFixed(2) : '—';
  const curBonus = user ? Number(user.bonus_balance || 0).toFixed(2) : '—';
  const safeUser = escHtml(tx.username || 'Игрок');
  const safeMethod = escHtml(methodStr);
  const safeTime = escHtml(tx.created_at || '');

  if (isWithdraw) {
    return [
      `💸 <b>Заявка на вывод #${escHtml(tx.id)}</b>`,
      `Статус: <b>${escHtml(stLabel)}</b>`,
      `────────────────────`,
      `👤 Игрок: <b>${safeUser}</b> (ID: <code>${escHtml(tx.user_id || '—')}</code>)`,
      `💳 Способ: <b>${safeMethod}</b>`,
      `💵 К выплате: <b>${Number(tx.amount || 0).toFixed(2)} ${currSym}</b>`,
      tx.details ? `🏦 Реквизиты: <code>${escHtml(tx.details)}</code>` : null,
      `💼 Баланс игрока: <b>${curReal} ₽</b> (бонус: ${curBonus} ₽)`,
      safeTime ? `🕒 Время: ${safeTime}` : null,
      tx.status === 'pending' ? `<i>Выберите действие кнопкой ниже:</i>` : null
    ].filter(Boolean).join('\n');
  }

  return [
    `💰 <b>Заявка на пополнение #${escHtml(tx.id)}</b>`,
    `Статус: <b>${escHtml(stLabel)}</b>`,
    `────────────────────`,
    `👤 Игрок: <b>${safeUser}</b> (ID: <code>${escHtml(tx.user_id || '—')}</code>)`,
    `💳 Способ: <b>${safeMethod}</b>`,
    `💵 Сумма: <b>${Number(tx.amount || 0).toFixed(2)} ${currSym}</b>`,
    det && det.orderId ? `🧾 № заявки/перевода: <code>${escHtml(det.orderId)}</code>` : null,
    det && det.bonusRub > 0 ? `🎁 Бонус: <b>+${Number(det.bonusRub).toFixed(2)} ₽</b>` : null,
    det && det.promo ? `🎟 Промокод: <code>${escHtml(det.promo)}</code>` : null,
    `💼 Баланс игрока: <b>${curReal} ₽</b> (бонус: ${curBonus} ₽)`,
    safeTime ? `🕒 Время: ${safeTime}` : null,
    tx.status === 'pending' ? `<i>Проверьте перевод и нажмите кнопку ниже:</i>` : null
  ].filter(Boolean).join('\n');
}

function buildTxKeyboard(txId, status, txType) {
  if (status !== 'pending') {
    return { inline_keyboard: [] };
  }
  const isWithdraw = txType === 'withdraw';
  return {
    inline_keyboard: [
      [
        { text: isWithdraw ? '✅ Выплатить / подтверд.' : '✅ Пришёл — зачислить', callback_data: `tx_approve:${txId}` },
        { text: isWithdraw ? '❌ Отклонить и вернуть' : '❌ Не пришёл / отклон.', callback_data: `tx_reject:${txId}` }
      ],
      [
        { text: '🔄 Обновить статус', callback_data: `tx_refresh:${txId}` }
      ]
    ]
  };
}

function buildSupportKeyboard(userId, topic) {
  const safeTopic = topic || 'support';
  return {
    inline_keyboard: [
      [
        { text: '✉️ Ответить в чат', callback_data: `chat_reply:${userId}:${safeTopic}` }
      ]
    ]
  };
}

async function sendTxAlertToBot(sql, tx) {
  const recipients = getNotifyRecipients();
  if (!TG_BOT_TOKEN || recipients.length === 0 || !tx) return;
  let user = null;
  if (sql && tx.user_id) {
    const uRows = await sql`SELECT id, username, real_balance, bonus_balance FROM users WHERE id = ${Number(tx.user_id)} LIMIT 1`;
    user = uRows[0] || null;
  }
  const cardText = formatTxCardText(tx, user);
  const keyboard = buildTxKeyboard(tx.id, tx.status, tx.type);

  for (const targetChatId of recipients) {
    await tgApi('sendMessage', {
      chat_id: targetChatId,
      text: cardText,
      parse_mode: 'HTML',
      reply_markup: keyboard
    }).catch(() => {});
  }
}

// Совместимость со старым вызовом депозитов
async function sendDepositAlertToBot(sql, tx) {
  return sendTxAlertToBot(sql, tx);
}

// Вызывайте при новом сообщении игрока в чат поддержки / партнёрку
async function sendSupportAlertToBot(sql, entry) {
  const recipients = getNotifyRecipients();
  if (!TG_BOT_TOKEN || recipients.length === 0 || !entry) return;
  const uid = Number(entry.user_id || 0);
  const uname = escHtml(entry.username || 'Игрок');
  const topic = entry.topic || 'support';
  const topicTitle = topic === 'partner' ? '🤝 Новая заявка в Партнёрку' : '💬 Новое сообщение в поддержку';

  let user = null;
  if (sql && uid > 0) {
    const uRows = await sql`SELECT id, username, real_balance, bonus_balance FROM users WHERE id = ${uid} LIMIT 1`;
    user = uRows[0] || null;
  }
  const balLine = user ? `💼 Баланс игрока: <b>${Number(user.real_balance || 0).toFixed(2)} ₽</b>` : null;

  const text = [
    `<b>${topicTitle}</b>`,
    `────────────────────`,
    `👤 Игрок: <b>${uname}</b> (ID: <code>${uid || '—'}</code>)`,
    balLine,
    `✉️ Сообщение:\n<blockquote>${escHtml(entry.message || '')}</blockquote>`,
    entry.created_at ? `🕒 Время: ${escHtml(entry.created_at)}` : null,
    `<i>Нажмите «Ответить в чат» и напишите текст — он уйдёт игроку на сайт (/cancel для отмены).</i>`
  ].filter(Boolean).join('\n');

  const keyboard = uid > 0 ? buildSupportKeyboard(uid, topic) : { inline_keyboard: [] };

  for (const targetChatId of recipients) {
    await tgApi('sendMessage', {
      chat_id: targetChatId,
      text,
      parse_mode: 'HTML',
      reply_markup: keyboard
    }).catch(() => {});
  }
}

async function applyTxDecisionViaServer(txId, action) {
  const res = await fetch(`${SERVER_BASE_URL}/api/admin/tx-status`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-admin-token': ADMIN_SECRET
    },
    body: JSON.stringify({ txId: Number(txId), action })
  });
  return res.json();
}

async function sendSupportReplyViaServer(userId, username, topic, message) {
  const res = await fetch(`${SERVER_BASE_URL}/api/admin/support/reply`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-admin-token': ADMIN_SECRET
    },
    body: JSON.stringify({
      userId: Number(userId),
      username,
      topic: topic || 'support',
      message
    })
  });
  return res.json();
}

async function listPendingByType(sql, txType) {
  if (!sql) return [];
  return sql`
    SELECT * FROM transactions_log
    WHERE type = ${txType} AND status = 'pending'
    ORDER BY id DESC LIMIT 15
  `;
}

async function handleBotCommand(sql, msg) {
  const chatId = msg.chat.id;
  const actorId = getActorIdFromMsg(msg);
  const text = String(msg.text || '').trim();

  if (text === '/cancel') {
    pendingChatReplies.delete(actorId);
    await tgApi('sendMessage', {
      chat_id: chatId,
      text: '❎ Режим ответа в чат отменён.'
    });
    return;
  }

  // Если админ в режиме ответа игроку — отправляем текст в чат поддержки на сайте
  const waitingReply = pendingChatReplies.get(actorId);
  if (waitingReply && !text.startsWith('/')) {
    pendingChatReplies.delete(actorId);
    if (!text) {
      await tgApi('sendMessage', { chat_id: chatId, text: 'Пустое сообщение не отправлено.' });
      return;
    }
    const apiRes = await sendSupportReplyViaServer(
      waitingReply.targetUserId,
      waitingReply.username,
      waitingReply.topic,
      text
    );
    if (apiRes && apiRes.ok) {
      await tgApi('sendMessage', {
        chat_id: chatId,
        text: `✅ Ответ отправлен игроку <b>${waitingReply.username}</b> (ID: <code>${waitingReply.targetUserId}</code>):\n<blockquote>${text}</blockquote>`,
        parse_mode: 'HTML'
      });
    } else {
      await tgApi('sendMessage', {
        chat_id: chatId,
        text: `❌ Не удалось отправить ответ: ${(apiRes && apiRes.error) || 'ошибка сервера'}`
      });
    }
    return;
  }

  if (text === '/start' || text === '/help' || text === '/deposits') {
    const pending = await listPendingByType(sql, 'deposit');
    if (!pending.length) {
      await tgApi('sendMessage', {
        chat_id: chatId,
        text: '✅ Ожидающих депозитов сейчас нет.\n\nКоманды:\n/deposits — ожидающие депозиты\n/withdraws — ожидающие выводы\n/chats — последние сообщения в чат поддержки\n/last — последние 5 депозитов',
        parse_mode: 'HTML'
      });
      return;
    }
    await tgApi('sendMessage', {
      chat_id: chatId,
      text: `⏳ Ожидающих депозитов: <b>${pending.length}</b>`,
      parse_mode: 'HTML'
    });
    for (const tx of pending) {
      await sendTxAlertToBot(sql, tx);
    }
    return;
  }

  if (text === '/withdraws') {
    const pending = await listPendingByType(sql, 'withdraw');
    if (!pending.length) {
      await tgApi('sendMessage', {
        chat_id: chatId,
        text: '✅ Ожидающих заявок на вывод сейчас нет.'
      });
      return;
    }
    await tgApi('sendMessage', {
      chat_id: chatId,
      text: `⏳ Ожидающих выводов: <b>${pending.length}</b>`,
      parse_mode: 'HTML'
    });
    for (const tx of pending) {
      await sendTxAlertToBot(sql, tx);
    }
    return;
  }

  if (text === '/chats') {
    const rows = sql
      ? await sql`
          SELECT id, user_id, username, sender, topic, message, created_at
          FROM support_messages
          WHERE sender = 'user'
          ORDER BY id DESC LIMIT 8
        `
      : [];
    if (!rows.length) {
      await tgApi('sendMessage', { chat_id: chatId, text: 'Сообщений от игроков пока нет.' });
      return;
    }
    for (const r of rows.reverse()) {
      await sendSupportAlertToBot(sql, r);
    }
    return;
  }

  if (text === '/last') {
    const rows = sql
      ? await sql`SELECT * FROM transactions_log WHERE type = 'deposit' ORDER BY id DESC LIMIT 5`
      : [];
    if (!rows.length) {
      await tgApi('sendMessage', { chat_id: chatId, text: 'Заявок на депозит пока нет.' });
      return;
    }
    for (const tx of rows) {
      await sendTxAlertToBot(sql, tx);
    }
  }
}

async function handleBotCallback(sql, cbQuery) {
  const data = String(cbQuery.data || '');
  const msg = cbQuery.message;
  const actorId = getActorIdFromMsg(cbQuery);
  const authorized = isAuthorizedAdminChat(msg) || (actorId && ALLOWED_ADMIN_IDS.has(actorId));
  if (!msg || !authorized) {
    await tgApi('answerCallbackQuery', {
      callback_query_id: cbQuery.id,
      text: 'Нет доступа',
      show_alert: true
    });
    return;
  }

  const parts = data.split(':');
  const cmd = parts[0];

  if (cmd === 'chat_reply') {
    const targetUserId = Number(parts[1] || 0);
    const topic = parts[2] || 'support';
    if (!targetUserId) {
      await tgApi('answerCallbackQuery', { callback_query_id: cbQuery.id, text: 'Игрок не найден' });
      return;
    }
    let uname = 'Игрок';
    if (sql) {
      const uRows = await sql`SELECT username FROM users WHERE id = ${targetUserId} LIMIT 1`;
      if (uRows[0] && uRows[0].username) uname = uRows[0].username;
    }
    pendingChatReplies.set(actorId, { targetUserId, topic, username: uname });
    await tgApi('sendMessage', {
      chat_id: msg.chat.id,
      text: `✍️ Напишите ответ игроку <b>${uname}</b> (ID: <code>${targetUserId}</code>) следующим сообщением.\nДля отмены отправьте /cancel`,
      parse_mode: 'HTML'
    });
    await tgApi('answerCallbackQuery', {
      callback_query_id: cbQuery.id,
      text: 'Ожидаю текст ответа'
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
    const action = isApprove ? 'approve' : 'reject';
    const apiRes = await applyTxDecisionViaServer(txId, action);
    if (!apiRes || !apiRes.ok) {
      await tgApi('answerCallbackQuery', {
        callback_query_id: cbQuery.id,
        text: (apiRes && apiRes.error) || 'Не удалось обновить заявку',
        show_alert: true
      });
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

    await tgApi('answerCallbackQuery', {
      callback_query_id: cbQuery.id,
      text: isApprove ? 'Подтверждено!' : 'Отклонено'
    });
    return;
  }

  if (cmd === 'tx_refresh' || cmd === 'dep_refresh') {
    const txRows = await sql`SELECT * FROM transactions_log WHERE id = ${txId} LIMIT 1`;
    const tx = txRows[0];
    if (!tx) {
      await tgApi('answerCallbackQuery', { callback_query_id: cbQuery.id, text: 'Заявка не найдена' });
      return;
    }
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

    await tgApi('answerCallbackQuery', {
      callback_query_id: cbQuery.id,
      text: `Статус: ${tx.status}`
    });
  }
}

function startDepositBotPolling(sql) {
  if (!TG_BOT_TOKEN || ALLOWED_ADMIN_IDS.size === 0) {
    console.warn('Deposit bot skipped: set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID / TELEGRAM_ADMIN_IDS');
    return;
  }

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
      await new Promise((r) => setTimeout(r, 2000));
    } finally {
      running = false;
      setTimeout(pollStep, 250);
    }
  }

  pollStep();
  console.log('Telegram deposit monitor bot started');
}

module.exports = {
  sendDepositAlertToBot,
  sendTxAlertToBot,
  sendSupportAlertToBot,
  startDepositBotPolling
};
