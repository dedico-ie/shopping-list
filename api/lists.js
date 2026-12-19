// GET /api/lists?id=  -> { list: { id, name, created } }
// PUT /api/lists?id=  { name } -> creates the list or renames it
import { store, isListId, str } from "../lib/store.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!store) return res.status(503).json({ error: "storage_not_configured" });
  const id = req.query?.id;
  if (!isListId(id)) return res.status(400).json({ error: "bad_id" });

  try {
    if (req.method === "GET") {
      const meta = await store.getMeta(id);
      return meta ? res.status(200).json({ list: meta }) : res.status(404).json({ error: "not_found" });
    }
    if (req.method === "PUT") {
      const name = str(req.body?.name, 80).trim() || "Shopping list";
      const meta = (await store.getMeta(id)) ?? { id, created: Date.now() };
      const next = { ...meta, id, name };
      await store.setMeta(id, next);
      return res.status(200).json({ list: next });
    }
    res.setHeader("Allow", "GET, PUT");
    return res.status(405).json({ error: "method_not_allowed" });
  } catch (err) {
    console.error("lists error", err);
    return res.status(500).json({ error: "storage_error" });
  }
}
