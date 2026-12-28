import { api, cache, db } from 'sdk';
import { config } from './settings.js';

// Accepts the channel id with or without its -100 prefix.
export function toChannelId(id) {
  const digits = String(id).replace(/^-/, '');
  return Number(/^100\d{10,}$/.test(digits) ? `-${digits}` : `-100${digits}`);
}
export const channelId = () => toChannelId(config.CHANNEL_ID);

export async function botUsername() {
  const known = await cache.get('username');
  if (known) return known;
  const { username } = await api.getMe();
  await cache.set('username', username, { ttl: 3600 });
  return username;
}

export const linkTo = async (code) => `https://t.me/${await botUsername()}?start=${code}`;

// The platform documents no crypto module, so SQLite supplies the randomness.
export const newCode = async () => (await db.get('SELECT hex(randomblob(12)) AS code', {})).code;

export const saveLink = (code, first, last = first) =>
  db.run('INSERT OR IGNORE INTO links (code, first_id, last_id) VALUES (:code, :first, :last)', {
    ':code': code,
    ':first': Math.min(first, last),
    ':last': Math.max(first, last),
  });

// { first, last } or null.
export async function openLink(code) {
  const row = await db.get('SELECT first_id AS first, last_id AS last FROM links WHERE code = :code', { ':code': code });
  if (row) await db.run('UPDATE links SET opens = opens + 1 WHERE code = :code', { ':code': code });
  return row ?? (config.OLD_LINKS ? oldLink(code) : null);
}

export const linkStats = () => db.get('SELECT count(*) AS links, coalesce(sum(opens), 0) AS opens FROM links', {});

export const shareRow = (link) => [
  { text: '🔁 Share URL', style: 'primary', url: `https://t.me/share/url?url=${encodeURIComponent(link)}` },
  { text: '📋 Copy link', copy_text: { text: link } },
];

export const linkMessage = (link) => ({
  text: `<b>Here is your link</b>\n\n${link}`,
  parse_mode: 'HTML',
  link_preview_options: { is_disabled: true },
  reply_markup: { inline_keyboard: [shareRow(link)] },
});

// The Python bot's links: base64url of "get-<id * channel>" or "get-<first * channel>-<last * channel>".
const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
function oldLink(code) {
  if (!/^[\w-]+=*$/.test(code)) return null;
  const bits = [...code.replace(/=+$/, '')].map((c) => BASE64.indexOf(c).toString(2).padStart(6, '0')).join('');
  const text = (bits.match(/.{8}/g) ?? []).map((byte) => String.fromCharCode(parseInt(byte, 2))).join('');
  const numbers = text.match(/^get-(\d+)(?:-(\d+))?$/)?.slice(1).filter(Boolean).map(BigInt);
  const channel = BigInt(-channelId());
  if (!numbers || numbers.some((n) => n === 0n || n % channel)) return null;
  const ids = numbers.map((n) => Number(n / channel)).sort((a, b) => a - b); // BigInt: the products pass 2^53
  return { first: ids[0], last: ids.at(-1) };
}
