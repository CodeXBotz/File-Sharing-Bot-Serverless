# File Sharing Bot, serverless

A Telegram bot that keeps posts and files in a private channel and hands them out through special links. It runs on [Telegram Serverless](https://core.telegram.org/bots/serverless), so there is no server, no MongoDB and no API ID or hash to set up.

This is a JavaScript rewrite of [CodeXBotz/File-Sharing-Bot](https://github.com/CodeXBotz/File-Sharing-Bot) (Python, Pyrogram).

## What it does

- Turns any message an admin sends into a link, with Share and Copy buttons.
- Puts many posts behind one link with `/batch`, and keeps albums together.
- Asks people to join any number of channels or groups first. You manage them inside the bot with `/fsub`.
- Supports join requests: people get their files as soon as they ask to join.
- Deletes delivered files after a time you choose, then offers a button to get them again.
- Can block forwarding and saving, and can add your own caption to documents, videos, audio and GIFs.
- Has a settings page inside Telegram, so you can change how it works without deploying again.
- Broadcasts a message to everyone who has used the bot.

## Set up

You need [Node.js](https://nodejs.org) and a bot from [@BotFather](https://t.me/BotFather).

1. Create a private channel for the files and make your bot an admin there, with the rights to post and edit messages.
2. Open `tgcloud/lib/config.js` and put your Telegram user id in `ADMINS`. The people listed there are the bot's owners.
3. Install the tools, link the bot, deploy the code and create the tables:

   ```
   npm install
   npx tgcloud login
   npx tgcloud push
   npx tgcloud migrate
   ```

If the same bot is still running somewhere else, stop that program first, or both will answer.

4. `push` prints the address of the settings page, `https://app<id>.tgcloud.ai/`. Put it in `APP_URL` in `tgcloud/lib/config.js` and run `npx tgcloud push` again.
5. Send `/settings` to the bot and enter the storage channel's id.

## Settings

Send `/settings` to open the settings page. Only owners can use it. Admins you add on the page can store files, manage `/fsub` and broadcast, but can't change the settings.

The bot checks a change before it saves it: it makes sure it can post in the storage channel, and tries each new message by sending it to you and deleting it again.

`tgcloud/lib/config.js` holds the starting values. Once you save a setting on the page, the saved value wins over the file.

## Commands

| Command | Who | What it does |
|---|---|---|
| `/start` | everyone | Start the bot, or open a link |
| `/settings` | owners | Open the settings page |
| `/genlink` | admins | Link to one post that is already in the channel |
| `/batch` | admins | One link for up to 1000 posts in a row |
| `/fsub` | admins | Add or remove the chats people must join, and switch join requests on or off |
| `/users` | admins | Number of users |
| `/stats` | admins | Users, links and link opens |
| `/broadcast` | admins | Reply to a message with it to send that message to every user |
| `/cancel` | admins | Stop `/genlink` or `/batch` |

## Moving from the Python bot

- Set `OLD_LINKS` to `true` to keep your old links working. It needs the same bot and the same channel. Old links are guessable: anyone who has one can work out the links to your other files. New links use random codes.
- The other environment variables are now on the settings page.
- `FORCE_SUB_CHANNEL` and `JOIN_REQUEST_ENABLED` are gone. Use `/fsub`.
- The user list starts empty. People are added again when they next press Start.
- Custom captions, and buttons that posts had of their own, apply only to posts added after this bot took over the channel. The Bot API can't read older posts.

## Limits

- Files can be deleted at most 24 hours after delivery, because that is the longest a serverless task can wait.
- With a custom caption, albums arrive as separate messages.
- An album posted directly in the channel gets no buttons. Use `/batch` to link to it.

## Tests

`npm test` runs the bot against a stand-in for Telegram. It needs Node.js 23.5 or newer.

## Licence

GPL-3.0-or-later, like the original. See [LICENSE](LICENSE).

Original work © CodeXBotz and its contributors. Rewritten in JavaScript, with changed behaviour, in December 2026.
