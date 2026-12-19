// Searches the Dunnes Stores websites with Claude (web search tool) and returns JSON.
// POST { q } -> { products: [{ name, price, url }] }
// POST { name, url } -> { price, url }   (price lookup for one item)
import Anthropic from "@anthropic-ai/sdk";
import { store } from "../lib/store.js";

const DUNNES = /^https:\/\/([a-z0-9-]+\.)*dunnesstores(grocery)?\.com\//i;
const dunnesUrl = (u) => (typeof u === "string" && DUNNES.test(u) ? u : "");
const PER_IP_PER_HOUR = Number(process.env.SEARCH_LIMIT_PER_HOUR || 30);
const PER_DAY = Number(process.env.SEARCH_LIMIT_PER_DAY || 300);

let client;

async function overLimit(req) {
  if (!store) return false; // no database: no shared counter, rely on Anthropic spend limits
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";
  const hour = Math.floor(Date.now() / 3.6e6), day = Math.floor(Date.now() / 8.64e7);
  const [a, b] = await Promise.all([
    store.incr(`rl:ip:${ip}:${hour}`, 3600),
    store.incr(`rl:day:${day}`, 86400),
  ]);
  return a > PER_IP_PER_HOUR || b > PER_DAY;
}

async function ask(prompt) {
  client ??= new Anthropic();
  const messages = [{ role: "user", content: prompt }];
  let response;
  // pause_turn: the server paused a long web-search turn; send it back to continue.
  for (let i = 0; i < 3; i++) {
    response = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      output_config: { effort: "low" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      tools: [{
        type: "web_search_20260318",
        name: "web_search",
        max_uses: 5,
        allowed_domains: ["dunnesstores.com", "dunnesstoresgrocery.com"],
        user_location: { type: "approximate", country: "IE", city: "Dublin" },
      }],
      messages,
    });
    if (response.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: response.content });
  }
  if (response.stop_reason === "refusal") return null;
  const text = response.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return parseJson(text);
}

function parseJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) return null;
  const open = body[start], close = open === "[" ? "]" : "}";
  const end = body.lastIndexOf(close);
  try { return JSON.parse(body.slice(start, end + 1)); } catch { return null; }
}

const priceOf = (p) => {
  const m = String(p ?? "").replace(",", ".").match(/\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
};

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  // GET tells the page whether Claude search is switched on (an API key is set).
  if (req.method === "GET") return res.status(200).json({ enabled: !!process.env.ANTHROPIC_API_KEY });
  if (req.method !== "POST") return res.status(405).json({ error: "method_not_allowed" });
  if (!process.env.ANTHROPIC_API_KEY) return res.status(503).json({ error: "search_not_configured" });

  const b = req.body || {};
  const q = typeof b.q === "string" ? b.q.trim().slice(0, 120) : "";
  const name = typeof b.name === "string" ? b.name.trim().slice(0, 200) : "";
  if (!q && !name) return res.status(400).json({ error: "missing_query" });

  try {
    if (await overLimit(req)) return res.status(429).json({ error: "rate_limited" });

    if (q) {
      const r = await ask(`Find products currently sold by Dunnes Stores Ireland that match this shopping search: ${JSON.stringify(q)}.
Only use the official Dunnes sites: www.dunnesstores.com (clothing, home, Christmas, gifts) and www.dunnesstoresgrocery.com (food and groceries).
Reply with JSON only, no other text: an array of up to 8 objects {"name": product name as Dunnes lists it, "price": current price in euro like "€12.00", "url": the full https product page URL on a Dunnes site}.
Look up each product's current Dunnes price. Leave "price" as "" only if you truly cannot find it.
Do not invent products, prices or URLs. If nothing matching is found, reply [].`);
      const arr = Array.isArray(r) ? r : Array.isArray(r?.products) ? r.products : [];
      const products = arr
        .filter((p) => p && typeof p.name === "string" && p.name.trim())
        .slice(0, 8)
        .map((p) => {
          const n = priceOf(p.price);
          return { name: p.name.trim().slice(0, 200), price: n == null ? "" : `€${n.toFixed(2)}`, url: dunnesUrl(p.url) };
        });
      return res.status(200).json({ products });
    }

    const url = dunnesUrl(b.url);
    const r = await ask(`Find the current price in euro of this Dunnes Stores Ireland product: ${JSON.stringify(name)}${url ? ` (product page: ${url})` : ""}.
Look it up on www.dunnesstores.com or www.dunnesstoresgrocery.com. Reply with JSON only, no other text: {"price": number in euro, or null if you truly cannot find it, "url": the https Dunnes page where you found the price, or ""}.`);
    return res.status(200).json({ price: priceOf(r?.price), url: dunnesUrl(r?.url) });
  } catch (err) {
    console.error("search error", err?.status, err?.message);
    if (err?.status === 429) return res.status(429).json({ error: "rate_limited" });
    return res.status(502).json({ error: "search_failed" });
  }
}
