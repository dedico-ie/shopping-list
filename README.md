# Dunnes Christmas list

A shared Christmas shopping list: add items, change quantities, tick them off and add notes. Everyone with the link sees the same list.

## Deploying on Vercel (free)

1. Import this repository in Vercel (no build settings needed).
2. In the project, open **Storage** → **Create Database** → **Upstash for Redis** (free plan) and connect it to the project. This sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`.
3. Redeploy. The status next to "The list" should say **Shared list · saved**.

Without the database the page still works, but each device keeps its own list ("Saved on this device only").

### Optional: Claude search

By default the search box opens Dunnes results on Google. To search Dunnes from inside the page instead (with prices), add an `ANTHROPIC_API_KEY` environment variable and redeploy. Each search is billed to that Anthropic account; searches are capped at 30 per hour per visitor and 300 per day (`SEARCH_LIMIT_PER_HOUR`, `SEARCH_LIMIT_PER_DAY`).

## Running it locally

```
npm install
npm run dev
```

Opens on http://localhost:3000 with an in-memory list.

## Good to know

- Anyone who has the link can edit the list, so share it only with people you trust.
- `LIST_ID` (optional) keeps a separate list in the same database, for example for next year.
