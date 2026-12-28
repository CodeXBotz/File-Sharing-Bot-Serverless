// Sends one batch, then enqueues itself for the next: a single run can't reach everyone.
import { api, tasks } from 'sdk';
import { deleteUser, nextUsers } from '../lib/users.js';

const BATCH = 25;

export default async function (input) {
  const { adminId, messageId } = input;
  let { cursor = 0, success = 0, blocked = 0, deleted = 0, failed = 0 } = input;
  const next = (options) => tasks.enqueue('broadcast', { adminId, messageId, cursor, success, blocked, deleted, failed }, options);

  const users = await nextUsers(cursor, BATCH);
  for (const id of users) {
    try {
      await api.copyMessage({ chat_id: id, from_chat_id: adminId, message_id: messageId });
      success++;
    } catch (e) {
      const delay = e.parameters?.retry_after;
      if (delay) return next({ delay }); // resumes with this same user
      if (/bot was blocked/i.test(e.description)) {
        blocked++;
        await deleteUser(id);
      } else if (/deactivated/i.test(e.description)) {
        deleted++;
        await deleteUser(id);
      } else {
        failed++;
        console.error(e);
      }
    }
    cursor = id;
  }
  if (users.length === BATCH) return next();

  await api.sendMessage({
    chat_id: adminId,
    parse_mode: 'HTML',
    text:
      `<b><u>Broadcast Completed</u>\n\nTotal Users: <code>${success + blocked + deleted + failed}</code>\n` +
      `Successful: <code>${success}</code>\nBlocked Users: <code>${blocked}</code>\n` +
      `Deleted Accounts: <code>${deleted}</code>\nUnsuccessful: <code>${failed}</code></b>`,
  });
}
