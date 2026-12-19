# Shopping lists

Simple shared shopping lists. Make as many lists as you like, share each one with a link, and tick things off together.

- **Multiple lists.** The home page shows every list you've made or opened on this device.
- **Share by link.** Each list has its own link (`/l/<id>`). Anyone with the link can see and edit that list, and changes show up for everyone within a few seconds.
- **Bulk add.** Paste one item per line. A number at the start (`2 bread`) or end (`eggs x12`) sets the quantity. Bullets and checkboxes from copied lists are ignored.
- Tick items off, change quantities, add a note, remove ticked items, copy the list as text.

## Deploying on Vercel (free)

1. Import this repository in Vercel (no build settings needed).
2. In the project, open **Storage** → **Create Database** → **Upstash for Redis** (free plan) and connect it to the project. This sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`.
3. Redeploy.

Without the database the page still works, but lists stay on the device that made them and can't be shared.

## Running it locally

```
npm install
npm run dev
```

Opens on http://localhost:3000 with an in-memory store.

## Good to know

- List links are long random codes, so they can't be guessed, but anyone you send a link to can edit that list.
- "Remove" on the home page only removes a list from that device; it doesn't delete it for others.
