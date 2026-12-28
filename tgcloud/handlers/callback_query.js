import { api, tasks } from 'sdk';
import { removeChannel, toggleJoinRequest } from '../lib/channels.js';
import { aboutPage, fsubPage, pickChatPage } from '../lib/pages.js';
import { loadSettings } from '../lib/settings.js';
import { isAdmin } from '../lib/users.js';

export default async function (query) {
  const { data, message } = query;
  if (!data || message?.chat.type !== 'private') return;
  await loadSettings();
  let alert;
  try {
    await handle(query, data, message);
  } catch (e) {
    console.error(e);
    alert = `Something went wrong: ${e.description ?? e}`.slice(0, 200);
  }
  // Fails only when the press is too old to answer, and then nobody is waiting for it.
  await api.answerCallbackQuery({ callback_query_id: query.id, ...(alert && { text: alert, show_alert: true }) }).catch(() => {});
}

async function handle(query, data, message) {
  const target = { chat_id: message.chat.id, message_id: message.message_id };

  if (data === 'about') {
    const { text, link_preview_options, ...page } = aboutPage();
    // With START_PIC the start message is a photo, which has a caption instead of text.
    return message.photo
      ? api.editMessageCaption({ ...target, caption: text, ...page })
      : api.editMessageText({ ...target, text, link_preview_options, ...page });
  }
  if (data === 'close') {
    for (const m of [message.reply_to_message, message]) {
      if (m) await api.deleteMessage({ chat_id: target.chat_id, message_id: m.message_id }).catch(() => {});
    }
    return;
  }

  if (!isAdmin(query.from.id)) return;
  if (data === 'cancel_broadcast') return api.editMessageText({ ...target, text: 'Broadcast cancelled' });
  const broadcast = data.match(/^broadcast\|(\d+)$/);
  if (broadcast) {
    // A second press throws here ("message is not modified"), so it can't start a second broadcast.
    await api.editMessageText({ ...target, text: 'Broadcasting... I will tell you when it is done.' });
    return tasks.enqueue('broadcast', { adminId: target.chat_id, messageId: Number(broadcast[1]) });
  }

  if (data === 'fsub|add') return api.sendMessage({ chat_id: target.chat_id, ...pickChatPage });
  const fsub = data.match(/^fsub\|(request|remove)\|(-\d+)$/);
  if (fsub) {
    await (fsub[1] === 'remove' ? removeChannel : toggleJoinRequest)(Number(fsub[2]));
    return api.editMessageText({ ...target, ...(await fsubPage()) });
  }
}
