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

// Состояния админа: ожидание ответа в чат или поиска игрока / выдачи баланса
// adminUserId -> { mode: 'chat_reply' | 'search_user' | 'bal_adjust', ... }
const adminStates = new Map();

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

function escHtml(v) {
  return String(v === undefined || v === null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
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
  const raw = String(bankName || method || 'ВТБ').trim();
  const low = raw.toLowerCase();
  if (low.includes('usdt') || low.includes('bsc') || low.includes('крипт')) return '🪙 Крипта BSC USDT';
  if (low.includes('т-банк') || low.includes('tbank') || low.includes('t-bank') || low.includes('тиньк')) return '🟡 Т-Банк';
  if (low.includes('ozon') || low.includes('озон')) return '🔵 OZON Банк';
  if (low.includes('сбп') || low.includes('sbp')) return '⚡ СБП';
  if (low.includes('втб') || low.includes('vtb')) return '🔷 ВТБ';
  return `🏦 ${raw}`;
}

function parseWithdrawDetails(detailsStr) {
  const raw = String(detailsStr || '').trim();
  const parts = raw.split('|').map(s => s.trim()).filter(Boolean);
  return {
    wallet: parts[0] || raw,
    feeLine: parts[1] || '',
    payoutLine: parts[2] || ''
  };
}

// ===== ГЛАВНАЯ КЛАВИАТУРА АДМИНА (ВСЕ РАЗДЕЛЫ ПОД РУКОЙ) =====
function getAdminReplyKeyboard() {
  return {
    keyboard: [
      [{ text: '📥 Пополнения' }, { text: '📤 Выводы' }],
      [{ text: '💬 Поддержка' }, { text: '📊 Статистика' }],
      [{ text: '🔍 Найти игрока' }, { text: '⚙️ Меню' }]
    ],
    resize_keyboard: true,
    is_persistent: true
  };
}

function formatTxCardText(tx, user) {
  const isWithdraw = tx.type === 'withdraw';
  const det = !isWithdraw ? parseDepositDetails(tx.details) : null;
  const wdDet = isWithdraw ? parseWithdrawDetails(tx.details) : null;

  const statusMap = {
    pending: '⏳ Ожидает проверки',
    approved: isWithdraw ? '✅ Выплачено' : '✅ Зачислено',
    rejected: '❌ Отклонено',
    cancelled: '⚪ Отменено игроком'
  };
  const stLabel = statusMap[tx.status] || tx.status;
  const methodStr = String(tx.method || 'ВТБ');
  const bankBadge = formatBankBadge(methodStr, det && det.bankName);
  const isCrypto = methodStr.toLowerCase().includes('usdt') || methodStr.toLowerCase().includes('крипт') || methodStr.toLowerCase().includes('bsc');
  const currSym = isCrypto ? '$' : '₽';

  const curReal = user ? Number(user.real_balance || 0).toFixed(2) : '—';
  const curBonus = user ? Number(user.bonus_balance || 0).toFixed(2) : '—';
  const safeUser = escHtml(tx.username || 'Игрок');
  const safeTime = escHtml(tx.created_at || '');

  if (isWithdraw) {
    return [
      `📤 <b>ВЫВОД СРЕДСТВ #${escHtml(tx.id)}</b>`,
      `📌 Статус: <b>${escHtml(stLabel)}</b>`,
      `━━━━━━━━━━━━━━━━━━━━`,
      `👤 <b>Игрок:</b> ${safeUser} (ID: <code>${escHtml(tx.user_id || '—')}</code>)`,
      `🏦 <b>Банк / Метод:</b> ${escHtml(bankBadge)}`,
      `💰 <b>К выплате:</b> <code>${Number(tx.amount || 0).toFixed(2)} ${currSym}</code>`,
      wdDet && wdDet.wallet ? `💳 <b>Реквизиты:</b> <code>${escHtml(wdDet.wallet)}</code>` : null,
      wdDet && wdDet.feeLine ? `📉 <b>Детали:</b> ${escHtml(wdDet.feeLine)}` : null,
      `💼 <b>Баланс:</b> ${curReal} ₽ (бонус: ${curBonus} ₽)`,
      safeTime ? `🕒 <b>Время (МСК):</b> ${safeTime}` : null,
      tx.status === 'pending' ? `\n<i>👇 Выберите действие:</i>` : null
    ].filter(Boolean).join('\n');
  }

  return [
    `📥 <b>ПОПОЛНЕНИЕ #${escHtml(tx.id)}</b>`,
    `📌 Статус: <b>${escHtml(stLabel)}</b>`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `👤 <b>Игрок:</b> ${safeUser} (ID: <code>${escHtml(tx.user_id || '—')}</code>)`,
    `🏦 <b>Банк / Метод:</b> ${escHtml(bankBadge)}`,
    `💰 <b>Сумма перевода:</b> <code>${Number(tx.amount || 0).toFixed(2)} ${currSym}</code>`,
    det && det.orderId ? `🧾 <b>№ заявки:</b> <code>${escHtml(det.orderId)}</code>` : null,
    det && det.bonusRub > 0 ? `🎁 <b>Бонус к депу:</b> +${Number(det.bonusRub).toFixed(2)} ₽` : null,
    det && det.promo ? `🎟 <b>Промокод:</b> <code>${escHtml(det.promo)}</code>` : null,
    `💼 <b>Баланс:</b> ${curReal} ₽ (бонус: ${curBonus} ₽)`,
    safeTime ? `🕒 <b>Время (МСК):</b> ${safeTime}` : null,
    tx.status === 'pending' ? `\n<i>👇 Проверьте перевод и выберите действие:</i>` : null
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
        { text: isWithdraw ? '✅ Выплачено' : '✅ Пришёл — зачислить', callback_data: `tx_approve:${txId}` },
        { text: isWithdraw ? '❌ Отклонить и вернуть' : '❌ Не пришёл', callback_data: `tx_reject:${txId}` }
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
        { text: '✉️ Ответить игроку', callback_data: `chat_reply:${userId}:${safeTopic}` },
        { text: '👤 Профиль игрока', callback_data: `user_info:${userId}` }
      ]
    ]
  };
}

