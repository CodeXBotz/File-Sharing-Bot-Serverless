// Stand-in for the platform's `sdk`: records Bot API calls, keeps kv and the database in memory.
import { DatabaseSync } from 'node:sqlite';

export const calls = [];
export const queue = [];
export const store = new Map();
export const respond = {}; // method → (params) => result, may throw

let nextId = 1000;
export const api = new Proxy({}, {
  get: (_, method) => async (params) => {
    calls.push({ method, ...params });
    if (respond[method]) return respond[method](params);
    if (method === 'getMe') return { username: 'TestBot' };
    if (method === 'copyMessages') return params.message_ids.map(() => ({ message_id: nextId++ }));
    if (method === 'createChatInviteLink') return { invite_link: `https://t.me/+${nextId++}` };
    return { message_id: nextId++ };
  },
});

export const kv = {
  get: async (k) => structuredClone(store.get(k) ?? null),
  set: async (k, v) => Boolean(store.set(k, structuredClone(v))),
  add: async (k, v) => !store.has(k) && Boolean(store.set(k, structuredClone(v))),
  delete: async (k) => store.delete(k),
};
export const cache = kv;
export class EndpointError extends Error {}

export const tasks = {
  enqueue: async (name, input, options) => void queue.push({ name, input: JSON.parse(JSON.stringify(input)), options }),
};

const sqlite = new DatabaseSync(':memory:');
export const db = {
  run: async (sql, params) => sqlite.prepare(sql).run(params),
  get: async (sql, params) => sqlite.prepare(sql).get(params) ?? null,
  all: async (sql, params) => sqlite.prepare(sql).all(params),
};

// sdk/db: loading schema.js creates its tables.
const column = (type) => (name) => {
  let ddl = `${name} ${type}`;
  const add = (part) => ((ddl += part), builder);
  const builder = { primaryKey: () => add(' PRIMARY KEY'), notNull: () => add(' NOT NULL'), default: (v) => add(` DEFAULT ${v}`), toString: () => ddl };
  return builder;
};
export const integer = column('INTEGER');
export const text = column('TEXT');
export const table = (name, columns) => sqlite.exec(`CREATE TABLE ${name} (${Object.values(columns).join(', ')})`);
