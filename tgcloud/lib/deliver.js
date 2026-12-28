// Sends a link's posts. A long batch continues in the "deliver" task, because one run can't send it all.
import { api, tasks } from 'sdk';
import { config } from './settings.js';
import { fill, escapeHtml } from './html.js';
import { channelId, linkTo } from './links.js';
import { loadPosts } from './posts.js';

const IDS_PER_RUN = 100; // also the most that copyMessages takes
const CALLS_PER_RUN = 20;

export async function deliver(input) {
  const { chatId, code, last } = input;
  let { cursor, sent = 0 } = input;
  const end = Math.min(last, cursor + IDS_PER_RUN - 1);
  const posts = await loadPosts(cursor, end);

  const copied = [];
  let delay;
  let blocked = false;
  for (const group of groupIds(cursor, end, posts).slice(0, CALLS_PER_RUN)) {
    try {
      copied.push(...(await copy(chatId, group, posts.get(group[0]))));
    } catch (e) {
      delay = e.parameters?.retry_after;
      blocked = e.code === 403;
      if (delay || blocked) break; // after a delay it resumes with this same group
      console.error(e); // e.g. the post was deleted from the channel
    }
    cursor = group.at(-1) + 1;
  }
  sent += copied.length;

  const done = blocked || cursor > last;
  if (!done) await tasks.enqueue('deliver', { chatId, code, last, cursor, sent }, delay ? { delay } : undefined);

  const seconds = Math.min(config.AUTO_DELETE_TIME, 86400);
  if (seconds > 0 && sent) {
    const noticeId = done && !blocked ? await sendNotice(chatId, seconds) : undefined;
    if (copied.length || noticeId) await tasks.enqueue('autoDelete', { chatId, ids: copied, noticeId, code }, { delay: seconds });
  }
  if (done && !blocked && !sent) {
    await api.sendMessage({ chat_id: chatId, text: '😕 These files are no longer available.' });
  }
}

const needsOwnCall = (post) => post && (post.buttons.length > 0 || (config.CUSTOM_CAPTION && post.fileName !== null));

// Runs of plain posts go out in one call, which also keeps albums together.
function groupIds(first, last, posts) {
  const groups = [];
  let plain = null;
  for (let id = first; id <= last; id++) {
    if (needsOwnCall(posts.get(id))) {
      groups.push([id]);
      plain = null;
    } else if (plain) plain.push(id);
    else groups.push((plain = [id]));
  }
  return groups;
}

// Returns the ids of the new messages.
async function copy(chatId, ids, post) {
  const base = { chat_id: chatId, from_chat_id: channelId(), protect_content: config.PROTECT_CONTENT };
  if (!needsOwnCall(post)) return (await api.copyMessages({ ...base, message_ids: ids })).map((m) => m.message_id);

  const single = {
    ...base,
    message_id: ids[0],
    ...(post.buttons.length && { reply_markup: { inline_keyboard: post.buttons } }),
  };
  if (!config.CUSTOM_CAPTION || post.fileName === null) return [(await api.copyMessage(single)).message_id];
  const caption = fill(config.CUSTOM_CAPTION, { filename: escapeHtml(post.fileName), previouscaption: post.caption });
  try {
    return [(await api.copyMessage({ ...single, caption, parse_mode: 'HTML' })).message_id];
  } catch (e) {
    if (!/caption|parse entities/i.test(e.description ?? '')) throw e;
    console.error(e); // too long or broken HTML: the file matters more than its caption
    return [(await api.copyMessage(single)).message_id];
  }
}

async function sendNotice(chatId, seconds) {
  const unix = Math.floor(Date.now() / 1000) + seconds;
  const time = `<tg-time unix="${unix}" format="r">in ${seconds} seconds</tg-time>`;
  try {
    return (await api.sendMessage({ chat_id: chatId, text: fill(config.AUTO_DELETE_MSG, { time }), parse_mode: 'HTML' })).message_id;
  } catch (e) {
    console.error(e); // the files must still be deleted
  }
}

export async function autoDelete(input) {
  const { chatId, ids, noticeId, code } = input;
  try {
    if (ids.length) await api.deleteMessages({ chat_id: chatId, message_ids: ids });
  } catch (e) {
    const delay = e.parameters?.retry_after;
    if (delay) return tasks.enqueue('autoDelete', input, { delay });
    throw e; // never say the files are gone when they aren't
  }
  if (!noticeId) return;
  await api.editMessageText({
    chat_id: chatId,
    message_id: noticeId,
    text: config.AUTO_DEL_SUCCESS_MSG,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [[{ text: '♻️ Get files again', style: 'success', url: await linkTo(code) }]] },
  });
}
