import { table, integer, text } from 'sdk/db';

// Everyone who pressed /start; /broadcast goes to them.
export const users = table('users', {
  id: integer('id').primaryKey(), // Telegram user id
  joinDate: text('join_date').notNull(), // YYYY-MM-DD
});

// Each link opens the storage channel's posts from first_id to last_id.
export const links = table('links', {
  code: text('code').primaryKey(),
  firstId: integer('first_id').notNull(),
  lastId: integer('last_id').notNull(),
  opens: integer('opens').notNull().default(0),
});

// What the Bot API can't read back from the storage channel later.
export const posts = table('posts', {
  id: integer('id').primaryKey(), // message id in the storage channel
  fileName: text('file_name'), // null when the post has no file
  caption: text('caption').notNull(), // HTML
  buttons: text('buttons').notNull(), // JSON rows of the post's own buttons
});

// Channels and groups people must join, managed with /fsub.
export const channels = table('channels', {
  id: integer('id').primaryKey(), // chat id
  title: text('title').notNull(),
  inviteLink: text('invite_link').notNull(),
  joinRequest: integer('join_request').notNull().default(0),
});
