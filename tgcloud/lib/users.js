import { db } from 'sdk';
import { config } from './settings.js';

export const isAdmin = (id) => config.ADMINS.includes(id);

export const addUser = (id) =>
  db.run('INSERT OR IGNORE INTO users (id, join_date) VALUES (:id, :date)', {
    ':id': id,
    ':date': new Date().toISOString().slice(0, 10),
  });

export const deleteUser = (id) => db.run('DELETE FROM users WHERE id = :id', { ':id': id });

export const countUsers = async () => (await db.get('SELECT count(*) AS n FROM users', {})).n;

export const nextUsers = async (after, limit) =>
  (await db.all('SELECT id FROM users WHERE id > :after ORDER BY id LIMIT :limit', { ':after': after, ':limit': limit })).map(
    (row) => row.id,
  );
