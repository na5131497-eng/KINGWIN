const TG_BOT_TOKEN = String(
  process.env.TELEGRAM_BOT_TOKEN ||
  process.env.TG_BOT_TOKEN ||
  process.env.BOT_TOKEN ||
  ''
).trim();

const TG_CHAT_IDS_RAW = String(
  process.env.TELEGRAM_CHAT_ID ||
  process.env.TG_CHAT_ID ||
  process.env.ADMIN_CHAT_ID ||
  '5237767912,1722941306'
).trim();

const ALLOWED_ADMIN_CHAT_IDS = new Set(
  TG_CHAT_IDS_RAW
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
);

const TG_CHAT_ID = Array.from(ALLOWED_ADMIN_CHAT_IDS)[0] || '';

function isAllowedAdminChat(chatId) {
  return ALLOWED_ADMIN_CHAT_IDS.has(String(chatId || '').trim());
}

function getAdminChatIds() {
  return Array.from(ALLOWED_ADMIN_CHAT_IDS);
}

const SITE_BASE_URL = String(process.env.SERVER_BASE_URL || 'https://onexplay.site').replace(/\/+$/, '');
const ADMIN_SECRET = String(process.env.ADMIN_SECRET || '56upahos_').trim();

// Состояние диалога администратора в боте (поиск игрока по ID, активный чат)
const adminSessions = new Map(); // chatId -> { mode: 'idle' | 'await_user_id' | 'chatting', targetUserId: number | null, sinceId: number }

function escHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function nowMskStr() {
  const d = new Date(Date.now() + 3 * 3600 * 1000);
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${String(d.getUTCFullYear()).slice(-2)} | ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

async function tgApi(method, payload) {
  if (!TG_BOT_TOKEN) return null;
  try {
    const res = await fetch(`https://api.telegram.org/bot${TG_BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || (data && data.ok === false)) {
      console.error(`[TG ${method}] error:`, data);
      return null;
    }
    return data;
  } catch (e) {
    console.error(`[TG ${method}] network error:`, e && e.message);
    return null;
  }
}

function mainMenuKeyboard() {
  return {
    keyboard: [
      [
        { text: '💳 Пополнения' },
        { text: '💸 Выводы' }
      ],
      [
        { text: '💬 Поддержка' },
        { text: '📊 Статус' }
      ]
    ],
    resize_keyboard: true,
    persistent: true
  };
}

function chatControlKeyboard(userId) {
  return {
    inline_keyboard: [
      [
        { text: '🔄 Обновить чат', callback_data: `sup_view:${userId}` },
        { text: '🔒 Завершить чат', callback_data: `sup_close:${userId}` }
      ]
    ]
  };
}

async function sendAdminHtmlAlert(htmlText, replyMarkup, targetChatId) {
  if (!TG_BOT_TOKEN) return false;
  const targets = targetChatId ? [String(targetChatId).trim()] : getAdminChatIds();
  if (!targets.length) return false;
  let anyOk = false;
  for (const chatId of targets) {
    if (!chatId) continue;
    const body = {
      chat_id: chatId,
      text: htmlText,
      parse_mode: 'HTML',
      disable_web_page_preview: true
    };
    if (replyMarkup) body.reply_markup = replyMarkup;
    const res = await tgApi('sendMessage', body);
    if (res && res.ok) anyOk = true;
  }
  return anyOk;
}

// Отправляет чек в ТГ-бот ТОЛЬКО по подтверждённым депозитам или заявкам на вывод
async function sendTxAlertToBot(sql, tx) {
  if (!tx || !TG_BOT_TOKEN || !TG_CHAT_ID) return false;

  if (tx.type === 'deposit') {
    if (String(tx.status) !== 'approved') return false;
    let det = {};
    try { det = JSON.parse(tx.details || '{}'); } catch (_) {}
    const isCrypto = String(tx.method || '').toLowerCase().includes('usdt') || String(tx.method || '').toLowerCase().includes('крипт');
    const unit = isCrypto ? 'USDT' : '₽';
    const orderId = det.orderId || ('DEP-' + tx.id);
    const html =
      `✅ <b>ПОДТВЕРЖДЁННЫЙ ЧЕК ПОПОЛНЕНИЯ</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `👤 <b>Игрок:</b> ${escHtml(tx.username)} (ID: <code>${tx.user_id}</code>)\n` +
      `🏦 <b>Метод:</b> ${escHtml(tx.method || 'ONEX')}\n` +
      `💰 <b>Оплачено:</b> <code>${Number(tx.amount || 0).toFixed(2)} ${unit}</code>\n` +
      `🧾 <b>Чек / Заказ:</b> <code>${escHtml(orderId)}</code>\n` +
      `🕒 <b>Время (МСК):</b> ${escHtml(tx.created_at || nowMskStr())}`;
    return sendAdminHtmlAlert(html);
  }

  if (tx.type === 'withdraw') {
    const html =
      `💸 <b>ЗАЯВКА НА ВЫВОД #${tx.id}</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `👤 <b>Игрок:</b> ${escHtml(tx.username)} (ID: <code>${tx.user_id}</code>)\n` +
      `🏦 <b>Банк / Метод:</b> ${escHtml(tx.method || 'ONEX')}\n` +
      `✅ <b>К выплате:</b> <code>${Number(tx.amount || 0).toFixed(2)} ₽</code>\n` +
      `📋 <b>Детали:</b> <code>${escHtml(tx.details || '')}</code>\n` +
      `🕒 <b>Время (МСК):</b> ${escHtml(tx.created_at || nowMskStr())}`;
    const kb = {
      inline_keyboard: [[
        { text: '✅ Выплачено', callback_data: `wd_ok:${tx.id}` },
        { text: '❌ Отклонить', callback_data: `wd_no:${tx.id}` }
      ]]
    };
    return sendAdminHtmlAlert(html, kb);
  }

  return false;
}

async function sendDepositAlertToBot(sql, tx) {
  return sendTxAlertToBot(sql, tx);
}

async function sendSupportAlertToBot(sql, entry) {
  if (!entry || !TG_BOT_TOKEN || !TG_CHAT_ID) return false;
  const uid = Number(entry.user_id || 0);
  const chatUrl = `${SITE_BASE_URL}/support-chat?token=${encodeURIComponent(ADMIN_SECRET)}&userId=${uid}`;
  const html =
    `💬 <b>НОВОЕ ОБРАЩЕНИЕ В ПОДДЕРЖКУ</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `👤 <b>Игрок:</b> ${escHtml(entry.username)} (ID: <code>${uid}</code>)\n` +
    `🏷 <b>Тема:</b> ${escHtml(entry.topic || 'support')}\n` +
    `✉️ <b>Сообщение:</b>\n${escHtml(entry.message)}\n` +
    `🕒 <b>Время (МСК):</b> ${escHtml(entry.created_at || nowMskStr())}`;
  const kb = {
    inline_keyboard: [
      [
        { text: '💬 Открыть чат в боте', callback_data: `sup_open:${uid}` },
        { text: '🔒 Завершить чат', callback_data: `sup_close:${uid}` }
      ],
      [
        { text: '🌐 Веб-чат', url: chatUrl }
      ]
    ]
  };
  return sendAdminHtmlAlert(html, kb);
}

async function renderSupportThreadToBot(sql, chatId, userId, announceConnect = false) {
  if (!sql) return;
  const uid = Number(userId || 0);
  const uRows = await sql`SELECT id, username, real_balance, bonus_balance FROM users WHERE id = ${uid} LIMIT 1`;
  const user = uRows[0];
  if (!user) {
    await sendAdminHtmlAlert(`❌ Игрок с ID <code>${uid}</code> не найден.`, mainMenuKeyboard(), chatId);
    return;
  }

  const allMsgs = await sql`
    SELECT id, sender, message, created_at
    FROM support_messages
    WHERE user_id = ${uid}
    ORDER BY id ASC
    LIMIT 120
  `;

  // Находим точку, с которой игрок позвал поддержку (последний запрос от user после закрытия, либо с начала истории)
  let lastCloseIdx = -1;
  for (let i = 0; i < allMsgs.length; i++) {
    if (allMsgs[i].sender === 'system' && /закрыт|завершен/i.test(String(allMsgs[i].message || ''))) {
      lastCloseIdx = i;
    }
  }
  const threadMsgs = lastCloseIdx >= 0 ? allMsgs.slice(lastCloseIdx + 1) : allMsgs;
  const sinceId = threadMsgs.length ? Number(threadMsgs[0].id || 0) : 0;

  if (announceConnect) {
    const last = allMsgs[allMsgs.length - 1];
    if (!(last && last.sender === 'system' && String(last.message || '').includes('подключилась'))) {
      await sql`
        INSERT INTO support_messages (user_id, username, sender, topic, message, created_at)
        VALUES (${uid}, ${user.username}, 'system', 'support', 'Поддержка подключилась к чату', ${nowMskStr()})
      `;
    }
  }

  adminSessions.set(String(chatId), {
    mode: 'chatting',
    targetUserId: uid,
    sinceId
  });

  const lines = threadMsgs.map(m => {
    const tag = m.sender === 'user' ? '👤 Игрок' : (m.sender === 'system' ? '🔵 Система' : '🛡 Поддержка');
    return `${tag} <i>(${escHtml(m.created_at || '')})</i>:\n${escHtml(m.message || '')}`;
  });

  const header =
    `💬 <b>ЧАТ ПОДДЕРЖКИ • ${escHtml(user.username)}</b> (ID: <code>${uid}</code>)\n` +
    `💰 Баланс: <code>${Number(user.real_balance || 0).toFixed(2)} ₽</code> (бонус: ${Number(user.bonus_balance || 0).toFixed(2)} ₽)\n` +
    `━━━━━━━━━━━━━━━━━━━━\n`;

  const bodyText = lines.length
    ? lines.join('\n\n')
    : '<i>Сообщений с момента вызова поддержки пока нет.</i>';

  const footer =
    `\n━━━━━━━━━━━━━━━━━━━━\n` +
    `<i>Напишите текст следующим сообщением — он уйдёт игроку в чат.</i>`;

  await sendAdminHtmlAlert(header + bodyText + footer, chatControlKeyboard(uid), chatId);
}

async function closeSupportChat(sql, chatId, userId) {
  if (!sql) return;
  const uid = Number(userId || 0);
  const uRows = await sql`SELECT username FROM users WHERE id = ${uid} LIMIT 1`;
  const uname = (uRows[0] && uRows[0].username) || 'Игрок';

  await sql`
    INSERT INTO support_messages (user_id, username, sender, topic, message, created_at)
    VALUES (${uid}, ${uname}, 'system', 'support', 'Чат закрыт поддержкой', ${nowMskStr()})
  `;
  await sql`
    INSERT INTO user_notifications (user_id, title, text, is_read, created_at)
    VALUES (${uid}, 'Чат поддержки завершён', 'Оператор завершил диалог. При необходимости вы можете открыть новое обращение.', 0, ${nowMskStr()})
  `.catch(() => {});

  adminSessions.set(String(chatId), { mode: 'idle', targetUserId: null, sinceId: 0 });
  await sendAdminHtmlAlert(
    `🔒 Чат с игроком <b>${escHtml(uname)}</b> (ID: <code>${uid}</code>) завершён.`,
    mainMenuKeyboard(),
    chatId
  );
}

let pollingStarted = false;
function startDepositBotPolling(sql) {
  if (pollingStarted) return;
  if (!TG_BOT_TOKEN || !TG_CHAT_ID) {
    console.warn('[TG Bot] TELEGRAM_BOT_TOKEN или TELEGRAM_CHAT_ID не заданы в .env — поллинг бота отключён.');
    return;
  }
  pollingStarted = true;
  let offset = 0;

  tgApi('deleteWebhook', { drop_pending_updates: false }).catch(() => {});

  async function pollLoop() {
    try {
      const res = await fetch(`https://api.telegram.org/bot${TG_BOT_TOKEN}/getUpdates?timeout=25&offset=${offset}`);
      const data = await res.json().catch(() => null);
      if (data && data.ok && Array.isArray(data.result)) {
        for (const upd of data.result) {
          offset = Math.max(offset, Number(upd.update_id || 0) + 1);

          // 1) Inline-кнопки (выводы + открытие/обновление/завершение чата поддержки)
          if (upd.callback_query) {
            const cq = upd.callback_query;
            const fromChatId = String((cq.message && cq.message.chat && cq.message.chat.id) || '');
            if (!isAllowedAdminChat(fromChatId)) {
              await tgApi('answerCallbackQuery', { callback_query_id: cq.id, text: 'Нет доступа', show_alert: true });
              continue;
            }
            const parts = String(cq.data || '').split(':');
            const act = parts[0];
            const valId = parseInt(parts[1] || '0', 10);

            if ((act === 'wd_ok' || act === 'wd_no') && valId > 0 && sql) {
              const rows = await sql`SELECT * FROM transactions_log WHERE id = ${valId} AND type = 'withdraw' LIMIT 1`;
              const tx = rows[0];
              if (!tx || tx.status !== 'pending') {
                await tgApi('answerCallbackQuery', { callback_query_id: cq.id, text: 'Заявка уже обработана' });
                continue;
              }
              if (act === 'wd_ok') {
                await sql`UPDATE transactions_log SET status = 'approved' WHERE id = ${valId}`;
                await sql`
                  INSERT INTO user_notifications (user_id, title, text, is_read, created_at)
                  VALUES (${Number(tx.user_id)}, 'Вывод выполнен', ${`Выплата ${Number(tx.amount).toFixed(2)} ₽ (${tx.method}) отправлена.`}, 0, ${nowMskStr()})
                `.catch(() => {});
                await tgApi('answerCallbackQuery', { callback_query_id: cq.id, text: 'Выплачено ✅' });
                await tgApi('editMessageReplyMarkup', { chat_id: fromChatId, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [] } });
                await sendAdminHtmlAlert(`✅ Вывод <b>#${valId}</b> (${Number(tx.amount).toFixed(2)} ₽) подтверждён.`, null, fromChatId);
              } else {
                await sql`UPDATE transactions_log SET status = 'rejected' WHERE id = ${valId}`;
                await sql`UPDATE users SET real_balance = real_balance + ${Number(tx.amount)} WHERE id = ${Number(tx.user_id)}`;
                await sql`
                  INSERT INTO user_notifications (user_id, title, text, is_read, created_at)
                  VALUES (${Number(tx.user_id)}, 'Вывод отклонён', ${`${Number(tx.amount).toFixed(2)} ₽ возвращены на основной баланс.`}, 0, ${nowMskStr()})
                `.catch(() => {});
                await tgApi('answerCallbackQuery', { callback_query_id: cq.id, text: 'Отклонено ❌' });
                await tgApi('editMessageReplyMarkup', { chat_id: fromChatId, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [] } });
                await sendAdminHtmlAlert(`❌ Вывод <b>#${valId}</b> отклонён, средства возвращены игроку.`, null, fromChatId);
              }
            } else if (act === 'sup_open' && valId > 0) {
              await tgApi('answerCallbackQuery', { callback_query_id: cq.id, text: 'Открываю чат...' });
              await renderSupportThreadToBot(sql, fromChatId, valId, true);
            } else if (act === 'sup_view' && valId > 0) {
              await tgApi('answerCallbackQuery', { callback_query_id: cq.id, text: 'Обновлено' });
              await renderSupportThreadToBot(sql, fromChatId, valId, false);
            } else if (act === 'sup_close' && valId > 0) {
              await tgApi('answerCallbackQuery', { callback_query_id: cq.id, text: 'Чат завершён' });
              await closeSupportChat(sql, fromChatId, valId);
            }
            continue;
          }

          // 2) Сообщения администратора в чате бота
          if (upd.message && isAllowedAdminChat(upd.message.chat && upd.message.chat.id) && typeof upd.message.text === 'string') {
            const chatId = String(upd.message.chat.id);
            const text = upd.message.text.trim();
            if (!text) continue;

            // Команды / меню
            if (text === '/start' || text === '/menu') {
              adminSessions.set(chatId, { mode: 'idle', targetUserId: null, sinceId: 0 });
              await sendAdminHtmlAlert(
                `🛡 <b>Панель управления ONEX</b>\nВыберите раздел в меню ниже.`,
                mainMenuKeyboard(),
                chatId
              );
              continue;
            }

            if (text === '💳 Пополнения') {
              adminSessions.set(chatId, { mode: 'idle', targetUserId: null, sinceId: 0 });
              const rows = sql
                ? await sql`SELECT id, user_id, username, method, amount, created_at FROM transactions_log WHERE type = 'deposit' AND status = 'approved' ORDER BY id DESC LIMIT 10`
                : [];
              const msg = rows.length
                ? `💳 <b>Последние подтверждённые пополнения:</b>\n\n` + rows.map(r => `• #${r.id} — <b>${escHtml(r.username)}</b> (ID: <code>${r.user_id}</code>) • <code>${Number(r.amount).toFixed(2)} ₽</code> (${escHtml(r.method)}) • <i>${escHtml(r.created_at)}</i>`).join('\n')
                : '💳 Подтверждённых пополнений пока нет.';
              await sendAdminHtmlAlert(msg, mainMenuKeyboard(), chatId);
              continue;
            }

            if (text === '💸 Выводы') {
              adminSessions.set(chatId, { mode: 'idle', targetUserId: null, sinceId: 0 });
              const rows = sql
                ? await sql`SELECT id, user_id, username, method, amount, details, created_at FROM transactions_log WHERE type = 'withdraw' AND status = 'pending' ORDER BY id DESC LIMIT 10`
                : [];
              if (!rows.length) {
                await sendAdminHtmlAlert('💸 Ожидающих заявок на вывод нет.', mainMenuKeyboard(), chatId);
              } else {
                for (const r of rows) {
                  await sendTxAlertToBot(sql, r);
                }
              }
              continue;
            }

            if (text === '📊 Статус') {
              const uCnt = sql ? await sql`SELECT COUNT(*)::int AS c FROM users` : [{ c: 0 }];
              const pCnt = sql ? await sql`SELECT COUNT(*)::int AS c FROM transactions_log WHERE type = 'deposit' AND status = 'approved'` : [{ c: 0 }];
              const wCnt = sql ? await sql`SELECT COUNT(*)::int AS c FROM transactions_log WHERE type = 'withdraw' AND status = 'pending'` : [{ c: 0 }];
              await sendAdminHtmlAlert(
                `📊 <b>Статус ONEX</b>\n` +
                `👥 Игроков: <code>${uCnt[0].c}</code>\n` +
                `✅ Оплаченных пополнений: <code>${pCnt[0].c}</code>\n` +
                `⏳ Выводов в ожидании: <code>${wCnt[0].c}</code>`,
                mainMenuKeyboard(),
                chatId
              );
              continue;
            }

            if (text === '💬 Поддержка') {
              adminSessions.set(chatId, { mode: 'await_user_id', targetUserId: null, sinceId: 0 });
              const activeCalls = sql
                ? await sql`
                    SELECT DISTINCT ON (user_id) user_id, username, message, created_at
                    FROM support_messages
                    WHERE sender = 'user'
                    ORDER BY user_id, id DESC
                    LIMIT 10
                  `
                : [];
              const listTxt = activeCalls.length
                ? '\n\n<b>Последние обращения:</b>\n' + activeCalls.map(a => `• ID <code>${a.user_id}</code> — <b>${escHtml(a.username)}</b>: ${escHtml(String(a.message || '').slice(0, 60))}`).join('\n')
                : '';
              await sendAdminHtmlAlert(
                `💬 <b>Переход в поддержку</b>\nВведите <b>ID игрока</b>, чтобы найти его и открыть чат с ним.` + listTxt,
                mainMenuKeyboard(),
                chatId
              );
              continue;
            }

            const sess = adminSessions.get(chatId) || { mode: 'idle', targetUserId: null, sinceId: 0 };

            // Ожидание ID игрока для открытия чата
            if (sess.mode === 'await_user_id') {
              const uid = parseInt(text.replace(/\D/g, ''), 10);
              if (!uid) {
                await sendAdminHtmlAlert('❌ Введите корректный числовой ID игрока.', mainMenuKeyboard(), chatId);
                continue;
              }
              await renderSupportThreadToBot(sql, chatId, uid, true);
              continue;
            }

            // Режим живого чата с игроком
            if (sess.mode === 'chatting' && sess.targetUserId && sql) {
              if (/^(\/end|завершить чат|закрыть чат)$/i.test(text)) {
                await closeSupportChat(sql, chatId, sess.targetUserId);
                continue;
              }
              const uid = Number(sess.targetUserId);
              const uRows = await sql`SELECT username FROM users WHERE id = ${uid} LIMIT 1`;
              const uname = (uRows[0] && uRows[0].username) || 'Игрок';
              await sql`
                INSERT INTO support_messages (user_id, username, sender, topic, message, created_at)
                VALUES (${uid}, ${uname}, 'admin', 'support', ${text}, ${nowMskStr()})
              `;
              await sendAdminHtmlAlert(`✉️ Отправлено игроку <b>${escHtml(uname)}</b> (ID: <code>${uid}</code>).`, chatControlKeyboard(uid), chatId);
              continue;
            }

            // Ответ реплаем на любое сообщение с ID:123
            if (upd.message.reply_to_message && sql) {
              const origText = String(upd.message.reply_to_message.text || '');
              const m = origText.match(/ID:(\d+)/);
              const targetUid = m ? parseInt(m[1], 10) : 0;
              if (targetUid > 0) {
                const uRows = await sql`SELECT username FROM users WHERE id = ${targetUid} LIMIT 1`;
                const uname = (uRows[0] && uRows[0].username) || 'Игрок';
                await sql`
                  INSERT INTO support_messages (user_id, username, sender, topic, message, created_at)
                  VALUES (${targetUid}, ${uname}, 'admin', 'support', ${text}, ${nowMskStr()})
                `;
                await sendAdminHtmlAlert(`✉️ Ответ отправлен игроку <b>${escHtml(uname)}</b> (ID: <code>${targetUid}</code>).`, chatControlKeyboard(targetUid), chatId);
              }
            }
          }
        }
      }
    } catch (e) {
      await new Promise(r => setTimeout(r, 3000));
    }
    setTimeout(pollLoop, 400);
  }

  pollLoop();
  console.log('[TG Bot] Polling started for allowed chats:', getAdminChatIds().join(','));
}

module.exports = {
  sendDepositAlertToBot,
  sendTxAlertToBot,
  sendSupportAlertToBot,
  sendAdminHtmlAlert,
  startDepositBotPolling
};
