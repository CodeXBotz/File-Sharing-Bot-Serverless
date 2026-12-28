// input holds only the changed settings.
import { api, EndpointError } from 'sdk';
import { fill, personValues } from '../lib/html.js';
import { toChannelId } from '../lib/links.js';
import { config, isOwner, loadSettings, saveSettings } from '../lib/settings.js';

const refuse = (reason) => {
  throw new EndpointError(reason);
};
const reasonOf = (e) => (e.description ?? String(e)).replace(/^Bad Request: /, '');

const flag = (value) => (typeof value === 'boolean' ? value : refuse('A switch could not be read.'));
const line = (value) => (typeof value === 'string' && value.length <= 4096 ? value.trim() : refuse('A text is too long.'));
const message = (label) => (value) => line(value) || refuse(`${label} can't be empty.`);

const CHECKS = {
  ADMINS: (value) =>
    Array.isArray(value) && value.length <= 100 && value.every((id) => Number.isSafeInteger(id) && id > 0)
      ? value
      : refuse('Admins must be numeric user ids.'),
  CHANNEL_ID: (value) => (Number.isSafeInteger(value) && value ? toChannelId(value) : refuse('The storage channel must be a numeric id.')),
  PUBLIC_SHARING: flag,
  OLD_LINKS: flag,
  PROTECT_CONTENT: flag,
  DISABLE_CHANNEL_BUTTON: flag,
  AUTO_DELETE_TIME: (value) =>
    Number.isInteger(value) && value >= 0 && value <= 86400 ? value : refuse('Auto-delete must be between 0 and 86400 seconds.'),
  CUSTOM_CAPTION: line,
  START_PIC: line,
  START_MESSAGE: message('Start message'),
  FORCE_SUB_MESSAGE: message('Join message'),
  AUTO_DELETE_MSG: message('Notice before deleting'),
  AUTO_DEL_SUCCESS_MSG: message('Notice after deleting'),
  USER_REPLY_TEXT: line,
};
const LABELS = {
  START_MESSAGE: 'Start message',
  FORCE_SUB_MESSAGE: 'Join message',
  AUTO_DELETE_MSG: 'Notice before deleting',
  AUTO_DEL_SUCCESS_MSG: 'Notice after deleting',
  USER_REPLY_TEXT: 'Reply to other messages',
  CUSTOM_CAPTION: 'File caption',
};

export default async function (input, ctx) {
  const { user } = ctx.initData;
  if (!isOwner(user.id)) refuse("Only the bot's owners can change its settings.");
  const changes = {};
  for (const [name, value] of Object.entries(input)) {
    if (!Object.hasOwn(CHECKS, name)) refuse(`Unknown setting: ${name}`);
    changes[name] = CHECKS[name](value);
  }

  await loadSettings({ consistent: true });
  if (changes.CHANNEL_ID) await checkChannel(changes.CHANNEL_ID);
  await checkTexts({ ...config, ...changes }, changes, user);
  await saveSettings(changes);
  return {};
}

async function checkChannel(chat_id) {
  let chat;
  let member;
  try {
    chat = await api.getChat({ chat_id });
    member = await api.getChatMember({ chat_id, user_id: (await api.getMe()).id });
  } catch (e) {
    refuse(`I can't open the storage channel (${reasonOf(e)}). Make me an admin there first.`);
  }
  if (chat.type !== 'channel') refuse('The storage channel must be a channel, not a group.');
  if (!member.can_post_messages || !member.can_edit_messages) refuse('Let me post and edit messages in the storage channel first.');
}

// Sends each changed text to the owner and removes it again: broken HTML would stop the bot from answering anyone.
async function checkTexts(next, changes, user) {
  const values = {
    ...personValues(user),
    time: '<tg-time unix="1700000000" format="r">soon</tg-time>',
    filename: 'file.pdf',
    previouscaption: 'caption',
  };
  const tryOut = async (label, method, content) => {
    let sent;
    try {
      sent = await api[method]({ chat_id: user.id, parse_mode: 'HTML', disable_notification: true, ...content });
    } catch (e) {
      refuse(`${label}: Telegram didn't accept it (${reasonOf(e)}).`);
    }
    await api.deleteMessage({ chat_id: user.id, message_id: sent.message_id }).catch((e) => console.error(e));
  };
  for (const [name, label] of Object.entries(LABELS)) {
    if (changes[name]) await tryOut(label, 'sendMessage', { text: fill(changes[name], values) });
  }
  // The start message is the photo's caption, which has a lower length limit.
  if (next.START_PIC && ('START_PIC' in changes || 'START_MESSAGE' in changes)) {
    await tryOut('Start photo', 'sendPhoto', { photo: next.START_PIC, caption: fill(next.START_MESSAGE, values) });
  }
}
