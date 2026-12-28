import { autoDelete } from '../lib/deliver.js';
import { loadSettings } from '../lib/settings.js';

export default async function (input) {
  await loadSettings();
  return autoDelete(input);
}
