# Game Vault — Game Library Tracker

A personal multi-platform game library tracker. Tracks what you own across NS1, NS2, PS4, PS5, Steam, Epic, GOG, and Prime Gaming — and, critically, *how* you own it (purchased vs. subscription-dependent).

Built from `game_tracker_spec.md`.

## Features

- **Quick Check search** — type a title before buying; instantly see "Not in your library — safe to buy" or where you already own it
- **Subscription risk tracking** — PS Plus Monthly/Catalog and Prime Collection games are visually flagged (amber border); "Leaving Soon" warnings
- **Tabs** — All / PS Plus / Prime Catalog / Wishlist / Leaving Soon, with quick actions (Mark Purchased, Leaving Soon toggle)
- **Filters & sorting** — platform / source / status chips, risk toggles, sortable table
- **Stats panel** — status & platform breakdowns, at-risk counts, completion rate
- **Export / Import** — JSON backup & restore (with conflict resolution), CSV export, Steam library import via JSON paste
- **"How did you get these?" review** — imported games wait in a check-box form (Bought / Gift / Bundle / Free / Prime / PS Plus…) before joining the library
- **Keyboard shortcuts** — `N` add game, `/` focus search, `Esc` close
- Mobile responsive (table collapses to cards)

## Data & privacy

All data is stored in your browser's `localStorage`. Nothing leaves the browser unless you turn on the optional **Cloud Sync**, which saves the library to a private GitHub Gist using a `gist`-scoped token you paste in. Use **Export JSON** for backups or to move between devices/browsers.

## Development

```bash
npm install
npm run dev
npm test      # vitest unit tests (no network: fetch and localStorage are mocked)
```

## Deployment

Pushes to `main` auto-deploy to GitHub Pages via `.github/workflows/deploy.yml`.

## Steam import

1. Get a free API key: https://steamcommunity.com/dev/apikey
2. Set your Steam profile to public
3. Open in your browser:
   `https://api.steampowered.com/IPlayerService/GetOwnedGames/v0001/?key=YOUR_KEY&steamid=YOUR_ID&include_appinfo=1&format=json`
4. Copy the JSON and paste it into **Export / Import → Import from Steam**
5. The games open in the **"How did you get these?"** review form: Steam doesn't say whether a game was bought, gifted or free, so tick the right answer (tick several to set many at once)

(Direct in-app fetch is impossible: Steam's API does not send CORS headers.)

PlayStation, Epic, GOG, Prime, and Nintendo have no public library APIs — use Bulk Paste, or a review file.

## Review files

A store sweep (e.g. reading your account pages) can hand games over as a review file, loaded with **Import JSON**:

```json
{
  "type": "game-vault-review",
  "items": [
    { "title": "Rocket League", "platform": "Epic", "source": "epic_free", "sure": true, "reason": "$0 order", "dateAdded": "2020-09-23" },
    { "title": "Hollow Knight", "platform": "Steam", "source": "gift", "sure": false, "reason": "Steam license: Gift/Guest Pass", "hoursPlayed": 31.2 }
  ]
}
```

`sure: false` items are listed first for you to check. Each game also gets a status (new games start as Backlog; tick several to set them together). Games already in the library (same platform and title) are never added twice: they are left as they are, or updated in place if you change how you got them or their status. An item may carry an optional `"status"`. The queue is saved on the device until you press **Add**.
