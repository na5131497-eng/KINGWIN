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

function getNotifyRecipients() {
  if (ALLOWED_ADMIN_IDS.size > 0) {
    return Array.from(ALLOWED_ADMIN_IDS);
  }
  return TG_CHAT_ID ? [TG_CHAT_ID] : [];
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

function formatDepositCardText(tx, user) {
  const det = parseDepositDetails(tx.details);
  const statusMap = {
    pending: '⏳ Ожидает проверки',
    approved: '✅ Зачислен',
    rejected: '❌ Отклонён'
  };
  const stLabel = statusMap[tx.status] || tx.status;
  const isCrypto = String(tx.method || '').toLowerCase().includes('usdt') || String(tx.method || '').toLowerCase().includes('крипт') || String(tx.method || '').toLowerCase().includes('bsc');
  const currSym = isCrypto ? '$' : '₽';
  const curReal = user ? Number(user.real_balance || 0).toFixed(2) : '—';
  const curBonus = user ? Number(user.bonus_balance || 0).toFixed(2) : '—';

  return [
    `💰 <b>Депозит #${tx.id}</b> • ${stLabel}`,
    `Игрок: <b>${tx.username || 'Игрок'}</b> (ID: <code>${tx.user_id || '—'}</code>)`,
    `Сумма заявки: <b>${Number(tx.amount || 0).toFixed(2)} ${currSym}</b> (${tx.method || 'ONEX'})`,
    det.orderId ? `ID перевода / заказа: <code>${det.orderId}</code>` : null,
    det.bonusRub > 0 ? `Бонус к заявке: +${det.bonusRub} ₽` : null,
    det.promo ? `Промокод: <code>${det.promo}</code>` : null,
    `Баланс игрока сейчас: <b>${curReal} ₽</b> (бонус: ${curBonus} ₽)`,
    `Время: ${tx.created_at || ''}`
  ].filter(Boolean).join('\n');
}

function buildDepositKeyboard(txId, status) {
  if (status !== 'pending') {
    return { inline_keyboard: [] };
  }
  return {
    inline_keyboard: [
      [
        { text: '✅ Пришёл — зачислить', callback_data: `dep_approve:${txId}` },
        { text: '❌ Не пришёл / отклон.', callback_data: `dep_reject:${txId}` }
      ],
      [
        { text: '🔄 Обновить статус', callback_data: `dep_refresh:${txId}` }
      ]
    ]
  };
}

// Отправляет карточку депозита всем разрешённым админам (из TELEGRAM_ADMIN_IDS и TELEGRAM_CHAT_ID)
async function sendDepositAlertToBot(sql, tx) {
  const recipients = getNotifyRecipients();
  if (!TG_BOT_TOKEN || recipients.length === 0) return;
  let user = null;
  if (sql && tx && tx.user_id) {
    const uRows = await sql`SELECT id, username, real_balance, bonus_balance FROM users WHERE id = ${Number(tx.user_id)} LIMIT 1`;
    user = uRows[0] || null;
  }
  const cardText = formatDepositCardText(tx, user);
  const keyboard = buildDepositKeyboard(tx.id, tx.status);

  for (const targetChatId of recipients) {
    await tgApi('sendMessage', {
      chat_id: targetChatId,
      text: cardText,
      parse_mode: 'HTML',
      reply_markup: keyboard
    }).catch(() => {});
  }
}

async function applyDepositDecisionViaServer(txId, action) {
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

async function listPendingDeposits(sql) {
  if (!sql) return [];
  return sql`
    SELECT * FROM transactions_log
    WHERE type = 'deposit' AND status = 'pending'
    ORDER BY id DESC LIMIT 15
  `;
}

async function handleBotCommand(sql, msg) {
  const chatId = msg.chat.id;
  const text = String(msg.text || '').trim();

  if (text === '/start' || text === '/help' || text === '/deposits') {
    const pending = await listPendingDeposits(sql);
    if (!pending.length) {
      await tgApi('sendMessage', {
        chat_id: chatId,
        text: '✅ Ожидающих депозитов сейчас нет.\n\nКоманды:\n/deposits — показать ожидающие заявки на депозит\n/last — последние 5 депозитов',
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
      await sendDepositAlertToBot(sql, tx);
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
      await sendDepositAlertToBot(sql, tx);
    }
  }
}

async function handleBotCallback(sql, cbQuery) {
  const data = String(cbQuery.data || '');
  const msg = cbQuery.message;
  const authorized = isAuthorizedAdminChat(msg) || (cbQuery.from && ALLOWED_ADMIN_IDS.has(String(cbQuery.from.id)));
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
  const txId = Number(parts[1] || 0);

  if (!txId || !sql) {
    await tgApi('answerCallbackQuery', { callback_query_id: cbQuery.id, text: 'Заявка не найдена' });
    return;
  }

  if (cmd === 'dep_approve' || cmd === 'dep_reject') {
    const action = cmd === 'dep_approve' ? 'approve' : 'reject';
    const apiRes = await applyDepositDecisionViaServer(txId, action);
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
        text: formatDepositCardText(tx, user),
        parse_mode: 'HTML',
        reply_markup: buildDepositKeyboard(tx.id, tx.status)
      }).catch(() => {});
    }

    await tgApi('answerCallbackQuery', {
      callback_query_id: cbQuery.id,
      text: action === 'approve' ? 'Депозит зачислен!' : 'Депозит отклонён'
    });
    return;
  }

  if (cmd === 'dep_refresh') {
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
      text: formatDepositCardText(tx, user),
      parse_mode: 'HTML',
      reply_markup: buildDepositKeyboard(tx.id, tx.status)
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
  startDepositBotPolling
};
