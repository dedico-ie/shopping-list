import { store } from "../lib/store.js";

const MAX_ITEMS = 500;
const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");

// Only keep the fields the page uses, with sane types and sizes.
function clean(id, b) {
  const price = Number(b?.price);
  const qty = Math.round(Number(b?.qty));
  const url = str(b?.url, 500);
  return {
    id,
    name: str(b?.name, 200).trim(),
    price: b?.price == null || !Number.isFinite(price) || price < 0 ? null : Math.round(price * 100) / 100,
    url: /^https:\/\//i.test(url) ? url : "",
    qty: Number.isFinite(qty) && qty >= 1 ? Math.min(qty, 999) : 1,
    note: str(b?.note, 1000),
    done: !!b?.done,
    ts: Number.isFinite(Number(b?.ts)) ? Number(b.ts) : Date.now(),
  };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!store) return res.status(503).json({ error: "storage_not_configured" });

  const id = typeof req.query?.id === "string" ? req.query.id : "";
  const validId = /^[a-z0-9]{4,40}$/i.test(id);

  try {
    if (req.method === "GET") {
      return res.status(200).json({ items: await store.all() });
    }
    if (req.method === "PUT") {
      if (!validId) return res.status(400).json({ error: "bad_id" });
      const item = clean(id, req.body);
      if (!item.name) return res.status(400).json({ error: "name_required" });
      const existing = await store.all();
      if (existing.length >= MAX_ITEMS && !existing.some((i) => i.id === id)) {
        return res.status(400).json({ error: "list_full" });
      }
      await store.put(id, item);
      return res.status(200).json({ item });
    }
    if (req.method === "DELETE") {
      if (!validId) return res.status(400).json({ error: "bad_id" });
      await store.remove(id);
      return res.status(204).end();
    }
    res.setHeader("Allow", "GET, PUT, DELETE");
    return res.status(405).json({ error: "method_not_allowed" });
  } catch (err) {
    console.error("items error", err);
    return res.status(500).json({ error: "storage_error" });
  }
}
