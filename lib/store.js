// Storage for the shared list. On Vercel this is an Upstash Redis database
// added from the Vercel Marketplace (Storage tab), which sets the env vars below.
import { Redis } from "@upstash/redis";

const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

const LIST_KEY = `list:${process.env.LIST_ID || "christmas"}:items`;

function memoryStore() {
  // Used only for local development (MEMORY_STORE=1), never on Vercel.
  const g = globalThis;
  g.__mem ??= { hash: new Map(), counters: new Map() };
  const m = g.__mem;
  return {
    async all() { return [...m.hash.values()]; },
    async put(id, item) { m.hash.set(id, item); },
    async remove(id) { m.hash.delete(id); },
    async incr(key) { const n = (m.counters.get(key) || 0) + 1; m.counters.set(key, n); return n; },
  };
}

function redisStore() {
  const redis = new Redis({ url, token });
  return {
    async all() {
      const h = await redis.hgetall(LIST_KEY);
      return h ? Object.values(h).map((v) => (typeof v === "string" ? JSON.parse(v) : v)) : [];
    },
    async put(id, item) { await redis.hset(LIST_KEY, { [id]: JSON.stringify(item) }); },
    async remove(id) { await redis.hdel(LIST_KEY, id); },
    async incr(key, ttlSeconds) {
      const n = await redis.incr(key);
      if (n === 1 && ttlSeconds) await redis.expire(key, ttlSeconds);
      return n;
    },
  };
}

export const store = url && token ? redisStore() : process.env.MEMORY_STORE === "1" ? memoryStore() : null;
