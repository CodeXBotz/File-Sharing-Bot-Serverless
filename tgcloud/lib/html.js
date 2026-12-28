export const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Puts values (already HTML) into a template. Unknown {names} stay as typed.
export const fill = (template, values) => template.replace(/\{(\w+)\}/g, (all, name) => values[name] ?? all);

export const personValues = (user) => ({
  first: escapeHtml(user.first_name),
  last: escapeHtml(user.last_name ?? ''),
  username: user.username ? `@${user.username}` : '',
  mention: `<a href="tg://user?id=${user.id}">${escapeHtml(user.first_name)}</a>`,
  id: user.id,
});

const TAGS = {
  bold: () => ['b'],
  italic: () => ['i'],
  underline: () => ['u'],
  strikethrough: () => ['s'],
  spoiler: () => ['tg-spoiler'],
  code: () => ['code'],
  pre: () => ['pre'],
  blockquote: () => ['blockquote'],
  expandable_blockquote: () => ['blockquote', ' expandable'],
  text_link: (e) => ['a', ` href="${escapeHtml(e.url)}"`],
  text_mention: (e) => ['a', ` href="tg://user?id=${e.user.id}"`],
  custom_emoji: (e) => ['tg-emoji', ` emoji-id="${e.custom_emoji_id}"`],
};

// Telegram sends formatting as entities, which are always properly nested.
export function toHtml(text = '', entities = []) {
  const waiting = entities.filter((e) => TAGS[e.type]).sort((a, b) => a.offset - b.offset || b.length - a.length);
  const open = [];
  let html = '';
  for (let i = 0; i <= text.length; i++) {
    while (open.at(-1)?.end === i) html += `</${open.pop().tag}>`;
    while (waiting[0]?.offset === i) {
      const entity = waiting.shift();
      const [tag, attributes = ''] = TAGS[entity.type](entity);
      html += `<${tag}${attributes}>`;
      open.push({ tag, end: i + entity.length });
    }
    if (i < text.length) html += escapeHtml(text[i]);
  }
  return html;
}
