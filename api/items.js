// GET    /api/items?list=           -> { list: { id, name }, items: [...] }
// POST   /api/items?list=  { items: [...] }  -> adds or updates items (bulk)
// DELETE /api/items?list=&ids=a,b   -> removes items
import { store, isListId, isItemId, str } from "../lib/store.js";

const MAX_ITEMS = 1000;
const MAX_PER_REQUEST = 300;

// Keep only the fields the page uses, with sane types and sizes.
function clean(b) {
  const qty = Math.round(Number(b?.qty));
  return {
    id: b.id,
    ...(b?.kind === "heading" ? { kind: "heading" } : {}),
    name: str(b?.name, 200).trim(),
    qty: Number.isFinite(qty) && qty >= 1 ? Math.min(qty, 999) : 1,
    note: str(b?.note, 1000),
    done: !!b?.done,
    ts: Number.isFinite(Number(b?.ts)) ? Number(b.ts) : Date.now(),
  };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!store) return res.status(503).json({ error: "storage_not_configured" });
  const list = req.query?.list;
  if (!isListId(list)) return res.status(400).json({ error: "bad_list" });

  try {
    const meta = await store.getMeta(list);
    if (!meta) return res.status(404).json({ error: "not_found" });

    if (req.method === "GET") {
      return res.status(200).json({ list: meta, items: await store.items(list) });
    }
    if (req.method === "POST") {
      const raw = Array.isArray(req.body?.items) ? req.body.items : [];
      if (!raw.length || raw.length > MAX_PER_REQUEST) return res.status(400).json({ error: "bad_items" });
      const items = raw.filter((i) => isItemId(i?.id)).map(clean).filter((i) => i.name);
      if (items.length !== raw.length) return res.status(400).json({ error: "bad_items" });
      if ((await store.countItems(list)) + items.length > MAX_ITEMS) return res.status(400).json({ error: "list_full" });
      await store.putItems(list, items);
      return res.status(200).json({ items });
    }
    if (req.method === "DELETE") {
      const ids = String(req.query?.ids || "").split(",").filter(isItemId).slice(0, MAX_PER_REQUEST);
      if (!ids.length) return res.status(400).json({ error: "bad_ids" });
      await store.removeItems(list, ids);
      return res.status(204).end();
    }
    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "method_not_allowed" });
  } catch (err) {
    console.error("items error", err);
    return res.status(500).json({ error: "storage_error" });
  }
}
