// The settings in use: config.js, overridden by what an owner saved in the Mini App.
import { kv } from 'sdk';
import { config as fromFile } from './config.js';

const KEY = 'settings';

export const config = { ...fromFile };

// Every handler and task calls this first.
export async function loadSettings(options) {
  const saved = (await kv.get(KEY, options)) ?? {};
  Object.assign(config, fromFile, saved, { ADMINS: [...new Set([...fromFile.ADMINS, ...(saved.ADMINS ?? [])])] });
  return saved;
}

export const saveSettings = async (changes) => kv.set(KEY, { ...(await loadSettings({ consistent: true })), ...changes });

// Only config.js makes owners, so an admin added in the Mini App can't take the bot over.
export const isOwner = (id) => fromFile.ADMINS.includes(id);
