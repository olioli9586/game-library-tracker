/* Pure data helpers shared by the UI. Kept free of React so they can be unit-tested. */

export const PLATFORMS = ["NS1", "NS2", "PS4", "PS5", "Steam", "Epic", "GOG", "Prime"];

export const SOURCES = {
  purchased: { label: "Purchased", permanent: true },
  physical: { label: "Physical", permanent: true },
  gift: { label: "Gift", permanent: true },
  bundle: { label: "Bundle / Key", permanent: true },
  free: { label: "Free / Giveaway", permanent: true },
  epic_free: { label: "Epic Free", permanent: true },
  prime_gaming: { label: "Prime Gaming (Claimed)", permanent: true },
  ps_plus_monthly: { label: "PS Plus Monthly", permanent: false },
  ps_plus_catalog: { label: "PS Plus Catalog", permanent: false },
  prime_gaming_catalog: { label: "Prime Collection", permanent: false },
  nintendo_online: { label: "Nintendo Online", permanent: false },
  game_pass: { label: "Game Pass", permanent: false },
};

export const STATUSES = {
  wishlist: { label: "Wishlist", cls: "bg-dusk/10 text-dusk border-dusk/30" },
  backlog: { label: "Backlog", cls: "bg-fade/10 text-fade border-fade/30" },
  playing: { label: "Playing", cls: "bg-pine/10 text-pine border-pine/30" },
  completed: { label: "Completed", cls: "bg-sage/10 text-sage border-sage/30" },
  dropped: { label: "Dropped", cls: "bg-clay/10 text-clay border-clay/30" },
  on_hold: { label: "On Hold", cls: "bg-honey/10 text-honey border-honey/30" },
};

export const SUB_SOURCES = ["ps_plus_monthly", "ps_plus_catalog", "prime_gaming_catalog", "nintendo_online", "game_pass"];
export const isSubDependent = (g) => SUB_SOURCES.includes(g.source);

// Local calendar date as YYYY-MM-DD. toISOString() would give the UTC date,
// which is a day behind for the morning hours east of UTC (e.g. UTC+8).
export const localISO = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const todayISO = () => localISO(new Date());
// Letters and digits of any script, case- and accent-folded: "Pokémon" ~ "pokemon",
// full-width "ＦＦ" ~ "ff", and kana / hangul titles are kept rather than erased.
// Only Latin-style accents are dropped; kana voicing marks are recomposed so that
// "ガンダム" does not match "カンダム".
export const norm = (s) =>
  (s || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]/gu, "");
export const fuzzyMatch = (a, b) => {
  const na = norm(a);
  const nb = norm(b);
  if (!na || !nb) return false;
  return na.includes(nb) || nb.includes(na);
};

// For each game, the other games whose titles fuzzy-match it ("also on" badges).
// Titles are normalised once up front: calling fuzzyMatch per pair re-normalises
// both titles every time, which stalls the page after a 1,000-game Steam import.
export function findDuplicates(games) {
  const titles = games.map((g) => norm(g.title));
  const m = new Map();
  const link = (a, b) => {
    if (!m.has(a.id)) m.set(a.id, []);
    m.get(a.id).push(b);
  };
  for (let i = 0; i < games.length; i++) {
    const a = titles[i];
    if (!a) continue;
    for (let j = i + 1; j < games.length; j++) {
      const b = titles[j];
      if (b && (a.includes(b) || b.includes(a))) {
        link(games[i], games[j]);
        link(games[j], games[i]);
      }
    }
  }
  return m;
}

// Quick Check / search: title fuzzy match, or the query appearing in the notes.
export function matchesQuery(game, query) {
  const q = norm(query);
  if (!q) return false;
  return fuzzyMatch(game.title, query) || norm(game.notes).includes(q);
}

