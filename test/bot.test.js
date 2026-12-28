import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { beforeEach, test } from 'node:test';

const fake = new URL('./sdk-fake.js', import.meta.url).href;
registerHooks({ resolve: (name, ctx, next) => (/^sdk(\/db)?$/.test(name) ? { url: fake, shortCircuit: true } : next(name, ctx)) });

const { calls, queue, store, respond, db } = await import(fake);
const tables = Object.keys(await import('../tgcloud/schema.js'));
const { config } = await import('../tgcloud/lib/config.js');
const { toHtml } = await import('../tgcloud/lib/html.js');
const handler = async (name) => (await import(`../tgcloud/handlers/${name}.js`)).default;
const onMessage = await handler('message');
const onCallback = await handler('callback_query');
const onChannelPost = await handler('channel_post');
const onEditedPost = await handler('edited_channel_post');
const onJoinRequest = await handler('chat_join_request');

const endpoint = async (name, input, from) =>
  (await import(`../tgcloud/endpoints/${name}.js`)).default(input, { initData: { user: { id: from } } });

const ME = 42;
const ADMIN = 7;
const CHANNEL = -1001234567890;
const FSUB = -1009999999999;
const defaults = { ...config, ADMINS: [ADMIN], CHANNEL_ID: CHANNEL };

let messageId = 1;
const msg = (extra, from = ME) => ({
  message_id: messageId++, date: 1, chat: { id: from, type: 'private' }, from: { id: from, first_name: 'A<b>' }, ...extra,
});
const post = (id, extra) => ({ message_id: id, chat: { id: CHANNEL, type: 'channel' }, ...extra });
const press = (data, message, from = ADMIN) => onCallback({ id: 'cb', from: { id: from }, data, message });
const sent = (method) => calls.filter((c) => c.method === method);
const last = (method) => sent(method).at(-1);
const fail = (description, extra) => () => { throw Object.assign(new Error(description), { description, ...extra }); };
const runTask = async () => {
  const { name, input } = queue.shift();
  await (await import(`../tgcloud/tasks/${name}.js`)).default(input);
};
const codeIn = (text) => text.match(/\?start=([\w-]+)/)[1];
const open = (code, from = ME) => onMessage(msg({ text: `/start ${code}` }, from));
const batch = async (first, end) => {
  await onMessage(msg({ text: '/batch' }, ADMIN));
  await onMessage(msg({ text: `https://t.me/c/1234567890/${first}` }, ADMIN));
  await onMessage(msg({ text: `https://t.me/c/1234567890/${end}` }, ADMIN));
  return codeIn(last('sendMessage').text);
};
const addFsub = () => onMessage(msg({ chat_shared: { request_id: 1, chat_id: FSUB, title: 'News' } }, ADMIN));

beforeEach(async () => {
  Object.assign(config, defaults);
  calls.length = queue.length = 0;
  store.clear();
  for (const k of Object.keys(respond)) delete respond[k];
  for (const t of tables) await db.run(`DELETE FROM ${t}`, {});
});

test('an admin stores a file and anyone opens its link', async () => {
  respond.copyMessage = () => ({ message_id: 500 });
  await onMessage(msg({ document: { file_name: 'a.pdf' } }, ADMIN));
  assert.equal(last('copyMessage').chat_id, CHANNEL);
  const [share, copy] = last('sendMessage').reply_markup.inline_keyboard[0];
  assert.equal(share.style, 'primary');
  const code = codeIn(last('sendMessage').text);
  assert.ok(copy.copy_text.text.endsWith(code));
  await open(code);
  assert.deepEqual(last('copyMessages').message_ids, [500]);
  assert.equal(last('copyMessages').chat_id, ME);
  await onMessage(msg({ text: '/stats' }, ADMIN));
  assert.match(last('sendMessage').text, /Users: 1\n.*Links: 1\n.*opens: 1/);
});

test('others can store files only with PUBLIC_SHARING', async () => {
  await onMessage(msg({ text: 'hi' }));
  assert.equal(sent('copyMessage').length, 0);
  assert.match(last('sendMessage').text, /only a File Share bot/);
  await onMessage(msg({ text: '/batch' }));
  assert.equal(store.has(`question:${ME}`), false);
  config.PUBLIC_SHARING = true;
  await onMessage(msg({ text: 'hi' }));
  assert.equal(sent('copyMessage').length, 1);
});

test('storing waits out a rate limit, and reports other failures', async () => {
  respond.copyMessage = fail('Too Many Requests', { parameters: { retry_after: 9 } });
  await onMessage(msg({ text: 'hi' }, ADMIN));
  assert.deepEqual(queue[0].options, { delay: 9 });
  delete respond.copyMessage;
  await runTask();
  assert.match(last('sendMessage').text, /Here is your link/);
  respond.copyMessage = fail('chat not found');
  await onMessage(msg({ text: 'hi' }, ADMIN));
  assert.match(last('sendMessage').text, /could not store.*chat not found/);
});

