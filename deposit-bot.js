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

function escHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function nowMskStr() {
  const d = new Date(Date.now() + 3 * 3600 * 1000);
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${String(d.getUTCFullYear()).slice(-2)} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} МСК`;
}

function buildSupportWebUrl(userId) {
  return `${SITE_BASE_URL}/support-chat?token=${encodeURIComponent(ADMIN_SECRET)}&userId=${Number(userId || 0)}`;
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
        { text: '💬 Поддержка' }
      ]
    ],
    resize_keyboard: true,
    persistent: true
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
      `<b>Пополнение подтверждено</b>\n` +
      `Игрок: <b>${escHtml(tx.username)}</b> (<code>${tx.user_id}</code>)\n` +
      `Метод: ${escHtml(tx.method || 'ONEX')}\n` +
      `Сумма: <code>${Number(tx.amount || 0).toFixed(2)} ${unit}</code>\n` +
      `Заказ: <code>${escHtml(orderId)}</code>\n` +
      `Время: ${escHtml(tx.created_at || nowMskStr())}`;
    return sendAdminHtmlAlert(html);
  }

  if (tx.type === 'withdraw') {
    const html =
      `<b>Заявка на вывод #${tx.id}</b>\n` +
      `Игрок: <b>${escHtml(tx.username)}</b> (<code>${tx.user_id}</code>)\n` +
      `Метод: ${escHtml(tx.method || 'ONEX')}\n` +
      `К выплате: <code>${Number(tx.amount || 0).toFixed(2)} ₽</code>\n` +
      `Реквизиты: <code>${escHtml(tx.details || '')}</code>\n` +
      `Время: ${escHtml(tx.created_at || nowMskStr())}`;
    const kb = {
      inline_keyboard: [[
        { text: 'Выплачено', callback_data: `wd_ok:${tx.id}` },
        { text: 'Отклонить', callback_data: `wd_no:${tx.id}` }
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
  const chatUrl = buildSupportWebUrl(uid);
  const html =
    `<b>Обращение в поддержку</b>\n` +
    `Игрок: <b>${escHtml(entry.username)}</b> (<code>${uid}</code>)\n` +
    `Тема: ${escHtml(entry.topic || 'support')}\n` +
    `Время: ${escHtml(entry.created_at || nowMskStr())}\n\n` +
    `${escHtml(entry.message)}`;
  const kb = {
    inline_keyboard: [
      [
        { text: 'Открыть веб-чат', url: chatUrl }
      ]
    ]
  };
  return sendAdminHtmlAlert(html, kb);
}

async function sendAllPlayersWebChatMenu(sql, chatId) {
  if (!sql) {
    await sendAdminHtmlAlert('База данных не подключена.', mainMenuKeyboard(), chatId);
    return;
  }

  const users = await sql`
    SELECT
      u.id,
      u.username,
      u.real_balance,
      (
        SELECT s.message
        FROM support_messages s
        WHERE s.user_id = u.id
        ORDER BY s.id DESC
        LIMIT 1
      ) AS last_msg,
      (
        SELECT MAX(s.id)
        FROM support_messages s
        WHERE s.user_id = u.id AND s.sender = 'user'
      ) AS last_user_msg_id
    FROM users u
    ORDER BY COALESCE((
      SELECT MAX(s.id)
      FROM support_messages s
      WHERE s.user_id = u.id
    ), 0) DESC, u.id DESC
    LIMIT 30
  `;

  if (!users.length) {
    await sendAdminHtmlAlert('Зарегистрированных игроков пока нет.', mainMenuKeyboard(), chatId);
    return;
  }

  const lines = users.map(u => {
    const preview = u.last_msg ? ` · ${escHtml(String(u.last_msg).slice(0, 38))}` : '';
    return `<code>${u.id}</code> · <b>${escHtml(u.username)}</b> (${Number(u.real_balance || 0).toFixed(2)} ₽)${preview}`;
  });

  const rows = [];
  for (let i = 0; i < users.length; i += 2) {
    const row = [];
    const u1 = users[i];
    row.push({
      text: `${u1.username} (ID ${u1.id})`,
      url: buildSupportWebUrl(u1.id)
    });
    if (users[i + 1]) {
      const u2 = users[i + 1];
      row.push({
        text: `${u2.username} (ID ${u2.id})`,
        url: buildSupportWebUrl(u2.id)
      });
    }
    rows.push(row);
  }

  const html =
    `<b>Поддержка · Веб-чаты с игроками</b>\n` +
    `Выберите игрока ниже — откроется веб-чат на сайте.\n\n` +
    lines.join('\n');

  await sendAdminHtmlAlert(html, { inline_keyboard: rows }, chatId);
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
                await tgApi('answerCallbackQuery', { callback_query_id: cq.id, text: 'Выплачено' });
                await tgApi('editMessageReplyMarkup', { chat_id: fromChatId, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [] } });
                await sendAdminHtmlAlert(`Вывод #${valId} (${Number(tx.amount).toFixed(2)} ₽) отмечен как выплаченный.`, null, fromChatId);
              } else {
                await sql`UPDATE transactions_log SET status = 'rejected' WHERE id = ${valId}`;
                await sql`UPDATE users SET real_balance = real_balance + ${Number(tx.amount)} WHERE id = ${Number(tx.user_id)}`;
                await sql`
                  INSERT INTO user_notifications (user_id, title, text, is_read, created_at)
                  VALUES (${Number(tx.user_id)}, 'Вывод отклонён', ${`${Number(tx.amount).toFixed(2)} ₽ возвращены на основной баланс.`}, 0, ${nowMskStr()})
                `.catch(() => {});
                await tgApi('answerCallbackQuery', { callback_query_id: cq.id, text: 'Отклонено' });
                await tgApi('editMessageReplyMarkup', { chat_id: fromChatId, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [] } });
                await sendAdminHtmlAlert(`Вывод #${valId} отклонён, средства возвращены игроку.`, null, fromChatId);
              }
            }
            continue;
          }

          if (upd.message && isAllowedAdminChat(upd.message.chat && upd.message.chat.id) && typeof upd.message.text === 'string') {
            const chatId = String(upd.message.chat.id);
            const text = upd.message.text.trim();
            if (!text) continue;

            if (text === '/start' || text === '/menu') {
              await sendAdminHtmlAlert(
                `<b>Панель ONEX</b>\nВыберите раздел в меню.`,
                mainMenuKeyboard(),
                chatId
              );
              continue;
            }

            if (text === '💳 Пополнения') {
              const rows = sql
                ? await sql`SELECT id, user_id, username, method, amount, created_at FROM transactions_log WHERE type = 'deposit' AND status = 'approved' ORDER BY id DESC LIMIT 10`
                : [];
              const msg = rows.length
                ? `<b>Последние пополнения</b>\n\n` + rows.map(r => `#${r.id} · <b>${escHtml(r.username)}</b> (<code>${r.user_id}</code>) · <code>${Number(r.amount).toFixed(2)} ₽</code> · ${escHtml(r.method)} · ${escHtml(r.created_at)}`).join('\n')
                : 'Подтверждённых пополнений пока нет.';
              await sendAdminHtmlAlert(msg, mainMenuKeyboard(), chatId);
              continue;
            }

            if (text === '💸 Выводы') {
              const rows = sql
                ? await sql`SELECT id, user_id, username, method, amount, details, created_at FROM transactions_log WHERE type = 'withdraw' AND status = 'pending' ORDER BY id DESC LIMIT 10`
                : [];
              if (!rows.length) {
                await sendAdminHtmlAlert('Ожидающих заявок на вывод нет.', mainMenuKeyboard(), chatId);
              } else {
                for (const r of rows) {
                  await sendTxAlertToBot(sql, r);
                }
              }
              continue;
            }

            if (text === '💬 Поддержка') {
              await sendAllPlayersWebChatMenu(sql, chatId);
              continue;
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