export function sourcesForPlatform(platform, current) {
  let list;
  switch (platform) {
    case "NS1":
    case "NS2":
      list = ["purchased", "physical", "gift", "bundle", "free", "nintendo_online"];
      break;
    case "PS4":
    case "PS5":
      list = ["purchased", "physical", "gift", "bundle", "free", "ps_plus_monthly", "ps_plus_catalog"];
      break;
    case "Steam":
      list = ["purchased", "gift", "bundle", "free", "prime_gaming", "game_pass"];
      break;
    case "Epic":
      list = ["purchased", "epic_free", "bundle", "free", "prime_gaming"];
      break;
    case "GOG":
      list = ["purchased", "gift", "bundle", "free", "prime_gaming"];
      break;
    case "Prime":
      list = ["prime_gaming", "prime_gaming_catalog", "free"];
      break;
    default:
      list = Object.keys(SOURCES);
  }
  if (current && !list.includes(current)) list = [current, ...list];
  return list;
}

export function parsePastedTitles(text) {
  const out = [];
  const seen = new Set();
  for (const raw of text.split(/\r?\n/)) {
    let s = raw.replace(/^[\s•·\-–—*>]+/, "").replace(/[\s|]+$/, "").trim();
    if (s.length < 2) continue;
    // Skip lines that are just prices, numbers, or dates (store pages are full of them)
    if (/^(NT\$|HK\$|US\$|\$|¥|€|£|USD|TWD|HKD)?\s*[\d,.]+\s*(元|USD|TWD|HKD)?$/i.test(s)) continue;
    if (/^\d{4}[/.\-年]\s?\d{1,2}[/.\-月]\s?\d{1,2}\s?日?$/.test(s)) continue;
    if (/^(free|included|purchased|owned|installed|download|已購買|已擁有|免費)$/i.test(s)) continue;
    if (/^(PS3|PS4|PS5|PS VR2?|PC|Mac|Nintendo Switch( 2)?|Full game|Game|Add-on|Bundle|Demo|Your Library|Library|Sort by|Filter)$/i.test(s)) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}

export const csvEscape = (v) => {
  if (v === undefined || v === null) return "";
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const CSV_COLUMNS = ["id", "title", "platform", "source", "status", "rating", "hoursPlayed", "notes", "dateAdded", "completedDate", "leavingSoon"];

// UTF-8 BOM first so Excel reads CJK titles as UTF-8 instead of the system code page.
export function gamesToCSV(games) {
  const rows = [CSV_COLUMNS.join(",")];
  for (const g of games) rows.push(CSV_COLUMNS.map((c) => csvEscape(g[c])).join(","));
  return "\uFEFF" + rows.join("\r\n");
}

export function daysBetween(endISO) {
  const end = new Date(endISO + "T23:59:59");
  const now = new Date();
  return Math.floor((end - now) / (1000 * 60 * 60 * 24));
}

// Extend an end date by N months, starting from today if it already lapsed.
// Month-end dates clamp (Jan 31 + 1 month = Feb 28/29) instead of rolling over.
export function addMonths(isoDate, months) {
  const base = new Date(isoDate + "T12:00:00");
  if (Number.isNaN(base.getTime())) return isoDate;
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const start = base < today ? today : base;
  const y = start.getFullYear();
  const m = start.getMonth() + months;
  const lastDay = new Date(y, m + 1, 0).getDate();
  return localISO(new Date(y, m, Math.min(start.getDate(), lastDay), 12));
}

export function sanitizeSub(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (!raw.name || !raw.endDate) return null;
  return {
    id: typeof raw.id === "string" && raw.id ? raw.id : crypto.randomUUID(),
    name: String(raw.name),
    endDate: String(raw.endDate).slice(0, 10),
    notes: typeof raw.notes === "string" ? raw.notes : "",
  };
}

export function sanitizeGame(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (!raw.title || !PLATFORMS.includes(raw.platform) || !SOURCES[raw.source] || !STATUSES[raw.status]) return null;
  const g = {
    id: typeof raw.id === "string" && raw.id ? raw.id : crypto.randomUUID(),
    title: String(raw.title),
    platform: raw.platform,
    source: raw.source,
    status: raw.status,
    dateAdded: typeof raw.dateAdded === "string" && raw.dateAdded ? raw.dateAdded : todayISO(),
  };
  if (typeof raw.rating === "number" && raw.rating >= 1 && raw.rating <= 10) g.rating = raw.rating;
  if (typeof raw.hoursPlayed === "number" && raw.hoursPlayed >= 0) g.hoursPlayed = raw.hoursPlayed;
  if (typeof raw.notes === "string" && raw.notes) g.notes = raw.notes;
  if (typeof raw.completedDate === "string" && raw.completedDate) g.completedDate = raw.completedDate;
  if (raw.leavingSoon === true && isSubDependent(g)) g.leavingSoon = true;
  return g;
}

// A backup file is either the current { games, subscriptions } export or the
// bare games array that older versions wrote. Returns null for anything else.
export function parseBackup(data) {
  const rawGames = Array.isArray(data) ? data : Array.isArray(data?.games) ? data.games : null;
  if (!rawGames) return null;
  const rawSubs = Array.isArray(data?.subscriptions) ? data.subscriptions : [];
  return {
    games: rawGames.map(sanitizeGame).filter(Boolean),
    subs: rawSubs.map(sanitizeSub).filter(Boolean),
  };
}

// Merge imported items into a list by id. Existing ids are replaced only when
// `overwrite` is set; `added` counts ids that were not there before.
export function mergeById(existing, incoming, overwrite) {
  const byId = new Map(existing.map((x) => [x.id, x]));
  let added = 0;
  for (const x of incoming) {
    if (!byId.has(x.id)) added++;
    else if (!overwrite) continue;
    byId.set(x.id, x);
  }
  return { list: [...byId.values()], added };
}

/* Review queue: imported games wait here until the user confirms how each one
   was acquired. A store sweep hands them over as a review file:
   { type: "game-vault-review", items: [{ title, platform, source, sure, reason, ... }] } */

export const REVIEW_TYPE = "game-vault-review";

const reviewKey = (x) => `${x.platform}|${norm(x.title)}`;

// `sure` is only kept when the guessed source is one the platform offers;
// otherwise the guess falls back to the platform's first source, unconfirmed.
export function sanitizeReviewItem(raw) {
  if (!raw || typeof raw !== "object") return null;
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  if (!title || !norm(title) || !PLATFORMS.includes(raw.platform)) return null;
  const options = sourcesForPlatform(raw.platform, null);
  const valid = options.includes(raw.source);
  const item = {
    id: typeof raw.id === "string" && raw.id ? raw.id : crypto.randomUUID(),
    title,
    platform: raw.platform,
    source: valid ? raw.source : options[0],
    sure: valid && raw.sure === true,
    reason: typeof raw.reason === "string" ? raw.reason.trim().slice(0, 160) : "",
  };
  if (typeof raw.hoursPlayed === "number" && raw.hoursPlayed > 0) item.hoursPlayed = Math.round(raw.hoursPlayed * 10) / 10;
  if (typeof raw.notes === "string" && raw.notes.trim()) item.notes = raw.notes.trim();
  if (typeof raw.dateAdded === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.dateAdded)) item.dateAdded = raw.dateAdded;
  if (typeof raw.skip === "boolean") item.skip = raw.skip;
  if (raw.picked === true) item.picked = true;
  // Only set when chosen, so updating a game already in the library keeps its status
  if (STATUSES[raw.status]) item.status = raw.status;
  return item;
}

export function parseReviewFile(data) {
  if (data?.type !== REVIEW_TYPE || !Array.isArray(data.items)) return null;
  return data.items.map(sanitizeReviewItem).filter(Boolean);
}

// Steam's GetOwnedGames list says nothing about how a game was acquired, so
// every entry is an unconfirmed "Purchased" guess for the user to check.
export function steamToReview(list) {
  const out = [];
  for (const g of list) {
    const item = sanitizeReviewItem({
      title: typeof g?.name === "string" ? g.name : "",
      platform: "Steam",
      source: "purchased",
      reason: "Steam doesn't say how you got it",
      hoursPlayed: typeof g?.playtime_forever === "number" ? g.playtime_forever / 60 : undefined,
    });
    if (item) out.push(item);
  }
  return out;
}

// Add incoming items to the queue. An item already queued (same platform and
// title) keeps the user's answers rather than being reset by a second import.
export function mergeReview(queue, incoming) {
  const seen = new Set(queue.map(reviewKey));
  const list = [...queue];
  let added = 0;
  for (const item of incoming) {
    const k = reviewKey(item);
    if (seen.has(k)) continue;
    seen.add(k);
    list.push(item);
    added++;
  }
  return { list, added };
}

// For each queued item: the library game it already is (same platform and
// title), and the other platforms that title is owned on. Exact titles only,
// so "Portal" is not mistaken for "Portal 2" and quietly skipped.
export function matchReview(queue, games) {
  const byTitle = new Map();
  for (const g of games) {
    const k = norm(g.title);
    if (!k) continue;
    if (!byTitle.has(k)) byTitle.set(k, []);
    byTitle.get(k).push(g);
  }
  const m = new Map();
  for (const item of queue) {
    const same = byTitle.get(norm(item.title)) ?? [];
    m.set(item.id, {
      owned: same.find((g) => g.platform === item.platform) ?? null,
      elsewhere: [...new Set(same.filter((g) => g.platform !== item.platform).map((g) => g.platform))],
    });
  }
  return m;
}

export function reviewToGame(item) {
  const g = {
    id: crypto.randomUUID(),
    title: item.title,
    platform: item.platform,
    source: item.source,
    status: item.status ?? "backlog",
    dateAdded: item.dateAdded ?? todayISO(),
  };
  if (item.hoursPlayed !== undefined) g.hoursPlayed = item.hoursPlayed;
  if (item.notes) g.notes = item.notes;
  return g;
}

// Finish a review: new games are added, and a queued game that is already in
// the library (same platform and title) updates that entry instead of being
// added twice. Queued items are skipped by default only when already owned.
export function applyReview(queue, games) {
  const matches = matchReview(queue, games);
  const updates = new Map();
  const added = [];
  let skipped = 0;
  for (const item of queue) {
    const owned = matches.get(item.id)?.owned;
    if (item.skip ?? !!owned) {
      skipped++;
      continue;
    }
    if (owned) updates.set(owned.id, item);
    else added.push(reviewToGame(item));
  }
  const next = games.map((g) => {
    const item = updates.get(g.id);
    if (!item) return g;
    const u = { ...g, source: item.source };
    if (item.status) u.status = item.status;
    // Completion dates are unknown for imported games; don't invent one
    if (u.status !== "completed") delete u.completedDate;
    if (item.hoursPlayed !== undefined && !(g.hoursPlayed >= item.hoursPlayed)) u.hoursPlayed = item.hoursPlayed;
    if (!isSubDependent(u)) delete u.leavingSoon;
    return u;
  });
  return { games: [...next, ...added], added: added.length, updated: updates.size, skipped };
}

// Global keyboard shortcuts: Esc closes, "/" focuses search, N adds a game.
// Browser/OS combos (Ctrl/Cmd/Alt+N = new window) and typing in fields are left alone.
export function shortcutAction(e) {
  if (e.key === "Escape") return "close";
  if (e.metaKey || e.ctrlKey || e.altKey) return null;
  const t = e.target;
  const tag = t?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || t?.isContentEditable) return null;
  if (e.key === "/") return "search";
  if (e.key === "n" || e.key === "N") return "add";
  return null;
}
