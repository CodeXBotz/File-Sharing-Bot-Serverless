// The channels and groups people must join (force-sub).
import { api, db, kv } from 'sdk';
import { config } from './settings.js';
import { isAdmin } from './users.js';

const REQUEST_TTL = 7 * 24 * 3600;
const requestKey = (chatId, userId) => `join:${chatId}:${userId}`;

export const listChannels = () => db.all('SELECT id, title, invite_link, join_request FROM channels ORDER BY title', {});
const findChannel = (id) => db.get('SELECT id, title, invite_link, join_request FROM channels WHERE id = :id', { ':id': id });

// Throws BotApiError when the bot may not invite people there.
export async function saveChannel(id, title, joinRequest) {
  const old = await findChannel(id);
  const { invite_link } = await api.createChatInviteLink({ chat_id: id, creates_join_request: joinRequest });
  await db.run('INSERT OR REPLACE INTO channels (id, title, invite_link, join_request) VALUES (:id, :title, :link, :join)', {
    ':id': id,
    ':title': title,
    ':link': invite_link,
    ':join': Number(joinRequest),
  });
  if (old) await revoke(old);
}

export async function toggleJoinRequest(id) {
  const channel = await findChannel(id);
  if (channel) await saveChannel(id, channel.title, !channel.join_request);
}

export async function removeChannel(id) {
  const channel = await findChannel(id);
  if (!channel) return;
  await db.run('DELETE FROM channels WHERE id = :id', { ':id': id });
  await revoke(channel);
}

// Fails when the bot is no longer an admin there, and then the link hardly matters.
const revoke = ({ id, invite_link }) => api.revokeChatInviteLink({ chat_id: id, invite_link }).catch((e) => console.error(e));

export async function noteJoinRequest(chatId, userId) {
  if ((await findChannel(chatId))?.join_request) await kv.set(requestKey(chatId, userId), 1, { ttl: REQUEST_TTL });
}

// The channels this person still has to join.
export async function missingChannels(userId) {
  if (isAdmin(userId)) return [];
  const channels = await listChannels();
  const joined = await Promise.all(channels.map((channel) => hasJoined(channel, userId)));
  return channels.filter((_, i) => !joined[i]);
}

async function hasJoined(channel, userId) {
  let member;
  try {
    member = await api.getChatMember({ chat_id: channel.id, user_id: userId });
  } catch (e) {
    if (!/user not found|participant/i.test(e.description ?? '')) {
      // Asking people to join would lock everyone out, since the bot can't see who did.
      await warnAdmins(channel, e);
      return true;
    }
    member = { status: 'left' };
  }
  if (member.status === 'kicked') return false;
  if (['creator', 'administrator', 'member'].includes(member.status) || member.is_member) return true;
  // shortcut: someone who leaves within a week of asking still passes, drop the key on chat_member updates if that matters.
  return Boolean(channel.join_request && (await kv.get(requestKey(channel.id, userId))));
}

async function warnAdmins(channel, e) {
  console.error(e);
  if (e.parameters?.retry_after || !(await kv.add(`warned:${channel.id}`, 1, { ttl: 24 * 3600 }))) return;
  const text = `⚠️ I can't check who joined "${channel.title}" (${e.description ?? e}), so I'm letting everyone through for it. Make me an admin there, or remove it with /fsub.`;
  await Promise.all(config.ADMINS.map((id) => api.sendMessage({ chat_id: id, text }).catch((error) => console.error(error))));
}
