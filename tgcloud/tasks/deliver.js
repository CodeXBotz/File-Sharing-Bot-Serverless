import { deliver } from '../lib/deliver.js';
import { loadSettings } from '../lib/settings.js';

export default async function (input) {
  await loadSettings();
  return deliver(input);
}