test('/batch takes links or forwards in either order, and rejects other posts', async () => {
  await onMessage(msg({ text: '/batch' }, ADMIN));
  await onMessage(msg({ text: 'https://t.me/c/999/5' }, ADMIN));
  assert.match(last('sendMessage').text, /not a post from the storage channel/);
  await onMessage(msg({ text: 'x', forward_origin: { type: 'channel', chat: { id: CHANNEL }, message_id: 12 } }, ADMIN));
  await onMessage(msg({ text: 'https://t.me/c/1234567890/9000' }, ADMIN));
  assert.match(last('sendMessage').text, /at most 1000/);
  await onMessage(msg({ text: 't.me/c/1234567890/10?single' }, ADMIN));
  await open(codeIn(last('sendMessage').text));
  assert.deepEqual(last('copyMessages').message_ids, [10, 11, 12]);
});

test('/genlink accepts a public channel link; a command cancels the question', async () => {
  respond.getChat = () => ({ username: 'Store' });
  await onMessage(msg({ text: '/genlink' }, ADMIN));
  await onMessage(msg({ text: 'https://t.me/store/77' }, ADMIN));
  await open(codeIn(last('sendMessage').text));
  assert.deepEqual(last('copyMessages').message_ids, [77]);
  await onMessage(msg({ text: '/genlink' }, ADMIN));
  await onMessage(msg({ text: '/cancel' }, ADMIN));
  assert.equal(store.has(`question:${ADMIN}`), false);
});

test('a long batch continues in tasks and resumes after a rate limit', async () => {
  const code = await batch(1, 250);
  await open(code);
  respond.copyMessages = fail('Too Many Requests', { parameters: { retry_after: 3 } });
  await runTask();
  assert.equal(queue[0].options.delay, 3);
  delete respond.copyMessages;
  while (queue.length) await runTask();
  const ids = sent('copyMessages').flatMap((c) => c.message_ids);
  assert.deepEqual([...new Set(ids)], Array.from({ length: 250 }, (_, i) => i + 1));
  assert.equal(ids.length, 350); // only the refused hundred was tried twice
});

test('files are deleted later, with a button to get them again', async () => {
  config.AUTO_DELETE_TIME = 600;
  const code = await batch(1, 2);
  respond.copyMessages = () => [{ message_id: 71 }, { message_id: 72 }];
  await open(code);
  assert.match(last('sendMessage').text, /<tg-time unix="\d+" format="r">/);
  assert.equal(queue[0].options.delay, 600);
  respond.deleteMessages = fail('nope');
  const task = queue[0];
  await assert.rejects(runTask());
  assert.equal(sent('editMessageText').length, 0);
  delete respond.deleteMessages;
  queue.push(task);
  await runTask();
  assert.deepEqual(last('deleteMessages').message_ids, [71, 72]);
  assert.ok(last('editMessageText').reply_markup.inline_keyboard[0][0].url.endsWith(code));
});

test('missing files and bad links get an answer', async () => {
  const code = await batch(1, 2);
  respond.copyMessages = () => [];
  await open(code);
  assert.match(last('sendMessage').text, /no longer available/);
  await open('nonsense');
  assert.match(last('sendMessage').text, /not valid/);
});

test("captions apply to every kind of file, and a post's own buttons are kept", async () => {
  config.CUSTOM_CAPTION = '{filename} {previouscaption} {other}';
  const button = { text: 'Site', url: 'https://a.b' };
  await onChannelPost(post(1, {
    video: { file_name: '<v>.mp4' }, caption: 'hi you', caption_entities: [{ type: 'bold', offset: 3, length: 3 }],
    reply_markup: { inline_keyboard: [[button, { text: 'x', callback_data: 'x' }]] },
  }));
  const shown = last('editMessageReplyMarkup').reply_markup;
  assert.deepEqual(shown.inline_keyboard[0], [button]);
  // An edit shows our share buttons, which must not become the post's own.
  await onEditedPost(post(1, { video: { file_name: '<v>.mp4' }, caption: 'new', reply_markup: shown }));
  await onChannelPost(post(2, { photo: [{}], caption: 'pic' }));
  await open(await batch(1, 2));
  assert.equal(last('copyMessage').caption, '&lt;v&gt;.mp4 new {other}');
  assert.deepEqual(last('copyMessage').reply_markup.inline_keyboard, [[button]]);
  assert.deepEqual(last('copyMessages').message_ids, [2]);
  respond.copyMessage = (p) => (p.caption ? fail('message caption is too long')() : { message_id: 1 });
  await open(await batch(1, 1));
  assert.equal(last('copyMessage').caption, undefined);
});

