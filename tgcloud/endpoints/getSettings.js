import { EndpointError } from 'sdk';
import { config, isOwner, loadSettings } from '../lib/settings.js';

export default async function (input, ctx) {
  if (!isOwner(ctx.initData.user.id)) throw new EndpointError("Only the bot's owners can change its settings.");
  await loadSettings({ consistent: true });
  const { APP_URL, ...shown } = config;
  return { ...shown, ADMINS: config.ADMINS.filter((id) => !isOwner(id)) };
}
