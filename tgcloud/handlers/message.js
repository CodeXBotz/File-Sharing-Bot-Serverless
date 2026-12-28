import { api, kv } from 'sdk';
import { missingChannels, saveChannel } from '../lib/channels.js';
import { config, isOwner, loadSettings } from '../lib/settings.js';
import { deliver } from '../lib/deliver.js';
import { botUsername, channelId, linkMessage, linkStats, linkTo, newCode, openLink, saveLink } from '../lib/links.js';
import { fsubPage, joinPage, settingsPage, startPage } from '../lib/pages.js';
import { describe, storePost } from '../lib/posts.js';
import { addUser, countUsers, isAdmin } from '../lib/users.js';

const MAX_BATCH = 1000;
const questionKey = (chatId) => `question:${chatId}`;

const say = (message, content) =>
  api.sendMessage({
    chat_id: message.chat.id,
    reply_parameters: { message_id: message.message_id, allow_sending_without_reply: true },
    ...(typeof content === 'string' ? { text: content } : content),
  });

export default async function (message) {
  if (message.chat.type !== 'private') return;
  await loadSettings();
  const [, command, argument] = message.text?.match(/^\/(\w+)(?:@\w+)?(?:\s+(\S+))?/) ?? [];
  if (command === 'start') return start(message, argument);

  if (command === 'settings' && isOwner(message.from.id)) return say(message, settingsPage());
  if (isAdmin(message.from.id)) {
    if (message.chat_shared) return addForceSub(message);
    const key = questionKey(message.chat.id);
    if (command) await kv.delete(key); // a command cancels the open question
    if (Object.hasOwn(adminCommands, command ?? '')) return adminCommands[command](message);
    const question = !command && (message.text || message.forward_origin) && (await kv.get(key));
    if (question) return answer(message, question);
  }
  if (!command && (isAdmin(message.from.id) || config.PUBLIC_SHARING)) {
    if (!isAdmin(message.from.id)) {
      const missing = await missingChannels(message.from.id);
      if (missing.length) return say(message, await joinPage(message.from, missing));
    }
    return storePost({ chatId: message.chat.id, messageId: message.message_id, info: await describe(message) });
  }
  if (config.USER_REPLY_TEXT) return say(message, { text: config.USER_REPLY_TEXT, parse_mode: 'HTML' });
}

async function start(message, code) {
  await addUser(message.from.id);
  const missing = await missingChannels(message.from.id);
  if (missing.length) return say(message, await joinPage(message.from, missing, code));
  if (code) {
    const link = await openLink(code);
    // Only a hand-made old link can be longer than MAX_BATCH.
    if (!link || link.last - link.first >= MAX_BATCH) return say(message, '😕 This link is not valid.');
    return deliver({ chatId: message.chat.id, code, cursor: link.first, last: link.last });
  }
  const { text, link_preview_options, ...page } = startPage(message.from);
  if (!config.START_PIC) return say(message, { ...page, text, link_preview_options });
  return api.sendPhoto({ chat_id: message.chat.id, photo: config.START_PIC, caption: text, ...page });
}

const HOW = 'Forward it from the storage channel, or send its post link.';
const QUESTIONS = {
  genlink: `Which post do you want a link for?\n\n${HOW}`,
  first: `Which is the first post of the batch?\n\n${HOW}`,
  last: `Which is the last post of the batch?\n\n${HOW}`,
};
async function ask(message, state) {
  await kv.set(questionKey(message.chat.id), state, { ttl: 300 });
  return say(message, `${QUESTIONS[state.step]}\n\n/cancel to stop.`);
}

const adminCommands = {
  genlink: (message) => ask(message, { step: 'genlink' }),
  batch: (message) => ask(message, { step: 'first' }),
  cancel: (message) => say(message, 'Cancelled.'),
  fsub: async (message) => say(message, await fsubPage()),
  users: async (message) => say(message, `${await countUsers()} users are using this bot`),
  async stats(message) {
    const { links, opens } = await linkStats();
    return say(message, `👥 Users: ${await countUsers()}\n🔗 Links: ${links}\n📂 Link opens: ${opens}`);
  },
  async broadcast(message) {
    const post = message.reply_to_message;
    if (!post) return say(message, 'Reply to the message you want to broadcast with /broadcast.');
    return api.sendMessage({
      chat_id: message.chat.id,
      text: `Send this message to ${await countUsers()} users?`,
      reply_parameters: { message_id: post.message_id },
      reply_markup: {
        inline_keyboard: [
          [
            { text: '📢 Broadcast', style: 'success', callback_data: `broadcast|${post.message_id}` },
            { text: 'Cancel', style: 'danger', callback_data: 'cancel_broadcast' },
          ],
        ],
      },
    });
  },
};

async function answer(message, state) {
  const id = await postId(message);
  if (!id) return say(message, `❌ That is not a post from the storage channel.\n\n${HOW}\n\n/cancel to stop.`);
  if (state.step === 'first') return ask(message, { step: 'last', first: id });
  const first = state.first ?? id;
  if (Math.abs(id - first) >= MAX_BATCH) return say(message, `❌ A batch can cover at most ${MAX_BATCH} posts. Send a closer last post.`);
  await kv.delete(questionKey(message.chat.id));
  const code = await newCode();
  await saveLink(code, first, id);
  return say(message, linkMessage(await linkTo(code)));
}

// The storage channel post that a forward or a t.me link points to, or null.
async function postId({ text, forward_origin: origin }) {
  if (origin) return origin.type === 'channel' && origin.chat.id === channelId() ? origin.message_id : null;
  const [, privateId, username, id] = text.trim().match(/^(?:https?:\/\/)?(?:t|telegram)\.me\/(?:c\/(\d+)|(\w+))\/(\d+)(?:\?\S*)?$/) ?? [];
  if (!id) return null;
  if (privateId) return Number(`-100${privateId}`) === channelId() ? Number(id) : null;
  const channel = await api.getChat({ chat_id: channelId() });
  return channel.username?.toLowerCase() === username.toLowerCase() ? Number(id) : null;
}

async function addForceSub(message) {
  const { chat_id: id, title } = message.chat_shared;
  try {
    await saveChannel(id, title ?? (await api.getChat({ chat_id: id })).title, false);
  } catch (e) {
    return say(message, {
      text: `❌ I could not add this chat: ${e.description ?? e}\n\nMake @${await botUsername()} an admin there with the right to invite people, then try again.`,
      reply_markup: { remove_keyboard: true },
    });
  }
  await say(message, { text: '✅ Added.', reply_markup: { remove_keyboard: true } });
  return api.sendMessage({ chat_id: message.chat.id, ...(await fsubPage()) });
}
