// Posts in the storage channel.
import { api, db, tasks } from 'sdk';
import { config } from './settings.js';
import { toHtml } from './html.js';
import { botUsername, channelId, linkMessage, linkTo, newCode, saveLink, shareRow } from './links.js';

// The parts of a message that its copy can't give back later.
export async function describe(message) {
  const file = message.document ?? message.video ?? message.audio ?? message.animation;
  const username = await botUsername();
  const isOurs = (b) => [`/${username}?start=`, `/${encodeURIComponent(`${username}?start=`)}`, encodeURIComponent(`/${username}?start=`)]
    .some((part) => (b.url ?? b.copy_text?.text ?? '').includes(part));
  return {
    fileName: file ? (file.file_name ?? '') : null,
    caption: toHtml(message.caption, message.caption_entities),
    // Other kinds of buttons only work for the bot that sent them.
    buttons: (message.reply_markup?.inline_keyboard ?? [])
      .map((row) => row.filter((b) => (b.url || b.copy_text) && !isOurs(b)))
      .filter((row) => row.length),
  };
}

export const savePost = (id, { fileName, caption, buttons }) =>
  db.run('INSERT OR REPLACE INTO posts (id, file_name, caption, buttons) VALUES (:id, :fileName, :caption, :buttons)', {
    ':id': id,
    ':fileName': fileName,
    ':caption': caption,
    ':buttons': JSON.stringify(buttons),
  });

export async function loadPosts(first, last) {
  const rows = await db.all('SELECT * FROM posts WHERE id BETWEEN :first AND :last', { ':first': first, ':last': last });
  return new Map(rows.map((r) => [r.id, { fileName: r.file_name, caption: r.caption, buttons: JSON.parse(r.buttons) }]));
}

// Copies a message from a private chat to the channel and replies with its link.
export async function storePost(input) {
  const { chatId, messageId, info } = input;
  const say = (content) => api.sendMessage({ chat_id: chatId, reply_parameters: { message_id: messageId, allow_sending_without_reply: true }, ...content });
  const code = await newCode();
  const link = await linkTo(code);
  const rows = [...info.buttons, ...(config.DISABLE_CHANNEL_BUTTON ? [] : [shareRow(link)])];
  let copy;
  try {
    copy = await api.copyMessage({
      chat_id: channelId(),
      from_chat_id: chatId,
      message_id: messageId,
      disable_notification: true,
      ...(rows.length && { reply_markup: { inline_keyboard: rows } }),
    });
  } catch (e) {
    const delay = e.parameters?.retry_after;
    if (delay) return tasks.enqueue('store', input, { delay });
    console.error(e);
    return say({ text: `I could not store this post: ${e.description ?? e}\n\nCheck CHANNEL_ID, and that I am an admin in that channel.` });
  }
  await savePost(copy.message_id, info);
  await saveLink(code, copy.message_id);
  return say(linkMessage(link));
}

// Gives a post made in the channel its share buttons.
export async function addShareButtons(input) {
  const { messageId, buttons } = input;
  const code = input.code ?? (await newCode());
  await saveLink(code, messageId);
  try {
    await api.editMessageReplyMarkup({
      chat_id: channelId(),
      message_id: messageId,
      reply_markup: { inline_keyboard: [...buttons, shareRow(await linkTo(code))] },
    });
  } catch (e) {
    const delay = e.parameters?.retry_after;
    if (delay) return tasks.enqueue('shareButtons', { ...input, code }, { delay });
    // Albums, service messages and other bots' posts can't have our buttons.
    await db.run('DELETE FROM links WHERE code = :code', { ':code': code });
  }
}
