import { config } from './settings.js';
import { fill, personValues } from './html.js';
import { linkTo } from './links.js';
import { listChannels } from './channels.js';

const close = { text: '🔒 Close', style: 'danger', callback_data: 'close' };

const page = (text, inline_keyboard) => ({
  text,
  parse_mode: 'HTML',
  link_preview_options: { is_disabled: true },
  reply_markup: { inline_keyboard },
});

export const startPage = (user) =>
  page(fill(config.START_MESSAGE, personValues(user)), [[{ text: '😊 About Me', style: 'primary', callback_data: 'about' }, close]]);

export const aboutPage = () =>
  page(
    '<b>' +
      (config.ADMINS.length ? `○ Owner : <a href="tg://user?id=${config.ADMINS[0]}">This Person</a>\n` : '') +
      '○ Language : JavaScript\n' +
      '○ Hosting : <a href="https://core.telegram.org/bots/serverless">Telegram Serverless</a>\n' +
      '○ Based on : <a href="https://github.com/CodeXBotz/File-Sharing-Bot">File-Sharing-Bot</a> by @CodeXBotz</b>',
    [[close]],
  );

export async function joinPage(user, channels, code) {
  const rows = channels.map((c) => [
    { text: `${c.join_request ? '📨 Ask to join' : '📢 Join'} ${c.title}`, style: 'primary', url: c.invite_link },
  ]);
  if (code) rows.push([{ text: '🔄 Try Again', style: 'success', url: await linkTo(code) }]);
  return page(fill(config.FORCE_SUB_MESSAGE, personValues(user)), rows);
}

export const settingsPage = () =>
  config.APP_URL
    ? { text: '⚙️ Change how the bot works.', reply_markup: { inline_keyboard: [[{ text: 'Open settings', style: 'primary', web_app: { url: config.APP_URL } }]] } }
    : { text: 'Set APP_URL in tgcloud/lib/config.js to the address that "npx tgcloud push" prints, then push again.' };

export async function fsubPage() {
  const channels = await listChannels();
  return page(
    channels.length
      ? '<b>People must join these chats to get files.</b>\n\nWith join requests on, people are let in as soon as they ask to join.'
      : '<b>People can get files without joining any chat.</b>',
    [
      ...channels.flatMap((c) => [
        [{ text: c.title, url: c.invite_link }],
        [
          { text: `Join requests: ${c.join_request ? 'on' : 'off'}`, callback_data: `fsub|request|${c.id}` },
          { text: '🗑 Remove', style: 'danger', callback_data: `fsub|remove|${c.id}` },
        ],
      ]),
      [{ text: '➕ Add a channel or group', style: 'success', callback_data: 'fsub|add' }],
    ],
  );
}

// Telegram offers only chats the admin manages, and makes the bot an admin in the chosen one.
const rights = {
  is_anonymous: false, can_manage_chat: true, can_delete_messages: false, can_manage_video_chats: false,
  can_restrict_members: false, can_promote_members: false, can_change_info: false, can_invite_users: true,
  can_post_stories: false, can_edit_stories: false, can_delete_stories: false,
};
const pick = (request_id, text, chat_is_channel) => ({
  text,
  request_chat: { request_id, chat_is_channel, request_title: true, user_administrator_rights: rights, bot_administrator_rights: rights },
});
export const pickChatPage = {
  text: 'Choose the chat that people must join.',
  reply_markup: {
    keyboard: [[pick(1, '📢 Channel', true), pick(2, '👥 Group', false)]],
    resize_keyboard: true,
    one_time_keyboard: true,
  },
};
