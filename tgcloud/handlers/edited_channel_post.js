import { channelId } from '../lib/links.js';
import { describe, savePost } from '../lib/posts.js';

export default async function (message) {
  if (message.chat.id === channelId()) await savePost(message.message_id, await describe(message));
}