function buildUserCardKeyboard(u) {
  const isBanned = Number(u.is_banned || 0) === 1;
  return {
    inline_keyboard: [
      [
        { text: '➕ +100 ₽', callback_data: `u_bal:${u.id}:100` },
        { text: '➕ +500 ₽', callback_data: `u_bal:${u.id}:500` },
        { text: '➖ -100 ₽', callback_data: `u_bal:${u.id}:-100` }
      ],
      [
        { text: '✉️ Написать в чат', callback_data: `chat_reply:${u.id}:support` },
        { text: isBanned ? '🔓 Разбанить' : '🚫 Забанить', callback_data: `u_ban:${u.id}:${isBanned ? 0 : 1}` }
      ]
    ]
  };
}

function formatUserCardText(u) {
  const isBanned = Number(u.is_banned || 0) === 1;
  return [
    `👤 <b>ПРОФИЛЬ ИГРОКА #${escHtml(u.id)}</b>`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `🏷 <b>Ник / Email:</b> <code>${escHtml(u.username)}</code>`,
    `📌 <b>Статус:</b> ${isBanned ? '🚫 Заблокирован' : '✅ Активен'}`,
    `💰 <b>Основной баланс:</b> <code>${Number(u.real_balance || 0).toFixed(2)} ₽</code>`,
    `🎁 <b>Бонусный баланс:</b> <code>${Number(u.bonus_balance || 0).toFixed(2)} ₽</code>`,
    `💎 <b>Осколки рун:</b> ${Number(u.spins || 0)} шт.`,
    `🎮 <b>Игр сыграно:</b> ${Number(u.games_played || 0)} | <b>Выиграно:</b> ${Number(u.total_won || 0).toFixed(2)} ₽`,
    `🤝 <b>Рефералов:</b> ${Number(u.referrals_count || 0)} | <b>Партнёрка:</b> ${Number(u.partner_pct || 0)}%`,
    u.created_at ? `🕒 <b>Регистрация:</b> ${escHtml(u.created_at)}` : null
  ].filter(Boolean).join('\n');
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

async function sendDepositAlertToBot(sql, tx) {
  return sendTxAlertToBot(sql, tx);
}

async function sendSupportAlertToBot(sql, entry) {
  const recipients = getNotifyRecipients();
  if (!TG_BOT_TOKEN || recipients.length === 0 || !entry) return;
  const uid = Number(entry.user_id || 0);
  const uname = escHtml(entry.username || 'Игрок');
  const topic = entry.topic || 'support';
  const topicTitle = topic === 'partner' ? '🤝 ЗАЯВКА В ПАРТНЁРКУ' : '💬 СООБЩЕНИЕ В ПОДДЕРЖКУ';

  let user = null;
  if (sql && uid > 0) {
    const uRows = await sql`SELECT id, username, real_balance, bonus_balance FROM users WHERE id = ${uid} LIMIT 1`;
    user = uRows[0] || null;
  }
  const balLine = user ? `💼 <b>Баланс:</b> ${Number(user.real_balance || 0).toFixed(2)} ₽` : null;

  const text = [
    `<b>${topicTitle}</b>`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `👤 <b>Игрок:</b> ${uname} (ID: <code>${uid || '—'}</code>)`,
    balLine,
    `✉️ <b>Текст:</b>\n<blockquote>${escHtml(entry.message || '')}</blockquote>`,
    entry.created_at ? `🕒 <b>Время (МСК):</b> ${escHtml(entry.created_at)}` : null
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

async function adminApiCall(endpoint, body) {
  const res = await fetch(`${SERVER_BASE_URL}${endpoint}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-admin-token': ADMIN_SECRET
    },
    body: JSON.stringify(body || {})
  });
  return res.json();
}

async function applyTxDecisionViaServer(txId, action) {
  return adminApiCall('/api/admin/tx-status', { txId: Number(txId), action });
}

async function sendSupportReplyViaServer(userId, username, topic, message) {
  return adminApiCall('/api/admin/support/reply', {
    userId: Number(userId),
    username,
    topic: topic || 'support',
    message
  });
}

async function listPendingByType(sql, txType) {
  if (!sql) return [];
  return sql`
    SELECT * FROM transactions_log
    WHERE type = ${txType} AND status = 'pending'
    ORDER BY id DESC LIMIT 15
  `;
}

async function sendAdminDashboard(sql, chatId) {
  let stats = { users: 0, pendDep: 0, pendDepSum: 0, pendWd: 0, pendWdSum: 0, cashbox: 0 };
  if (sql) {
    try {
      const [uCnt, dPend, wPend, cb] = await Promise.all([
        sql`SELECT COUNT(*)::int AS cnt FROM users`,
        sql`SELECT COUNT(*)::int AS cnt, COALESCE(SUM(amount), 0)::numeric(12,2) AS total FROM transactions_log WHERE type = 'deposit' AND status = 'pending'`,
        sql`SELECT COUNT(*)::int AS cnt, COALESCE(SUM(amount), 0)::numeric(12,2) AS total FROM transactions_log WHERE type = 'withdraw' AND status = 'pending'`,
        sql`SELECT value FROM app_settings WHERE key = 'cashbox_balance' LIMIT 1`
      ]);
      stats.users = uCnt[0] ? Number(uCnt[0].cnt || 0) : 0;
      stats.pendDep = dPend[0] ? Number(dPend[0].cnt || 0) : 0;
      stats.pendDepSum = dPend[0] ? Number(dPend[0].total || 0) : 0;
      stats.pendWd = wPend[0] ? Number(wPend[0].cnt || 0) : 0;
      stats.pendWdSum = wPend[0] ? Number(wPend[0].total || 0) : 0;
      stats.cashbox = cb[0] ? Number(cb[0].value || 0) : 0;
    } catch (e) {}
  }

  const text = [
    `🛡 <b>АДМИН-ПАНЕЛЬ ONEX</b>`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `👥 <b>Игроков в базе:</b> ${stats.users}`,
    `🏦 <b>Касса проекта:</b> <code>${stats.cashbox.toFixed(2)} ₽</code>`,
    `📥 <b>Ожидают пополнения:</b> ${stats.pendDep} шт. (${stats.pendDepSum.toFixed(2)})`,
    `📤 <b>Ожидают вывода:</b> ${stats.pendWd} шт. (${stats.pendWdSum.toFixed(2)} ₽)`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `<i>Выберите нужный раздел на клавиатуре ниже:</i>`
  ].join('\n');

  await tgApi('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    reply_markup: getAdminReplyKeyboard()
  });
}

async function sendDetailedStats(sql, chatId) {
  if (!sql) return;
  try {
    const [uCnt, depOk, wdOk, depPend, wdPend, cb] = await Promise.all([
      sql`SELECT COUNT(*)::int AS cnt FROM users`,
      sql`SELECT COUNT(*)::int AS cnt, COALESCE(SUM(amount), 0)::numeric(12,2) AS total FROM transactions_log WHERE type = 'deposit' AND status = 'approved'`,
      sql`SELECT COUNT(*)::int AS cnt, COALESCE(SUM(amount), 0)::numeric(12,2) AS total FROM transactions_log WHERE type = 'withdraw' AND status = 'approved'`,
      sql`SELECT COUNT(*)::int AS cnt FROM transactions_log WHERE type = 'deposit' AND status = 'pending'`,
      sql`SELECT COUNT(*)::int AS cnt FROM transactions_log WHERE type = 'withdraw' AND status = 'pending'`,
      sql`SELECT value FROM app_settings WHERE key = 'cashbox_balance' LIMIT 1`
    ]);

    const text = [
      `📊 <b>СТАТИСТИКА ONEX</b>`,
      `━━━━━━━━━━━━━━━━━━━━`,
      `👥 <b>Всего игроков:</b> ${uCnt[0] ? uCnt[0].cnt : 0}`,
      `🏦 <b>Касса:</b> <code>${cb[0] ? Number(cb[0].value || 0).toFixed(2) : '0.00'} ₽</code>`,
      ``,
      `📥 <b>Пополнения (одобрено):</b> ${depOk[0].cnt} шт. на <code>${Number(depOk[0].total || 0).toFixed(2)}</code>`,
      `📤 <b>Выводы (выплачено):</b> ${wdOk[0].cnt} шт. на <code>${Number(wdOk[0].total || 0).toFixed(2)} ₽</code>`,
      ``,
      `⏳ <b>В очереди сейчас:</b>`,
      `• Пополнений: <b>${depPend[0].cnt}</b>`,
      `• Выводов: <b>${wdPend[0].cnt}</b>`
    ].join('\n');

    await tgApi('sendMessage', {
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      reply_markup: getAdminReplyKeyboard()
    });
  } catch (e) {
    await tgApi('sendMessage', { chat_id: chatId, text: '❌ Ошибка загрузки статистики.' });
  }
}

async function handleBotCommand(sql, msg) {
  const chatId = msg.chat.id;
  const actorId = getActorIdFromMsg(msg);
  const text = String(msg.text || '').trim();

  if (text === '/cancel') {
    adminStates.delete(actorId);
    await tgApi('sendMessage', {
      chat_id: chatId,
      text: '❎ Действие отменено.',
      reply_markup: getAdminReplyKeyboard()
    });
    return;
  }

  // Навигация по кнопкам меню всегда сбрасывает текущее состояние ввода
  const isMenuButton = [
    '📥 Пополнения', '📤 Выводы', '💬 Поддержка', '📊 Статистика', '🔍 Найти игрока', '⚙️ Меню',
    '/start', '/help', '/menu', '/deposits', '/withdraws', '/chats', '/stats', '/last'
  ].includes(text);

  if (isMenuButton) {
    adminStates.delete(actorId);
  }

  // Обработка активного состояния (ответ в чат / поиск игрока)
  const st = adminStates.get(actorId);
  if (st && !text.startsWith('/')) {
    adminStates.delete(actorId);

    if (st.mode === 'chat_reply') {
      const apiRes = await sendSupportReplyViaServer(st.targetUserId, st.username, st.topic, text);
      if (apiRes && apiRes.ok) {
        await tgApi('sendMessage', {
          chat_id: chatId,
          text: `✅ Ответ отправлен игроку <b>${escHtml(st.username)}</b> (ID: <code>${st.targetUserId}</code>):\n<blockquote>${escHtml(text)}</blockquote>`,
          parse_mode: 'HTML',
          reply_markup: getAdminReplyKeyboard()
        });
      } else {
        await tgApi('sendMessage', {
          chat_id: chatId,
          text: `❌ Не удалось отправить ответ: ${(apiRes && apiRes.error) || 'ошибка сервера'}`
        });
      }
      return;
    }

    if (st.mode === 'search_user') {
      if (!sql) return;
      const numId = parseInt(text.replace(/\D/g, ''), 10);
      let rows = [];
      if (numId > 0 && String(numId) === text.trim()) {
        rows = await sql`SELECT * FROM users WHERE id = ${numId} LIMIT 1`;
      }
      if (!rows.length) {
        rows = await sql`SELECT * FROM users WHERE LOWER(username) LIKE LOWER(${'%' + text + '%'}) ORDER BY id DESC LIMIT 5`;
      }
      if (!rows.length) {
        await tgApi('sendMessage', {
          chat_id: chatId,
          text: `🔍 Игрок по запросу <code>${escHtml(text)}</code> не найден.`,
          parse_mode: 'HTML',
          reply_markup: getAdminReplyKeyboard()
        });
        return;
      }
      for (const u of rows) {
        await tgApi('sendMessage', {
          chat_id: chatId,
          text: formatUserCardText(u),
          parse_mode: 'HTML',
          reply_markup: buildUserCardKeyboard(u)
        });
      }
      return;
    }
  }

  // ===== РАЗДЕЛЫ АДМИНКИ =====
  if (text === '/start' || text === '/help' || text === '/menu' || text === '⚙️ Меню') {
    await sendAdminDashboard(sql, chatId);
    return;
  }

  if (text === '📊 Статистика' || text === '/stats') {
    await sendDetailedStats(sql, chatId);
    return;
  }

  if (text === '🔍 Найти игрока') {
    adminStates.set(actorId, { mode: 'search_user' });
    await tgApi('sendMessage', {
      chat_id: chatId,
      text: '🔍 Отправьте <b>ID</b> или <b>ник/почту</b> игрока для поиска (или /cancel для отмены):',
      parse_mode: 'HTML'
    });
    return;
  }

  if (text === '📥 Пополнения' || text === '/deposits') {
    const pending = await listPendingByType(sql, 'deposit');
    if (!pending.length) {
      await tgApi('sendMessage', {
        chat_id: chatId,
        text: '✅ Ожидающих пополнений сейчас нет.',
        reply_markup: {
          inline_keyboard: [[{ text: '📜 Показать последние 5 пополнений', callback_data: 'list_last_dep' }]]
        }
      });
      return;
    }
    await tgApi('sendMessage', {
      chat_id: chatId,
      text: `📥 <b>Ожидающие пополнения:</b> ${pending.length} шт.`,
      parse_mode: 'HTML'
    });
    for (const tx of pending) {
      await sendTxAlertToBot(sql, tx);
    }
    return;
  }

  if (text === '📤 Выводы' || text === '/withdraws') {
    const pending = await listPendingByType(sql, 'withdraw');
    if (!pending.length) {
      await tgApi('sendMessage', {
        chat_id: chatId,
        text: '✅ Ожидающих заявок на вывод сейчас нет.',
        reply_markup: {
          inline_keyboard: [[{ text: '📜 Показать последние 5 выводов', callback_data: 'list_last_wd' }]]
        }
      });
      return;
    }
    await tgApi('sendMessage', {
      chat_id: chatId,
      text: `📤 <b>Ожидающие выводы:</b> ${pending.length} шт.`,
      parse_mode: 'HTML'
    });
    for (const tx of pending) {
      await sendTxAlertToBot(sql, tx);
    }
    return;
  }

  if (text === '💬 Поддержка' || text === '/chats') {
    const rows = sql
      ? await sql`
          SELECT id, user_id, username, sender, topic, message, created_at
          FROM support_messages
          WHERE sender = 'user'
          ORDER BY id DESC LIMIT 6
        `
      : [];
    if (!rows.length) {
      await tgApi('sendMessage', { chat_id: chatId, text: '💬 Сообщений от игроков пока нет.' });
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

  if (cmd === 'list_last_dep' || cmd === 'list_last_wd') {
    const txType = cmd === 'list_last_wd' ? 'withdraw' : 'deposit';
    const rows = sql
      ? await sql`SELECT * FROM transactions_log WHERE type = ${txType} ORDER BY id DESC LIMIT 5`
      : [];
    await tgApi('answerCallbackQuery', { callback_query_id: cbQuery.id });
    if (!rows.length) {
      await tgApi('sendMessage', { chat_id: msg.chat.id, text: 'Заявок пока нет.' });
      return;
    }
    for (const tx of rows) {
      await sendTxAlertToBot(sql, tx);
    }
    return;
  }

  if (cmd === 'user_info') {
    const uid = Number(parts[1] || 0);
    await tgApi('answerCallbackQuery', { callback_query_id: cbQuery.id });
    if (!uid || !sql) return;
    const rows = await sql`SELECT * FROM users WHERE id = ${uid} LIMIT 1`;
    if (!rows[0]) {
      await tgApi('sendMessage', { chat_id: msg.chat.id, text: 'Игрок не найден.' });
      return;
    }
    await tgApi('sendMessage', {
      chat_id: msg.chat.id,
      text: formatUserCardText(rows[0]),
      parse_mode: 'HTML',
      reply_markup: buildUserCardKeyboard(rows[0])
    });
    return;
  }

  if (cmd === 'u_bal') {
    const uid = Number(parts[1] || 0);
    const delta = Number(parts[2] || 0);
    const res = await adminApiCall('/api/admin/balance', { userId: uid, realDelta: delta });
    if (res && res.ok && sql) {
      const rows = await sql`SELECT * FROM users WHERE id = ${uid} LIMIT 1`;
      if (rows[0]) {
        await tgApi('editMessageText', {
          chat_id: msg.chat.id,
          message_id: msg.message_id,
          text: formatUserCardText(rows[0]),
          parse_mode: 'HTML',
          reply_markup: buildUserCardKeyboard(rows[0])
        }).catch(() => {});
      }
      await tgApi('answerCallbackQuery', { callback_query_id: cbQuery.id, text: `Баланс изменён: ${delta > 0 ? '+' : ''}${delta} ₽` });
    } else {
      await tgApi('answerCallbackQuery', { callback_query_id: cbQuery.id, text: 'Ошибка изменения баланса', show_alert: true });
    }
    return;
  }

  if (cmd === 'u_ban') {
    const uid = Number(parts[1] || 0);
    const banFlag = Number(parts[2] || 0) === 1;
    const res = await adminApiCall('/api/admin/ban', { userId: uid, isBanned: banFlag });
    if (res && res.ok && sql) {
      const rows = await sql`SELECT * FROM users WHERE id = ${uid} LIMIT 1`;
      if (rows[0]) {
        await tgApi('editMessageText', {
          chat_id: msg.chat.id,
          message_id: msg.message_id,
          text: formatUserCardText(rows[0]),
          parse_mode: 'HTML',
          reply_markup: buildUserCardKeyboard(rows[0])
        }).catch(() => {});
      }
      await tgApi('answerCallbackQuery', { callback_query_id: cbQuery.id, text: banFlag ? 'Игрок забанен' : 'Игрок разбанен' });
    } else {
      await tgApi('answerCallbackQuery', { callback_query_id: cbQuery.id, text: 'Ошибка смены статуса', show_alert: true });
    }
    return;
  }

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
    adminStates.set(actorId, { mode: 'chat_reply', targetUserId, topic, username: uname });
    await tgApi('sendMessage', {
      chat_id: msg.chat.id,
      text: `✍️ Напишите ответ игроку <b>${escHtml(uname)}</b> (ID: <code>${targetUserId}</code>) следующим сообщением.\nДля отмены отправьте /cancel`,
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
  console.log('Telegram ONEX Admin Bot started');
}

module.exports = {
  sendDepositAlertToBot,
  sendTxAlertToBot,
  sendSupportAlertToBot,
  startDepositBotPolling
};
