import { addShareButtons } from '../lib/posts.js';
import { loadSettings } from '../lib/settings.js';

export default async function (input) {
  await loadSettings();
  return addShareButtons(input);
}
