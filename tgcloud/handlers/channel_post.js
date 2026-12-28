import { config, loadSettings } from '../lib/settings.js';
import { channelId } from '../lib/links.js';
import { addShareButtons, describe, savePost } from '../lib/posts.js';

export default async function (message) {
  await loadSettings();
  if (message.chat.id !== channelId()) return;
  const info = await describe(message);
  await savePost(message.message_id, info);
  if (!config.DISABLE_CHANNEL_BUTTON) await addShareButtons({ messageId: message.message_id, buttons: info.buttons });
}
