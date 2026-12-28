import { channelId } from '../lib/links.js';
import { describe, savePost } from '../lib/posts.js';
import { loadSettings } from '../lib/settings.js';

export default async function (message) {
  await loadSettings();
  if (message.chat.id === channelId()) await savePost(message.message_id, await describe(message));
}
