// Storage for the shared lists. On Vercel this is an Upstash Redis database
// added from the Vercel Marketplace (Storage tab), which sets the env vars below.
import { Redis } from "@upstash/redis";

const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

const metaKey = (list) => `list:${list}:meta`;
const itemsKey = (list) => `list:${list}:items`;
const parse = (v) => (typeof v === "string" ? JSON.parse(v) : v);

function memoryStore() {
  // Local development only (MEMORY_STORE=1), never on Vercel.
  globalThis.__mem ??= new Map();
  const m = globalThis.__mem;
  const hash = (k) => { if (!m.has(k)) m.set(k, new Map()); return m.get(k); };
  return {
    async getMeta(list) { return m.get(metaKey(list)) ?? null; },
    async setMeta(list, meta) { m.set(metaKey(list), meta); },
    async items(list) { return [...hash(itemsKey(list)).values()]; },
    async countItems(list) { return hash(itemsKey(list)).size; },
    async putItems(list, items) { for (const i of items) hash(itemsKey(list)).set(i.id, i); },
    async removeItems(list, ids) { for (const id of ids) hash(itemsKey(list)).delete(id); },
  };
}

function redisStore() {
  const redis = new Redis({ url, token });
  return {
    async getMeta(list) { const v = await redis.get(metaKey(list)); return v ? parse(v) : null; },
    async setMeta(list, meta) { await redis.set(metaKey(list), JSON.stringify(meta)); },
    async items(list) {
      const h = await redis.hgetall(itemsKey(list));
      return h ? Object.values(h).map(parse) : [];
    },
    async countItems(list) { return redis.hlen(itemsKey(list)); },
    async putItems(list, items) {
      if (items.length) await redis.hset(itemsKey(list), Object.fromEntries(items.map((i) => [i.id, JSON.stringify(i)])));
    },
    async removeItems(list, ids) { if (ids.length) await redis.hdel(itemsKey(list), ...ids); },
  };
}

export const store = url && token ? redisStore() : process.env.MEMORY_STORE === "1" ? memoryStore() : null;

export const isListId = (id) => typeof id === "string" && /^[A-Za-z0-9_-]{12,40}$/.test(id);
export const isItemId = (id) => typeof id === "string" && /^[A-Za-z0-9]{4,40}$/.test(id);
export const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