test('entities become nested HTML', () => {
  assert.equal(
    toHtml('a<b c', [{ type: 'bold', offset: 0, length: 5 }, { type: 'text_link', offset: 4, length: 1, url: 'https://x/?a="' }]),
    '<b>a&lt;b <a href="https://x/?a=&quot;">c</a></b>',
  );
});

test('a channel post that cannot have buttons leaves no link behind', async () => {
  respond.editMessageReplyMarkup = fail("message can't be edited");
  await onChannelPost(post(5, { new_chat_title: 'x' }));
  assert.equal((await db.get('SELECT count(*) AS n FROM links', {})).n, 0);
  await onChannelPost({ ...post(6), chat: { id: -1001 } });
  assert.equal((await db.get('SELECT count(*) AS n FROM posts', {})).n, 1);
});

test('force-sub: join, then try again; a join request is enough; banned people stay out', async () => {
  const code = await batch(1, 1);
  await addFsub();
  respond.getChatMember = () => ({ status: 'left' });
  await open(code);
  const rows = last('sendMessage').reply_markup.inline_keyboard;
  assert.match(rows[0][0].text, /News/);
  assert.ok(rows[1][0].url.endsWith(code));
  assert.equal(sent('copyMessages').length, 0);

  const request = { chat: { id: FSUB }, from: { id: ME } };
  await onJoinRequest(request); // requests are off: ignored
  await open(code);
  assert.equal(sent('copyMessages').length, 0);
  await press(`fsub|request|${FSUB}`, msg({}, ADMIN));
  assert.equal(last('createChatInviteLink').creates_join_request, true);
  assert.equal(sent('revokeChatInviteLink').length, 1);
  await onJoinRequest(request);
  await open(code);
  assert.equal(sent('copyMessages').length, 1);
  respond.getChatMember = () => ({ status: 'kicked' });
  await open(code);
  respond.getChatMember = fail('Bad Request: user not found');
  store.delete(`join:${FSUB}:${ME}`);
  await open(code);
  assert.equal(sent('copyMessages').length, 1);
});

