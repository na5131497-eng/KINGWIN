const TG_BOT_TOKEN = String(
  process.env.TELEGRAM_BOT_TOKEN ||
  process.env.TG_BOT_TOKEN ||
  process.env.BOT_TOKEN ||
  ''
).trim();

const TG_CHAT_ID = String(
  process.env.TELEGRAM_CHAT_ID ||
  process.env.TG_CHAT_ID ||
  process.env.ADMIN_CHAT_ID ||
  ''
).trim();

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

async function sendAdminHtmlAlert(htmlText, replyMarkup) {
  if (!TG_BOT_TOKEN || !TG_CHAT_ID) return false;
  const body = {
    chat_id: TG_CHAT_ID,
    text: htmlText,
    parse_mode: 'HTML',
    disable_web_page_preview: true
  };
  if (replyMarkup) body.reply_markup = replyMarkup;
  const res = await tgApi('sendMessage', body);
  return Boolean(res && res.ok);
}

// Отправляет чек в ТГ-бот ТОЛЬКО по подтверждённым (оплаченным) депозитам или заявкам на вывод
async function sendTxAlertToBot(sql, tx) {
  if (!tx || !TG_BOT_TOKEN || !TG_CHAT_ID) return false;

  if (tx.type === 'deposit') {
    // Защита от спама: неоплаченные pending-заявки в бот не отправляем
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
    `💬 <b>ОБРАЩЕНИЕ В ПОДДЕРЖКУ</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `👤 <b>Игрок:</b> ${escHtml(entry.username)} (ID: <code>${uid}</code>)\n` +
    `🏷 <b>Тема:</b> ${escHtml(entry.topic || 'support')}\n` +
    `✉️ <b>Сообщение:</b>\n${escHtml(entry.message)}\n` +
    `🕒 <b>Время (МСК):</b> ${escHtml(entry.created_at || nowMskStr())}\n\n` +
    `<i>Ответьте реплаем на это сообщение (ID:${uid}) или откройте живой чат:</i>`;
  const kb = {
    inline_keyboard: [[
      { text: '💬 Открыть чат с игроком', url: chatUrl }
    ]]
  };
  return sendAdminHtmlAlert(html, kb);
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

  // Отключаем старый webhook, если был, чтобы getUpdates работал стабильно
  tgApi('deleteWebhook', { drop_pending_updates: false }).catch(() => {});

  async function pollLoop() {
    try {
      const res = await fetch(`https://api.telegram.org/bot${TG_BOT_TOKEN}/getUpdates?timeout=25&offset=${offset}`);
      const data = await res.json().catch(() => null);
      if (data && data.ok && Array.isArray(data.result)) {
        for (const upd of data.result) {
          offset = Math.max(offset, Number(upd.update_id || 0) + 1);

          // 1) Inline кнопки по заявкам на вывод (строго из TG_CHAT_ID)
          if (upd.callback_query) {
            const cq = upd.callback_query;
            const fromChatId = String((cq.message && cq.message.chat && cq.message.chat.id) || '');
            if (fromChatId !== TG_CHAT_ID) {
              await tgApi('answerCallbackQuery', { callback_query_id: cq.id, text: 'Нет доступа', show_alert: true });
              continue;
            }
            const parts = String(cq.data || '').split(':');
            const act = parts[0];
            const txId = parseInt(parts[1] || '0', 10);
            if ((act === 'wd_ok' || act === 'wd_no') && txId > 0 && sql) {
              const rows = await sql`SELECT * FROM transactions_log WHERE id = ${txId} AND type = 'withdraw' LIMIT 1`;
              const tx = rows[0];
              if (!tx || tx.status !== 'pending') {
                await tgApi('answerCallbackQuery', { callback_query_id: cq.id, text: 'Заявка уже обработана' });
                continue;
              }
              if (act === 'wd_ok') {
                await sql`UPDATE transactions_log SET status = 'approved' WHERE id = ${txId}`;
                await sql`
                  INSERT INTO user_notifications (user_id, title, text, is_read, created_at)
                  VALUES (${Number(tx.user_id)}, 'Вывод выполнен', ${`Выплата ${Number(tx.amount).toFixed(2)} ₽ (${tx.method}) отправлена.`}, 0, ${nowMskStr()})
                `.catch(() => {});
                await tgApi('answerCallbackQuery', { callback_query_id: cq.id, text: 'Отмечено как выплачено ✅' });
                await tgApi('editMessageReplyMarkup', { chat_id: TG_CHAT_ID, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [] } });
                await sendAdminHtmlAlert(`✅ Вывод <b>#${txId}</b> (${Number(tx.amount).toFixed(2)} ₽) подтверждён.`);
              } else {
                await sql`UPDATE transactions_log SET status = 'rejected' WHERE id = ${txId}`;
                await sql`UPDATE users SET real_balance = real_balance + ${Number(tx.amount)} WHERE id = ${Number(tx.user_id)}`;
                await sql`
                  INSERT INTO user_notifications (user_id, title, text, is_read, created_at)
                  VALUES (${Number(tx.user_id)}, 'Вывод отклонён', ${`${Number(tx.amount).toFixed(2)} ₽ возвращены на основной баланс.`}, 0, ${nowMskStr()})
                `.catch(() => {});
                await tgApi('answerCallbackQuery', { callback_query_id: cq.id, text: 'Отклонено, средства возвращены ❌' });
                await tgApi('editMessageReplyMarkup', { chat_id: TG_CHAT_ID, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [] } });
                await sendAdminHtmlAlert(`❌ Вывод <b>#${txId}</b> отклонён, средства возвращены игроку.`);
              }
            }
          }

          // 2) Ответ администратора в поддержку через Reply на сообщение бота
          if (upd.message && String(upd.message.chat && upd.message.chat.id) === TG_CHAT_ID && upd.message.reply_to_message && upd.message.text) {
            const origText = String(upd.message.reply_to_message.text || '');
            const m = origText.match(/ID:(\d+)/);
            const targetUid = m ? parseInt(m[1], 10) : 0;
            const replyText = String(upd.message.text || '').trim();
            if (targetUid > 0 && replyText && sql) {
              const uRows = await sql`SELECT username FROM users WHERE id = ${targetUid} LIMIT 1`;
              const uname = (uRows[0] && uRows[0].username) || 'Игрок';
              const lastSys = await sql`SELECT sender, message FROM support_messages WHERE user_id = ${targetUid} ORDER BY id DESC LIMIT 1`;
              if (!(lastSys[0] && lastSys[0].sender === 'system' && String(lastSys[0].message).includes('подключилась'))) {
                await sql`
                  INSERT INTO support_messages (user_id, username, sender, topic, message, created_at)
                  VALUES (${targetUid}, ${uname}, 'system', 'support', 'Поддержка подключилась к чату', ${nowMskStr()})
                `;
              }
              await sql`
                INSERT INTO support_messages (user_id, username, sender, topic, message, created_at)
                VALUES (${targetUid}, ${uname}, 'admin', 'support', ${replyText}, ${nowMskStr()})
              `;
              await sendAdminHtmlAlert(`✉️ Ответ отправлен игроку <b>${escHtml(uname)}</b> (ID: <code>${targetUid}</code>).`);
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
  console.log('[TG Bot] Polling started for chat:', TG_CHAT_ID);
}

module.exports = {
  sendDepositAlertToBot,
  sendTxAlertToBot,
  sendSupportAlertToBot,
  sendAdminHtmlAlert,
  startDepositBotPolling
};