test('a broken force-sub channel lets people through and warns admins once', async () => {
  const code = await batch(1, 1);
  await addFsub();
  respond.getChatMember = fail('Forbidden: bot was kicked');
  await open(code);
  await open(code);
  assert.equal(sent('copyMessages').length, 2);
  assert.equal(calls.filter((c) => /can't check who joined/.test(c.text)).length, 1);
});

test('/fsub is for admins, and removes channels', async () => {
  await addFsub();
  await press(`fsub|remove|${FSUB}`, msg({}, ME), ME);
  await onMessage(msg({ chat_shared: { chat_id: -1005, title: 'Evil' } }));
  assert.equal((await db.all('SELECT id FROM channels', {})).length, 1);
  await press(`fsub|remove|${FSUB}`, msg({}, ADMIN));
  assert.equal((await db.all('SELECT id FROM channels', {})).length, 0);
  respond.createChatInviteLink = fail('not enough rights');
  await addFsub();
  assert.match(last('sendMessage').text, /could not add.*not enough rights/);
});

test('links of the Python bot work only when switched on', async () => {
  const old = (...ids) => Buffer.from(['get', ...ids.map((id) => BigInt(id) * 1234567890n + BigInt(id) * 1000000000000n)].join('-')).toString('base64url');
  await open(old(123456));
  assert.match(last('sendMessage').text, /not valid/);
  config.OLD_LINKS = true;
  await open(old(123456));
  assert.deepEqual(last('copyMessages').message_ids, [123456]);
  await open(old(12, 10));
  assert.deepEqual(last('copyMessages').message_ids, [10, 11, 12]);
  const before = sent('copyMessages').length;
  await open(old(1, 999999));
  await open('Z2V0LTU');
  assert.equal(sent('copyMessages').length, before);
});

test('CHANNEL_ID works in every form people type it', async () => {
  for (const id of [1234567890, 1001234567890, -1001234567890]) {
    config.CHANNEL_ID = id;
    await onMessage(msg({ text: 'hi' }, ADMIN));
    assert.equal(last('copyMessage').chat_id, CHANNEL);
  }
});

test('start message escapes names, and About works on a photo', async () => {
  await onMessage(msg({ text: '/start' }));
  assert.match(last('sendMessage').text, /^Hello A&lt;b&gt;/);
  config.START_PIC = 'https://a.b/c.jpg';
  await onMessage(msg({ text: '/start' }));
  assert.match(last('sendPhoto').caption, /^Hello/);
  await press('about', msg({ photo: [{}] }), ME);
  assert.match(last('editMessageCaption').caption, /CodeXBotz/);
});

test('broadcast asks first, resumes after a rate limit and forgets people who left', async () => {
  for (let id = 1; id <= 30; id++) await onMessage(msg({ text: '/start' }, id + 100));
  await onMessage(msg({ text: '/broadcast', reply_to_message: { message_id: 9 } }, ADMIN));
  assert.match(last('sendMessage').text, /to 30 users/);
  await press('broadcast|9', msg({}), ME);
  assert.equal(queue.length, 0);
  await press('broadcast|9', msg({}, ADMIN));
  let limited = false;
  respond.copyMessage = ({ chat_id }) => {
    if (chat_id === 105 && !limited) { limited = true; fail('Too Many Requests', { parameters: { retry_after: 5 } })(); }
    if (chat_id === 110) fail('Forbidden: bot was blocked by the user')();
    if (chat_id === 111) fail('Forbidden: user is deactivated')();
  };
  while (queue.length) await runTask();
  assert.match(last('sendMessage').text, /Total Users: <code>30.*\nSuccessful: <code>28.*\nBlocked Users: <code>1.*\nDeleted Accounts: <code>1/);
  await onMessage(msg({ text: '/users' }, ADMIN));
  assert.match(last('sendMessage').text, /^28 users/);
});

test('only owners open and change the settings', async () => {
  config.APP_URL = 'https://app1.tgcloud.ai/';
  await onMessage(msg({ text: '/settings' }, ADMIN));
  assert.equal(last('sendMessage').reply_markup.inline_keyboard[0][0].web_app.url, config.APP_URL);
  await endpoint('saveSettings', { ADMINS: [ME] }, ADMIN);
  await onMessage(msg({ text: '/stats' }));
  assert.match(last('sendMessage').text, /Users:/); // now an admin...
  await onMessage(msg({ text: '/settings' }));
  assert.match(last('sendMessage').text, /only a File Share bot/); // ...but not an owner
  for (const name of ['getSettings', 'saveSettings']) await assert.rejects(endpoint(name, {}, ME), /Only the bot's owners/);
  await onMessage(msg({ text: '/stats' }, ADMIN));
  assert.match(last('sendMessage').text, /Users:/); // owners stay admins
});

test('saved settings are used, and unsaved ones keep following config.js', async () => {
  await endpoint('saveSettings', { START_MESSAGE: 'Hi {first}', PROTECT_CONTENT: true }, ADMIN);
  await endpoint('saveSettings', { AUTO_DELETE_TIME: 60 }, ADMIN);
  config.USER_REPLY_TEXT = 'from file';
  await onMessage(msg({ text: '/start' }));
  assert.equal(last('sendMessage').text, 'Hi A&lt;b&gt;');
  await onMessage(msg({ text: 'x' }));
  assert.equal(last('sendMessage').text, 'from file');
  await open(await batch(1, 1));
  assert.equal(last('copyMessages').protect_content, true);
  assert.equal(queue[0].options.delay, 60);
  const shown = await endpoint('getSettings', {}, ADMIN);
  assert.equal(shown.AUTO_DELETE_TIME, 60);
  assert.deepEqual(shown.ADMINS, []);
  assert.equal('APP_URL' in shown, false);
});

test('settings that would break the bot are refused', async () => {
  const refuses = (input, reason) => assert.rejects(endpoint('saveSettings', input, ADMIN), reason);
  await refuses({ APP_URL: 'https://evil.example' }, /Unknown setting/);
  await refuses({ PROTECT_CONTENT: 'yes' }, /could not be read/);
  await refuses({ AUTO_DELETE_TIME: 90000 }, /86400/);
  await refuses({ ADMINS: ['1'] }, /user ids/);
  await refuses({ START_MESSAGE: ' ' }, /can't be empty/);
  respond.sendMessage = fail("Bad Request: can't parse entities: Unclosed tag");
  await refuses({ START_MESSAGE: '<b>x' }, /Start message.*Unclosed tag/);
  respond.getChat = fail('Bad Request: chat not found');
  await refuses({ CHANNEL_ID: 555 }, /channel.*chat not found/i);
  respond.getChat = () => ({ type: 'channel' });
  respond.getChatMember = () => ({ status: 'administrator', can_post_messages: true });
  await refuses({ CHANNEL_ID: 555 }, /edit messages/);
  assert.equal(store.has('settings'), false);
  respond.getChatMember = () => ({ status: 'administrator', can_post_messages: true, can_edit_messages: true });
  await endpoint('saveSettings', { CHANNEL_ID: 555 }, ADMIN);
  assert.equal(last('getChat').chat_id, -100555);
  assert.equal(store.get('settings').CHANNEL_ID, -100555);
});
