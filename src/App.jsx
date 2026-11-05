import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as sync from "./sync.js";
import {
  PLATFORMS, SOURCES, STATUSES, SUB_SOURCES, isSubDependent, todayISO, fuzzyMatch, matchesQuery,
  sourcesForPlatform, parsePastedTitles, gamesToCSV, daysBetween, addMonths, sanitizeSub,
  shortcutAction, findDuplicates, parseBackup, mergeById, norm,
  parseReviewFile, steamToReview, mergeReview, matchReview, applyReview, sanitizeReviewItem,
} from "./lib.js";

/* ------------------------------------------------------------------ */
/* Constants & helpers                                                  */
/* ------------------------------------------------------------------ */

const STORAGE_KEY = "game_library_v2";
const SUBS_KEY = "game_subscriptions_v1";
const REVIEW_KEY = "game_review_v1";

const PLATFORM_COLORS = {
  NS1: "#E60012",
  NS2: "#8B0000",
  PS4: "#003088",
  PS5: "#003088",
  Steam: "#1B2838",
  Epic: "#3D3D3D",
  GOG: "#5C2D8F",
  Prime: "#cc7a00",
};

const SAMPLE_DATA = [
  { id: "a1b2c3d4-0001", title: "The Legend of Zelda: Tears of the Kingdom", platform: "NS1", source: "purchased", status: "completed", rating: 10, hoursPlayed: 87, notes: "", dateAdded: "2023-05-12", completedDate: "2023-08-01" },
  { id: "a1b2c3d4-0002", title: "Hollow Knight", platform: "NS1", source: "purchased", status: "on_hold", rating: 8, hoursPlayed: 12, dateAdded: "2024-01-05" },
  { id: "a1b2c3d4-0003", title: "God of War Ragnarok", platform: "PS5", source: "ps_plus_monthly", status: "backlog", dateAdded: "2024-03-01" },
  { id: "a1b2c3d4-0004", title: "Death Stranding", platform: "PS5", source: "ps_plus_catalog", status: "playing", hoursPlayed: 6, leavingSoon: true, dateAdded: "2024-11-15" },
  { id: "a1b2c3d4-0005", title: "Cyberpunk 2077", platform: "Steam", source: "purchased", status: "completed", rating: 9, hoursPlayed: 110, dateAdded: "2022-08-20", completedDate: "2023-01-15" },
  { id: "a1b2c3d4-0006", title: "Control", platform: "GOG", source: "prime_gaming", status: "backlog", notes: "Claimed via Prime Gaming, redeemed on GOG", dateAdded: "2024-02-14" },
  { id: "a1b2c3d4-0007", title: "Dead Island 2", platform: "Prime", source: "prime_gaming_catalog", status: "backlog", leavingSoon: false, notes: "Available via Prime Gaming Collection in Amazon Games app", dateAdded: "2025-01-10" },
  { id: "a1b2c3d4-0008", title: "Mario Kart World", platform: "NS2", source: "purchased", status: "playing", hoursPlayed: 14, rating: 9, dateAdded: "2025-06-05" },
];

function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const SAMPLE_SUBS = [
  { id: "sub-sample-1", name: "PS Plus Extra", endDate: new Date(Date.now() + 42 * 86400000).toISOString().slice(0, 10), notes: "" },
];

/* ------------------------------------------------------------------ */
/* Small presentational pieces                                          */
/* ------------------------------------------------------------------ */

function PlatformBadge({ platform }) {
  return (
    <span
      className="inline-block text-xs font-semibold px-2 py-0.5 rounded-full text-cream border border-black/10 whitespace-nowrap"
      style={{ backgroundColor: PLATFORM_COLORS[platform] }}
    >
      {platform}
    </span>
  );
}

function SourceBadge({ source, leavingSoon }) {
  const meta = SOURCES[source];
  const sub = SUB_SOURCES.includes(source);
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      <span
        className={`inline-block text-xs font-semibold px-2 py-0.5 rounded-full border ${
          sub ? "bg-honey/10 text-honey border-honey/40" : "bg-sage/10 text-sage border-sage/30"
        }`}
      >
        {meta?.label ?? source}
      </span>
      {leavingSoon && (
        <span
          title="Leaving soon"
          className="inline-flex items-center justify-center text-xs font-bold w-5 h-5 rounded-full bg-clay/15 text-clay border border-clay/50"
        >
          !
        </span>
      )}
    </span>
  );
}

function StatusBadge({ status }) {
  // Unknown values can arrive from a hand-edited gist; render them rather than crash
  const meta = STATUSES[status] ?? { label: String(status ?? "—"), cls: STATUSES.backlog.cls };
  return (
    <span className={`inline-block text-xs font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${meta.cls}`}>
      {meta.label}
    </span>
  );
}

function IconButton({ onClick, title, children, danger }) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={`p-1.5 rounded-lg transition-colors text-sm leading-none ${
        danger ? "text-clay hover:bg-clay/10" : "text-fade hover:bg-line/60 hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}

function QuickActionButton({ onClick, children, tone = "wood" }) {
  const tones = {
    wood: "bg-wood/10 text-wood border-wood/40 hover:bg-wood/20",
    amber: "bg-honey/10 text-honey border-honey/40 hover:bg-honey/20",
    red: "bg-clay/10 text-clay border-clay/40 hover:bg-clay/20",
  };
  return (
    <button
      onClick={onClick}
      className={`text-xs font-semibold px-2.5 py-1 rounded-full border transition-colors whitespace-nowrap ${tones[tone]}`}
    >
      {children}
    </button>
  );
}

function Modal({ onClose, children, wide }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-ink/40 backdrop-blur-sm p-3 sm:p-6 overflow-y-auto"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* my-auto rather than items-center: a dialog taller than the screen must
          overflow downwards, or its top is pushed out of reach of scrolling */}
      <div
        className={`anim-pop w-full ${wide ? "max-w-2xl" : "max-w-lg"} bg-cream border border-line rounded-2xl shadow-2xl shadow-wood-dark/30 my-6 sm:my-auto`}
        role="dialog"
        aria-modal="true"
      >
        {children}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Add / Edit modal                                                     */
/* ------------------------------------------------------------------ */

function AddEditModal({ game, games, onSave, onClose }) {
  const editing = !!game;
  const [title, setTitle] = useState(game?.title ?? "");
  const [platform, setPlatform] = useState(game?.platform ?? "Steam");
  const [source, setSource] = useState(game?.source ?? "purchased");
  const [status, setStatus] = useState(game?.status ?? "backlog");
  const [rating, setRating] = useState(game?.rating?.toString() ?? "");
  const [hours, setHours] = useState(game?.hoursPlayed?.toString() ?? "");
  const [notes, setNotes] = useState(game?.notes ?? "");
  const [leavingSoon, setLeavingSoon] = useState(game?.leavingSoon ?? false);
  const [error, setError] = useState("");
  const titleRef = useRef(null);

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  // Keep an unusual saved source selectable, but only on its own platform: moving a
  // PS Plus game to Steam must not leave it as a "Steam / PS Plus Catalog" entry.
  const sourceOptions = sourcesForPlatform(platform, editing && platform === game.platform ? game.source : null);
  useEffect(() => {
    if (!sourceOptions.includes(source)) setSource(sourceOptions[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platform]);

  const subDep = SUB_SOURCES.includes(source);

  const duplicates = useMemo(() => {
    if (!title.trim()) return [];
    return games.filter((g) => g.id !== game?.id && fuzzyMatch(g.title, title.trim()));
  }, [title, games, game]);

  const submit = (e) => {
    e.preventDefault();
    if (!title.trim()) {
      setError("Title is required.");
      return;
    }
    const ratingNum = rating === "" ? undefined : Math.min(10, Math.max(1, Number(rating)));
    const hoursNum = hours === "" ? undefined : Math.round(Math.max(0, Number(hours)) * 10) / 10;
    const next = {
      id: game?.id ?? crypto.randomUUID(),
      title: title.trim(),
      platform,
      source,
      status,
      dateAdded: game?.dateAdded ?? todayISO(),
    };
    if (ratingNum !== undefined && !Number.isNaN(ratingNum)) next.rating = ratingNum;
    if (hoursNum !== undefined && !Number.isNaN(hoursNum)) next.hoursPlayed = hoursNum;
    if (notes.trim()) next.notes = notes.trim();
    if (subDep && leavingSoon) next.leavingSoon = true;
    if (status === "completed") next.completedDate = game?.completedDate ?? todayISO();
    onSave(next);
  };

  const field = "w-full bg-cream border border-line rounded-lg px-3 py-2 text-ink text-sm focus:outline-none focus:border-wood focus:ring-1 focus:ring-wood/40";
  const label = "block text-xs font-bold text-fade uppercase tracking-wider mb-1.5";

  return (
    <Modal onClose={onClose}>
      <form onSubmit={submit} className="p-5 sm:p-6">
        <h2 className="font-display text-2xl font-semibold text-ink mb-5">
          {editing ? "Edit Game" : "Add Game"}
        </h2>

        <div className="space-y-4">
          <div>
            <label className={label}>Title *</label>
            <input ref={titleRef} value={title} onChange={(e) => setTitle(e.target.value)} className={field} placeholder="e.g. Elden Ring" />
            {duplicates.length > 0 && (
              <div className="mt-2 text-xs text-honey bg-honey/10 border border-honey/30 rounded-lg px-3 py-2 space-y-0.5">
                {duplicates.slice(0, 3).map((d) => (
                  <div key={d.id}>
                    Possible duplicate: <strong>{d.title}</strong> on {d.platform} ({SOURCES[d.source]?.label ?? d.source})
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={label}>Platform *</label>
              <select value={platform} onChange={(e) => setPlatform(e.target.value)} className={field}>
                {PLATFORMS.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={label}>Source *</label>
              <select value={source} onChange={(e) => setSource(e.target.value)} className={field}>
                {sourceOptions.map((s) => (
                  <option key={s} value={s}>{SOURCES[s]?.label ?? s}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="col-span-2 sm:col-span-1">
              <label className={label}>Status *</label>
              <select value={status} onChange={(e) => setStatus(e.target.value)} className={field}>
                {Object.entries(STATUSES).map(([k, v]) => (
                  <option key={k} value={k}>{v.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={label}>Rating (1–10)</label>
              <input type="number" min="1" max="10" value={rating} onChange={(e) => setRating(e.target.value)} className={field} placeholder="—" />
            </div>
            <div>
              <label className={label}>Hours played</label>
              <input type="number" min="0" step="any" inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} className={field} placeholder="—" />
            </div>
          </div>

          {subDep && (
            <label className="flex items-center gap-2.5 cursor-pointer select-none bg-honey/5 border border-honey/25 rounded-lg px-3 py-2.5">
              <input type="checkbox" checked={leavingSoon} onChange={(e) => setLeavingSoon(e.target.checked)} className="accent-[#9c6b1f] w-4 h-4" />
              <span className="text-sm text-honey">Leaving soon (removal announced)</span>
            </label>
          )}

          <div>
            <label className={label}>Notes</label>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className={field} placeholder="e.g. Redeemed on GOG via Prime Gaming" />
          </div>
        </div>

        {error && <p className="mt-3 text-sm text-clay">{error}</p>}

        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-semibold text-fade hover:bg-line/50 hover:text-ink transition-colors">
            Cancel
          </button>
          <button type="submit" className="px-4 py-2 rounded-lg text-sm font-semibold bg-wood hover:bg-wood-dark text-cream transition-colors">
            {editing ? "Save Changes" : "Add Game"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Export / Import panel                                                */
/* ------------------------------------------------------------------ */

function CloudSyncPanel({ games, subs, syncState, setSyncState, onPulled, onConflict, onSynced, toast }) {
  const [setupOpen, setSetupOpen] = useState(false);
  const [token, setToken] = useState("");
  const [gistId, setGistId] = useState("");
  const [busy, setBusy] = useState(false);
  const configured = sync.isConfigured();

  const handleConnect = async () => {
    if (!token.trim()) { toast("Paste a token first.", "error"); return; }
    setBusy(true);
    let saved = false;
    try {
      await sync.validateToken(token.trim());
      let id = gistId.trim();
      if (!id) {
        id = await sync.createGist(token.trim(), games, subs);
        onSynced(games, subs);
        toast("New private gist created — your library is now in the cloud.", "success");
      }
      sync.saveCreds(token.trim(), id);
      saved = true;
      // If a gist ID was provided, pull from it before this device may push to it
      if (gistId.trim()) {
        const { data } = await sync.pull();
        // A mistyped ID can point at an unrelated gist; auto-push would write into it
        if (!data) throw new Error("that gist has no Game Vault library in it — check the ID");
        onPulled(data);
        sync.setLastSync(new Date().toISOString());
        toast("Connected to existing gist.", "success");
      }
      setToken(""); setGistId(""); setSetupOpen(false);
      setSyncState({ state: "ok", at: new Date().toISOString() });
    } catch (e) {
      // Don't stay half-connected to a gist we never read: the next auto-push would overwrite it
      if (saved) sync.clearCreds();
      toast(`Connect failed: ${e.message}`, "error");
    } finally { setBusy(false); }
  };

  const handlePush = async () => {
    setBusy(true); setSyncState({ state: "syncing" });
    try {
      const res = await sync.push(games, subs);
      if (res.conflict) {
        setSyncState({ state: "error", message: "cloud changed on another device" });
        onConflict(res.remote);
        return;
      }
      onSynced(games, subs);
      setSyncState({ state: "ok", at: new Date().toISOString() });
      toast("Pushed to cloud.", "success");
    } catch (e) {
      setSyncState({ state: "error", message: e.message });
      toast(`Push failed: ${e.message}`, "error");
    } finally { setBusy(false); }
  };

  const handlePull = async () => {
    setBusy(true); setSyncState({ state: "syncing" });
    try {
      const { data } = await sync.pull();
      if (!data) {
        setSyncState({ state: "error", message: "cloud copy is empty or unreadable" });
        toast("Cloud gist is empty or unreadable.", "error");
        return;
      }
      onPulled(data);
      sync.setLastSync(new Date().toISOString());
      setSyncState({ state: "ok", at: new Date().toISOString() });
      toast(`Pulled ${data.games.length} games from cloud.`, "success");
    } catch (e) {
      setSyncState({ state: "error", message: e.message });
      toast(`Pull failed: ${e.message}`, "error");
    } finally { setBusy(false); }
  };

  const handleDisconnect = () => {
    if (!confirm("Disconnect cloud sync? Your library stays on this device; the cloud gist is untouched.")) return;
    sync.clearCreds();
    setSyncState({ state: "off" });
    toast("Disconnected.", "success");
  };

  const statusDot = {
    off: "bg-faint",
    ok: "bg-sage",
    syncing: "bg-honey animate-pulse",
    error: "bg-clay",
  }[syncState.state] || "bg-faint";

  const statusLabel = configured
    ? syncState.state === "syncing" ? "Syncing…"
      : syncState.state === "error" ? `Error · ${syncState.message ?? ""}`
      : syncState.at ? `Synced ${sync.relativeTime(syncState.at)}`
      : "Connected · not synced yet"
    : "Not connected";

  return (
    <div className="bg-card border border-line rounded-2xl p-4 mb-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2">
          <span className={`w-2.5 h-2.5 rounded-full ${statusDot}`}></span>
          <span className="font-display font-semibold text-ink text-base">Cloud Sync</span>
          <span className="text-xs text-fade">via private GitHub Gist</span>
        </div>
        <span className="text-xs text-fade font-mono">{statusLabel}</span>
      </div>

      {configured ? (
        <div className="space-y-3 pt-2 border-t border-line">
          <div className="flex flex-wrap gap-2 items-center">
            <button onClick={handlePull} disabled={busy} className="text-xs font-semibold px-3 py-1.5 rounded-full bg-wood/10 text-wood border border-wood/40 hover:bg-wood/20 disabled:opacity-40">
              ↓ Pull from cloud
            </button>
            <button onClick={handlePush} disabled={busy} className="text-xs font-semibold px-3 py-1.5 rounded-full bg-wood/10 text-wood border border-wood/40 hover:bg-wood/20 disabled:opacity-40">
              ↑ Push now
            </button>
            <button onClick={handleDisconnect} disabled={busy} className="ml-auto text-xs font-semibold text-clay hover:underline">
              Disconnect
            </button>
          </div>
          <div className="bg-cream border border-line rounded-lg p-3 space-y-2">
            <div className="text-xs font-bold text-fade uppercase tracking-wider">Use this on your other devices</div>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs font-mono text-ink bg-paper border border-line rounded px-2.5 py-1.5 break-all select-all">
                {sync.getGistId()}
              </code>
              <button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(sync.getGistId());
                    toast("Gist ID copied — paste it on your other device.", "success");
                  } catch {
                    toast("Couldn't copy automatically — long-press the ID and copy.", "error");
                  }
                }}
                className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-wood hover:bg-wood-dark text-cream whitespace-nowrap"
              >
                Copy ID
              </button>
            </div>
            <p className="text-xs text-faint">
              On your phone: open this app → Export / Import → Set up sync → paste the same token + this gist ID.
            </p>
            <a
              href={`https://gist.github.com/${sync.getGistId()}`}
              target="_blank" rel="noopener noreferrer"
              className="inline-block text-xs text-wood hover:text-wood-dark underline"
            >
              View gist on GitHub →
            </a>
          </div>
        </div>
      ) : !setupOpen ? (
        <button onClick={() => setSetupOpen(true)} className="w-full mt-2 text-sm font-semibold px-4 py-2.5 rounded-xl bg-wood hover:bg-wood-dark text-cream transition-colors">
          Set up sync across devices
        </button>
      ) : (
        <div className="space-y-3 pt-2 border-t border-line">
          <div className="text-xs text-fade leading-relaxed bg-honey/10 border border-honey/30 rounded-lg p-3">
            <strong className="text-honey">Important:</strong> Don't paste this token anywhere except here. It only goes to GitHub's API from your browser.<br/>
            <strong className="text-ink mt-1 block">How to get one (60 seconds):</strong>
            <ol className="list-decimal ml-5 mt-1 space-y-0.5 text-ink/80">
              <li>Open <a href="https://github.com/settings/tokens/new?description=Game%20Vault%20sync&scopes=gist" target="_blank" rel="noopener noreferrer" className="text-wood underline font-mono break-all">github.com/settings/tokens/new</a></li>
              <li>Note: "Game Vault sync" · Expiration: No expiration (or 1 year)</li>
              <li>Scope: check <strong>gist</strong> only — nothing else</li>
              <li>Generate token → copy it (starts with <code className="font-mono">ghp_</code>) → paste below</li>
            </ol>
          </div>
          <div>
            <label className="block text-xs font-bold text-fade uppercase tracking-wider mb-1.5">GitHub Personal Access Token *</label>
            <input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
              className="w-full bg-cream border border-line rounded-lg px-3 py-2 text-ink text-sm font-mono focus:outline-none focus:border-wood"
              autoComplete="off"
              spellCheck="false"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-fade uppercase tracking-wider mb-1.5">Existing gist ID (optional)</label>
            <input
              value={gistId}
              onChange={(e) => setGistId(e.target.value)}
              placeholder="Leave empty on first device · paste gist ID on other devices"
              className="w-full bg-cream border border-line rounded-lg px-3 py-2 text-ink text-sm font-mono focus:outline-none focus:border-wood"
              autoComplete="off"
              spellCheck="false"
            />
            <p className="text-xs text-faint mt-1">First device: leave blank, a new private gist is made. After that, copy the gist ID shown here onto your other devices.</p>
          </div>
          <div className="flex gap-2">
            <button onClick={() => { setSetupOpen(false); setToken(""); setGistId(""); }} disabled={busy} className="px-3 py-2 rounded-lg text-sm font-semibold text-fade hover:bg-line/50 hover:text-ink transition-colors">
              Cancel
            </button>
            <button onClick={handleConnect} disabled={busy || !token.trim()} className="px-4 py-2 rounded-lg text-sm font-semibold bg-wood hover:bg-wood-dark disabled:opacity-40 disabled:cursor-not-allowed text-cream transition-colors">
              {busy ? "Connecting…" : "Connect"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function BulkPastePanel({ games, onImport, toast }) {
  const [text, setText] = useState("");
  const [platform, setPlatform] = useState("PS5");
  const [source, setSource] = useState("purchased");
  const [status, setStatus] = useState("backlog");
  const [preview, setPreview] = useState(null);

  const sourceOptions = sourcesForPlatform(platform, null);
  useEffect(() => {
    if (!sourceOptions.includes(source)) setSource(sourceOptions[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platform]);

  const parse = () => {
    const titles = parsePastedTitles(text);
    if (titles.length === 0) {
      toast("No game titles found in the pasted text.", "error");
      return;
    }
    setPreview(
      titles.map((t) => {
        const dup = games.find((g) => fuzzyMatch(g.title, t)) || null;
        return { title: t, dup, checked: !dup };
      })
    );
  };

  const toggleRow = (i) => setPreview((p) => p.map((row, j) => (j === i ? { ...row, checked: !row.checked } : row)));

  const doImport = () => {
    const chosen = preview.filter((p) => p.checked);
    if (chosen.length === 0) {
      toast("Nothing ticked to import.", "error");
      return;
    }
    onImport(
      chosen.map((p) => ({
        id: crypto.randomUUID(),
        title: p.title,
        platform,
        source,
        status,
        dateAdded: todayISO(),
      }))
    );
    setText("");
    setPreview(null);
  };

  const field = "bg-cream border border-line rounded-lg px-3 py-2 text-ink text-sm focus:outline-none focus:border-wood";
  const label = "block text-xs font-bold text-fade uppercase tracking-wider mb-1.5";
  const dupCount = preview ? preview.filter((p) => p.dup).length : 0;
  const checkedCount = preview ? preview.filter((p) => p.checked).length : 0;

  return (
    <div className="mt-4 anim-rise">
      <p className="text-xs text-fade mb-3 leading-relaxed">
        Open your library page on the store's website — PlayStation: <span className="font-mono text-ink">library.playstation.com</span> · Epic:{" "}
        <span className="font-mono text-ink">epicgames.com → Account → Apps</span> · GOG: <span className="font-mono text-ink">gog.com/account</span> · Prime:{" "}
        <span className="font-mono text-ink">gaming.amazon.com</span> · Nintendo: <span className="font-mono text-ink">ec.nintendo.com order history</span>.
        Select all the text on the page (Ctrl/Cmd-A), copy, and paste it below — prices, dates and junk lines are filtered out automatically.
      </p>
      <div className="grid grid-cols-3 gap-2 mb-2">
        <div>
          <label className={label}>Platform</label>
          <select value={platform} onChange={(e) => setPlatform(e.target.value)} className={`${field} w-full`}>
            {PLATFORMS.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </div>
        <div>
          <label className={label}>Source</label>
          <select value={source} onChange={(e) => setSource(e.target.value)} className={`${field} w-full`}>
            {sourceOptions.map((s) => <option key={s} value={s}>{SOURCES[s].label}</option>)}
          </select>
        </div>
        <div>
          <label className={label}>Status</label>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className={`${field} w-full`}>
            {Object.entries(STATUSES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </div>
      </div>
      <textarea
        value={text}
        onChange={(e) => { setText(e.target.value); setPreview(null); }}
        rows={5}
        placeholder={"One game per line, or the whole copied page:\nGod of War Ragnarok\nStellar Blade\n..."}
        className="w-full bg-cream border border-line rounded-lg px-3 py-2 text-ink text-xs font-mono focus:outline-none focus:border-wood"
      />
      {preview === null ? (
        <button
          onClick={parse}
          disabled={!text.trim()}
          className="mt-2 px-4 py-2 rounded-lg text-sm font-semibold bg-wood hover:bg-wood-dark disabled:opacity-40 disabled:cursor-not-allowed text-cream transition-colors"
        >
          Preview Titles
        </button>
      ) : (
        <div className="mt-2 space-y-2">
          <div className="text-xs text-fade">
            Found <strong className="text-ink">{preview.length}</strong> titles
            {dupCount > 0 && <span className="text-honey"> · {dupCount} look like games you already own (unticked)</span>}
          </div>
          <div className="max-h-52 overflow-y-auto border border-line rounded-lg divide-y divide-line/60 bg-cream">
            {preview.map((row, i) => (
              <label key={i} className="flex items-center gap-2.5 px-3 py-1.5 text-sm cursor-pointer hover:bg-card">
                <input type="checkbox" checked={row.checked} onChange={() => toggleRow(i)} className="accent-[#7a5230] w-4 h-4 shrink-0" />
                <span className="text-ink truncate">{row.title}</span>
                {row.dup && (
                  <span className="ml-auto text-[10px] font-semibold text-honey bg-honey/10 border border-honey/30 px-1.5 py-0.5 rounded-full whitespace-nowrap">
                    owned on {row.dup.platform}
                  </span>
                )}
              </label>
            ))}
          </div>
          <div className="flex gap-2">
            <button onClick={() => setPreview(null)} className="px-3 py-2 rounded-lg text-sm font-semibold text-fade hover:bg-line/50 hover:text-ink transition-colors">
              Back
            </button>
            <button
              onClick={doImport}
              disabled={checkedCount === 0}
              className="px-4 py-2 rounded-lg text-sm font-semibold bg-wood hover:bg-wood-dark disabled:opacity-40 disabled:cursor-not-allowed text-cream transition-colors"
            >
              Import {checkedCount} Game{checkedCount === 1 ? "" : "s"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ExportImportModal({ games, subs, syncState, setSyncState, onPulled, onConflict, onSynced, onClose, onImportParsed, onReviewImport, toast }) {
  const fileRef = useRef(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [steamOpen, setSteamOpen] = useState(false);
  const [steamText, setSteamText] = useState("");

  const exportJSON = () => {
    downloadFile(`game_library_${todayISO()}.json`, JSON.stringify(sync.buildPayload(games, subs), null, 2), "application/json");
  };

  const exportCSV = () => {
    downloadFile(`game_library_${todayISO()}.csv`, gamesToCSV(games), "text/csv;charset=utf-8");
  };

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const review = parseReviewFile(data);
      if (review) {
        if (review.length === 0) throw new Error("no valid entries");
        onReviewImport(review);
        return;
      }
      const backup = parseBackup(data);
      if (!backup || backup.games.length + backup.subs.length === 0) throw new Error("no valid entries");
      onImportParsed(backup.games, backup.subs);
    } catch {
      toast("Could not read that file — expected a JSON backup or review file for this app.", "error");
    }
  };

  const runSteamImport = () => {
    try {
      const data = JSON.parse(steamText);
      const list = data?.response?.games;
      if (!Array.isArray(list)) throw new Error("bad shape");
      const items = steamToReview(list);
      if (items.length === 0) throw new Error("no games");
      onReviewImport(items);
    } catch {
      toast("Invalid Steam JSON. Paste the full response from the GetOwnedGames API URL.", "error");
    }
  };

  const btn = "w-full text-left px-4 py-3 rounded-xl border border-line bg-card hover:border-wood/60 hover:bg-cream transition-colors";

  return (
    <Modal onClose={onClose} wide>
      <div className="p-5 sm:p-6">
        <h2 className="font-display text-2xl font-semibold text-ink mb-1">Sync & Backup</h2>
        <p className="text-sm text-fade mb-4">
          Set up cloud sync to share your library between phone and computer. Or export a JSON backup at any time.
        </p>

        <CloudSyncPanel
          games={games}
          subs={subs}
          syncState={syncState}
          setSyncState={setSyncState}
          onPulled={onPulled}
          onConflict={onConflict}
          onSynced={onSynced}
          toast={toast}
        />

        <div className="grid sm:grid-cols-2 gap-3">
          <button onClick={exportJSON} className={btn}>
            <div className="font-semibold text-ink text-sm">Export JSON</div>
            <div className="text-xs text-fade mt-0.5">Full backup with subscriptions — re-importable</div>
          </button>
          <button onClick={exportCSV} className={btn}>
            <div className="font-semibold text-ink text-sm">Export CSV</div>
            <div className="text-xs text-fade mt-0.5">For spreadsheets</div>
          </button>
          <button onClick={() => fileRef.current?.click()} className={btn}>
            <div className="font-semibold text-ink text-sm">Import JSON</div>
            <div className="text-xs text-fade mt-0.5">Restore a backup, or load a review file</div>
          </button>
          <button onClick={() => { setSteamOpen((v) => !v); setBulkOpen(false); }} className={btn}>
            <div className="font-semibold text-ink text-sm">Import from Steam</div>
            <div className="text-xs text-fade mt-0.5">Paste GetOwnedGames JSON</div>
          </button>
          <button onClick={() => { setBulkOpen((v) => !v); setSteamOpen(false); }} className={`${btn} sm:col-span-2 ${bulkOpen ? "border-wood/60" : ""}`}>
            <div className="font-semibold text-ink text-sm">Bulk Paste Import — PlayStation / Epic / GOG / Nintendo / Prime</div>
            <div className="text-xs text-fade mt-0.5">Copy your library page from the store website, paste it here, done</div>
          </button>
        </div>
        <input ref={fileRef} type="file" accept=".json,application/json" onChange={handleFile} className="hidden" />

        {bulkOpen && <BulkPastePanel games={games} onImport={onImportParsed} toast={toast} />}

        {steamOpen && (
          <div className="mt-4 anim-rise">
            <p className="text-xs text-fade mb-2 leading-relaxed">
              1. Get a free API key at <span className="font-mono text-ink">steamcommunity.com/dev/apikey</span> · 2. Set your Steam profile to public · 3. Open{" "}
              <span className="font-mono text-ink break-all">
                https://api.steampowered.com/IPlayerService/GetOwnedGames/v0001/?key=KEY&steamid=ID&include_appinfo=1&format=json
              </span>{" "}
              in your browser · 4. Copy the whole JSON response and paste it below.
            </p>
            <textarea
              value={steamText}
              onChange={(e) => setSteamText(e.target.value)}
              rows={5}
              placeholder='{"response":{"game_count":123,"games":[...]}}'
              className="w-full bg-cream border border-line rounded-lg px-3 py-2 text-ink text-xs font-mono focus:outline-none focus:border-wood"
            />
            <button
              onClick={runSteamImport}
              disabled={!steamText.trim()}
              className="mt-2 px-4 py-2 rounded-lg text-sm font-semibold bg-wood hover:bg-wood-dark disabled:opacity-40 disabled:cursor-not-allowed text-cream transition-colors"
            >
              Check &amp; Review
            </button>
          </div>
        )}

        <p className="mt-5 text-xs text-faint leading-relaxed">
          PlayStation, Epic, GOG, Prime and Nintendo have no public library APIs — use Bulk Paste Import above to bring them in from their account pages.
          A review file from a store sweep goes in through Import JSON and opens the "how did you get it" form.
        </p>

        <div className="mt-4 flex justify-end">
          <button onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-semibold text-fade hover:bg-line/50 hover:text-ink transition-colors">
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Review imported games                                                */
/* ------------------------------------------------------------------ */

function SourceChip({ source, active, onClick }) {
  const sub = SUB_SOURCES.includes(source);
  const on = sub ? "bg-honey text-cream border-honey" : "bg-wood text-cream border-wood";
  const off = sub
    ? "bg-cream text-honey border-honey/35 hover:bg-honey/10"
    : "bg-cream text-fade border-line hover:border-wood/50 hover:text-ink";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`text-xs font-semibold px-2.5 py-1 rounded-full border transition-colors whitespace-nowrap ${active ? on : off}`}
    >
      {SOURCES[source]?.label ?? source}
    </button>
  );
}

// Memoised: a Steam sweep can queue a thousand rows, and one tap should only
// re-render the row it changed.
const ReviewRow = memo(function ReviewRow({ item, skipped, selected, match, onPick, onSelect, onSkip, onStatus }) {
  const options = sourcesForPlatform(item.platform, null);
  const owned = match?.owned;
  const meta = [
    owned ? `In your library as ${SOURCES[owned.source]?.label ?? owned.source}, ${STATUSES[owned.status]?.label ?? owned.status}` : null,
    item.reason || null,
    item.hoursPlayed ? `${item.hoursPlayed} h played` : null,
  ].filter(Boolean);
  return (
    <div className={`flex items-start gap-3 px-3 py-2.5 ${selected ? "bg-wood/5" : ""}`}>
      <input
        type="checkbox"
        checked={selected}
        onChange={() => onSelect(item.id)}
        aria-label={`Select ${item.title}`}
        className="accent-[#7a5230] w-4 h-4 mt-1 shrink-0"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <div className={`flex flex-wrap items-center gap-1.5 min-w-0 ${skipped ? "opacity-50" : ""}`}>
            <span className={`text-sm font-medium text-ink ${skipped ? "line-through decoration-faint" : ""}`}>{item.title}</span>
            <PlatformBadge platform={item.platform} />
            {match?.elsewhere.length > 0 && (
              <span className="text-[10px] text-faint uppercase tracking-wider">also on {match.elsewhere.join(", ")}</span>
            )}
            {item.picked && !skipped && <span className="text-sage text-xs font-bold" title="You checked this">✓</span>}
          </div>
          <select
            value={item.status ?? owned?.status ?? "backlog"}
            onChange={(e) => onStatus(item.id, e.target.value)}
            aria-label={`Status of ${item.title}`}
            className={`ml-auto shrink-0 text-xs font-semibold bg-cream border border-line rounded-full pl-2 pr-1 py-1 text-fade focus:outline-none focus:border-wood ${skipped ? "opacity-50" : ""}`}
          >
            {Object.entries(STATUSES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <button
            type="button"
            onClick={() => onSkip(item.id, !skipped)}
            className={`shrink-0 text-xs font-semibold px-2.5 py-1 rounded-full border transition-colors ${
              skipped ? "border-sage/40 text-sage hover:bg-sage/10" : "border-line text-fade hover:border-clay/40 hover:text-clay"
            }`}
          >
            {owned ? (skipped ? "Update" : "Leave as is") : skipped ? "Keep" : "Skip"}
          </button>
        </div>
        <div className={skipped ? "opacity-50" : ""}>
          {meta.length > 0 && <div className="text-xs text-fade mt-0.5">{meta.join(" · ")}</div>}
          <div className="flex flex-wrap gap-1 mt-1.5">
            {options.map((s) => (
              <SourceChip key={s} source={s} active={item.source === s} onClick={() => onPick(item.id, s)} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
});

function ReviewModal({ queue, games, onUpdate, onFinish, onClose }) {
  const [selected, setSelected] = useState(() => new Set());
  const [done, setDone] = useState("");
  const [find, setFind] = useState("");
  const [platform, setPlatform] = useState(null);
  const matches = useMemo(() => matchReview(queue, games), [queue, games]);
  const [open, setOpen] = useState(() => ({
    check: true,
    sure: !queue.some((i) => !i.sure && !matches.get(i.id)?.owned),
    owned: false,
  }));

  const isSkipped = (i) => i.skip ?? !!matches.get(i.id)?.owned;
  const platforms = PLATFORMS.filter((p) => queue.some((i) => i.platform === p));

  const visible = useMemo(() => {
    const q = norm(find);
    return queue.filter((i) => (!platform || i.platform === platform) && (!q || norm(i.title).includes(q)));
  }, [queue, find, platform]);

  const groups = [
    { id: "check", title: "Please check how you got these", items: visible.filter((i) => !matches.get(i.id)?.owned && !i.sure) },
    { id: "sure", title: "These look right", items: visible.filter((i) => !matches.get(i.id)?.owned && i.sure) },
    { id: "owned", title: "Already in your library — left as they are unless you change them", items: visible.filter((i) => matches.get(i.id)?.owned) },
  ];

  const pick = useCallback((id, source) => onUpdate(new Set([id]), (i) => ({ ...i, source, picked: true, skip: false })), [onUpdate]);
  const skip = useCallback((id, value) => onUpdate(new Set([id]), (i) => ({ ...i, skip: value })), [onUpdate]);
  const setStatus = useCallback((id, status) => onUpdate(new Set([id]), (i) => ({ ...i, status, skip: false })), [onUpdate]);
  const toggle = useCallback((id) => {
    setSelected((sel) => {
      const next = new Set(sel);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const toggleGroup = (items) => {
    setSelected((sel) => {
      const all = items.every((i) => sel.has(i.id));
      const next = new Set(sel);
      for (const i of items) {
        if (all) next.delete(i.id);
        else next.add(i.id);
      }
      return next;
    });
  };

  // Selection may span platforms: offer every source any selected game can
  // have, and only set it on the games whose platform offers it.
  const selectedItems = queue.filter((i) => selected.has(i.id));
  const bulkSources = Object.keys(SOURCES).filter((s) => selectedItems.some((i) => sourcesForPlatform(i.platform, null).includes(s)));
  const applyBulk = (source) => {
    onUpdate(selected, (i) => (sourcesForPlatform(i.platform, null).includes(source) ? { ...i, source, picked: true, skip: false } : i));
    setSelected(new Set());
  };
  const skipBulk = (value) => {
    onUpdate(selected, (i) => ({ ...i, skip: value }));
    setSelected(new Set());
  };
  const statusBulk = (status) => {
    onUpdate(selected, (i) => ({ ...i, status, skip: false }));
    setSelected(new Set());
  };

  // The finish button acts on what the user is looking at: the ticked games,
  // else the platform / search filter, else everything. The rest stay queued.
  const scopeName = selected.size > 0 ? "Ticked" : platform ?? (norm(find) ? "Shown" : "");
  const scope = selected.size > 0 ? selectedItems : visible;
  const keep = scope.filter((i) => !isSkipped(i));
  const toUpdate = keep.filter((i) => matches.get(i.id)?.owned).length;
  const toAdd = keep.length - toUpdate;
  const unchecked = keep.filter((i) => !i.sure && !i.picked && !matches.get(i.id)?.owned).length;
  const finish = () => {
    setDone(onFinish(new Set(scope.map((i) => i.id))));
    setSelected(new Set());
    setPlatform(null);
    setFind("");
  };
  const gamesLabel = (k) => `${scopeName ? `${scopeName} ` : ""}Game${k === 1 ? "" : "s"}`;
  const field = "bg-cream border border-line rounded-lg px-3 py-2 text-ink text-sm focus:outline-none focus:border-wood";

  return (
    <Modal onClose={onClose} wide>
      <div className="px-4 sm:px-6 pt-5 sm:pt-6">
        <h2 className="font-display text-2xl font-semibold text-ink mb-1">How did you get these?</h2>
        <p className="text-sm text-fade leading-relaxed">
          {queue.length} imported game{queue.length === 1 ? "" : "s"}. Each one has a best guess picked already — the unsure ones are at the top.
          Tap how you got it and pick a status (new games start as Backlog), or tick several boxes on the left to set them all at once.
        </p>
      </div>

      <div className="sticky top-0 z-10 bg-cream/95 backdrop-blur-sm border-b border-line px-4 sm:px-6 py-3 mt-3 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a game…" className={`${field} flex-1 min-w-[10rem] py-1.5`} />
          {platforms.length > 1 && (
            <div className="flex flex-wrap gap-1">
              {[null, ...platforms].map((p) => (
                <button
                  key={p ?? "all"}
                  type="button"
                  onClick={() => setPlatform(p)}
                  className={`text-xs font-semibold px-2.5 py-1 rounded-full border transition-colors ${
                    platform === p ? "bg-wood text-cream border-wood" : "bg-cream text-fade border-line hover:text-ink"
                  }`}
                >
                  {p ?? "All"}
                </button>
              ))}
            </div>
          )}
        </div>
        {selected.size > 0 && (
          <div className="anim-rise flex flex-wrap items-center gap-1.5 bg-card border border-wood/30 rounded-xl px-3 py-2">
            <span className="text-xs font-bold text-ink mr-1">{selected.size} ticked — set to:</span>
            {bulkSources.map((s) => (
              <SourceChip key={s} source={s} active={false} onClick={() => applyBulk(s)} />
            ))}
            <span className="mx-1 h-4 w-px bg-line" />
            <select
              value=""
              onChange={(e) => e.target.value && statusBulk(e.target.value)}
              aria-label="Set the status of the ticked games"
              className="text-xs font-semibold bg-cream border border-line rounded-full pl-2 pr-1 py-1 text-fade focus:outline-none focus:border-wood"
            >
              <option value="">Status…</option>
              {Object.entries(STATUSES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
            <button type="button" onClick={() => skipBulk(true)} className="text-xs font-semibold px-2.5 py-1 rounded-full border border-line text-fade hover:text-clay hover:border-clay/40">
              Skip
            </button>
            <button type="button" onClick={() => skipBulk(false)} className="text-xs font-semibold px-2.5 py-1 rounded-full border border-line text-fade hover:text-sage hover:border-sage/40">
              Keep
            </button>
            <button type="button" onClick={() => setSelected(new Set())} className="text-xs font-semibold text-faint hover:text-ink ml-auto">
              Untick all
            </button>
          </div>
        )}
      </div>

      <div className="px-4 sm:px-6 py-4 space-y-4">
        {groups.map((g) => {
          if (g.items.length === 0) return null;
          const allTicked = g.items.every((i) => selected.has(i.id));
          return (
            <section key={g.id} className="border border-line rounded-xl overflow-hidden bg-cream">
              <div className="flex items-center gap-3 px-3 py-2 bg-card border-b border-line">
                <input
                  type="checkbox"
                  checked={allTicked}
                  onChange={() => toggleGroup(g.items)}
                  aria-label={`Tick all in "${g.title}"`}
                  className="accent-[#7a5230] w-4 h-4 shrink-0"
                />
                <button
                  type="button"
                  onClick={() => setOpen((o) => ({ ...o, [g.id]: !o[g.id] }))}
                  className="flex-1 flex items-center justify-between gap-2 text-left"
                >
                  <span className="text-sm font-semibold text-ink">
                    {g.title} <span className="font-mono text-faint font-normal">({g.items.length})</span>
                  </span>
                  <span className="text-faint text-xs">{open[g.id] ? "Hide" : "Show"}</span>
                </button>
              </div>
              {open[g.id] && (
                <div className="divide-y divide-line/60">
                  {g.items.map((i) => (
                    <ReviewRow
                      key={i.id}
                      item={i}
                      skipped={isSkipped(i)}
                      selected={selected.has(i.id)}
                      match={matches.get(i.id)}
                      onPick={pick}
                      onSelect={toggle}
                      onSkip={skip}
                      onStatus={setStatus}
                    />
                  ))}
                </div>
              )}
            </section>
          );
        })}
        {visible.length === 0 && <p className="text-sm text-fade text-center py-8">No games match.</p>}
      </div>

      <div className="sticky bottom-0 bg-cream/95 backdrop-blur-sm border-t border-line px-4 sm:px-6 py-3 rounded-b-2xl flex flex-wrap items-center justify-end gap-2">
        <span className="text-xs text-fade mr-auto">
          {done && !scopeName && <strong className="text-sage">{done} </strong>}
          {scopeName && scope.length < queue.length && (
            <>
              {selected.size > 0 ? "Only the ticked games" : platform ? `Only the ${platform} games` : "Only the games shown"} —{" "}
              {queue.length - scope.length === 1 ? "the other one stays" : `the other ${queue.length - scope.length} stay`} here for later.{" "}
            </>
          )}
          {unchecked > 0 && <>{unchecked} not checked yet — they'll be added with the guess shown.</>}
        </span>
        <button onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-semibold text-fade hover:bg-line/50 hover:text-ink transition-colors">
          Finish Later
        </button>
        <button onClick={finish} disabled={scope.length === 0} className="px-4 py-2 rounded-lg text-sm font-semibold bg-wood hover:bg-wood-dark disabled:opacity-40 text-cream transition-colors">
          {keep.length === 0
            ? "Done — Nothing to Add"
            : [toAdd > 0 && `Add ${toAdd} ${gamesLabel(toAdd)}`, toUpdate > 0 && `Update ${toUpdate}`].filter(Boolean).join(" · ")}
        </button>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Stats panel                                                          */
/* ------------------------------------------------------------------ */

function Bar({ label, count, max, color }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="w-20 shrink-0 text-fade truncate">{label}</span>
      <div className="flex-1 h-2.5 bg-line/50 rounded-full overflow-hidden">
        <div className="h-full rounded-full transition-all" style={{ width: max ? `${(count / max) * 100}%` : 0, backgroundColor: color }} />
      </div>
      <span className="w-7 shrink-0 text-right font-mono text-ink">{count}</span>
    </div>
  );
}

function StatsPanel({ games }) {
  const [open, setOpen] = useState(() => typeof window !== "undefined" && window.innerWidth >= 640);

  const stats = useMemo(() => {
    const byStatus = {};
    const byPlatform = {};
    let subDep = 0;
    let leaving = 0;
    for (const g of games) {
      byStatus[g.status] = (byStatus[g.status] || 0) + 1;
      byPlatform[g.platform] = (byPlatform[g.platform] || 0) + 1;
      if (isSubDependent(g)) subDep++;
      if (g.leavingSoon) leaving++;
    }
    const nonWishlist = games.filter((g) => g.status !== "wishlist").length;
    const completed = byStatus.completed || 0;
    return { byStatus, byPlatform, subDep, leaving, total: games.length, rate: nonWishlist ? Math.round((completed / nonWishlist) * 100) : 0 };
  }, [games]);

  const statusColors = { wishlist: "#56708a", backlog: "#a8957a", playing: "#3e6e64", completed: "#58743d", dropped: "#a8442f", on_hold: "#9c6b1f" };
  const maxStatus = Math.max(0, ...Object.values(stats.byStatus));
  const maxPlatform = Math.max(0, ...Object.values(stats.byPlatform));

  return (
    <section className="bg-cream/80 border border-line rounded-2xl overflow-hidden shadow-sm shadow-wood-dark/5">
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-card transition-colors"
      >
        <span className="font-display font-semibold text-base text-ink">Stats</span>
        <span className="flex items-center gap-3 text-xs text-fade">
          <span className="font-mono text-ink">{stats.total} games</span>
          {stats.subDep > 0 && <span className="text-honey">{stats.subDep} at sub risk</span>}
          {stats.leaving > 0 && <span className="text-clay">{stats.leaving} leaving soon</span>}
          <span className="text-faint">{open ? "▲" : "▼"}</span>
        </span>
      </button>
      {open && (
        <div className="px-4 pb-4 grid sm:grid-cols-2 gap-x-8 gap-y-4 anim-rise">
          <div className="space-y-1.5">
            <h3 className="text-xs font-bold text-faint uppercase tracking-wider mb-2">By Status</h3>
            {Object.entries(STATUSES).map(([k, v]) => (
              <Bar key={k} label={v.label} count={stats.byStatus[k] || 0} max={maxStatus} color={statusColors[k]} />
            ))}
          </div>
          <div className="space-y-1.5">
            <h3 className="text-xs font-bold text-faint uppercase tracking-wider mb-2">By Platform</h3>
            {PLATFORMS.filter((p) => stats.byPlatform[p]).map((p) => (
              <Bar key={p} label={p} count={stats.byPlatform[p]} max={maxPlatform} color={PLATFORM_COLORS[p]} />
            ))}
          </div>
          <div className="sm:col-span-2 flex flex-wrap gap-x-6 gap-y-1 text-sm border-t border-line pt-3">
            <span className="text-honey">{stats.subDep} games lost if subscriptions lapse</span>
            <span className="text-clay">{stats.leaving} flagged as leaving soon</span>
            <span className="text-sage">{stats.rate}% completion rate</span>
          </div>
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Filter bar                                                           */
/* ------------------------------------------------------------------ */

function ChipGroup({ label, options, selected, onToggle, render }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-xs font-bold text-faint uppercase tracking-wider mr-1">{label}</span>
      {options.map((opt) => {
        const active = selected.includes(opt);
        return (
          <button
            key={opt}
            onClick={() => onToggle(opt)}
            className={`text-xs font-semibold px-2.5 py-1 rounded-full border transition-colors ${
              active
                ? "bg-wood border-wood-dark text-cream"
                : "bg-cream border-line text-fade hover:border-wood/50 hover:text-ink"
            }`}
          >
            {render ? render(opt) : opt}
          </button>
        );
      })}
    </div>
  );
}

function FilterBar({ filters, setFilters }) {
  const toggle = (key) => (val) =>
    setFilters((f) => ({
      ...f,
      [key]: f[key].includes(val) ? f[key].filter((x) => x !== val) : [...f[key], val],
    }));

  const activeCount =
    filters.platforms.length + filters.sources.length + filters.statuses.length + (filters.subRisk ? 1 : 0) + (filters.leavingSoon ? 1 : 0);

  const toggleBtn = (active) =>
    `text-xs font-semibold px-2.5 py-1 rounded-full border transition-colors ${
      active ? "bg-honey border-honey text-cream" : "bg-cream border-line text-fade hover:border-wood/50 hover:text-ink"
    }`;

  return (
    <div className="bg-cream/80 border border-line rounded-2xl px-4 py-3 space-y-2.5 shadow-sm shadow-wood-dark/5">
      <ChipGroup label="Platform" options={PLATFORMS} selected={filters.platforms} onToggle={toggle("platforms")} />
      <ChipGroup
        label="Source"
        options={Object.keys(SOURCES)}
        selected={filters.sources}
        onToggle={toggle("sources")}
        render={(s) => SOURCES[s].label}
      />
      <ChipGroup
        label="Status"
        options={Object.keys(STATUSES)}
        selected={filters.statuses}
        onToggle={toggle("statuses")}
        render={(s) => STATUSES[s].label}
      />
      <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-line">
        <button onClick={() => setFilters((f) => ({ ...f, subRisk: !f.subRisk }))} className={toggleBtn(filters.subRisk)}>
          ⚠ Subscription Risk
        </button>
        <button onClick={() => setFilters((f) => ({ ...f, leavingSoon: !f.leavingSoon }))} className={toggleBtn(filters.leavingSoon)}>
          ⏳ Leaving Soon
        </button>
        {activeCount > 0 && (
          <span className="ml-auto flex items-center gap-2">
            <span className="text-xs font-mono text-wood bg-wood/10 border border-wood/30 px-2 py-0.5 rounded-full">
              {activeCount} active
            </span>
            <button
              onClick={() => setFilters({ platforms: [], sources: [], statuses: [], subRisk: false, leavingSoon: false })}
              className="text-xs font-semibold text-fade hover:text-ink underline underline-offset-2"
            >
              Clear All
            </button>
          </span>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Subscriptions                                                        */
/* ------------------------------------------------------------------ */

function SubscriptionCard({ sub, onEdit, onRenew }) {
  const days = daysBetween(sub.endDate);
  let tone, label;
  if (days < 0) {
    tone = "expired";
    label = `Expired ${-days} day${-days === 1 ? "" : "s"} ago`;
  } else if (days === 0) {
    tone = "danger";
    label = "Expires today";
  } else if (days <= 7) {
    tone = "danger";
    label = `${days} day${days === 1 ? "" : "s"} left`;
  } else if (days <= 30) {
    tone = "warn";
    label = `${days} days left`;
  } else {
    tone = "ok";
    label = `${days} days left`;
  }

  const toneClasses = {
    ok: "border-sage/40 bg-sage/5",
    warn: "border-honey/40 bg-honey/5",
    danger: "border-clay/50 bg-clay/5",
    expired: "border-clay/60 bg-clay/10",
  };
  const toneText = {
    ok: "text-sage",
    warn: "text-honey",
    danger: "text-clay",
    expired: "text-clay",
  };

  return (
    <div className={`rounded-xl border-2 px-4 py-3 ${toneClasses[tone]}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-display text-base font-semibold text-ink truncate">{sub.name}</div>
          <div className="text-xs text-fade font-mono mt-0.5">Renews {sub.endDate}</div>
          {sub.notes && <div className="text-xs text-faint mt-1 italic truncate" title={sub.notes}>{sub.notes}</div>}
        </div>
        <div className={`text-sm font-bold whitespace-nowrap ${toneText[tone]}`}>{label}</div>
      </div>
      <div className="flex flex-wrap gap-1.5 mt-3 pt-3 border-t border-line/60">
        <QuickActionButton tone="wood" onClick={() => onRenew(sub, 1)}>+1 mo</QuickActionButton>
        <QuickActionButton tone="wood" onClick={() => onRenew(sub, 3)}>+3 mo</QuickActionButton>
        <QuickActionButton tone="wood" onClick={() => onRenew(sub, 12)}>+1 yr</QuickActionButton>
        <button onClick={() => onEdit(sub)} className="ml-auto text-xs font-semibold text-fade hover:text-ink underline underline-offset-2">
          Edit
        </button>
      </div>
    </div>
  );
}

function SubscriptionsPanel({ subs, onAdd, onEdit, onRenew }) {
  const [open, setOpen] = useState(true);
  const expiringCount = subs.filter((s) => daysBetween(s.endDate) <= 7).length;

  return (
    <section className="bg-cream/80 border border-line rounded-2xl overflow-hidden shadow-sm shadow-wood-dark/5">
      <div className="w-full flex items-center justify-between px-4 py-3 gap-3">
        <button onClick={() => setOpen((v) => !v)} className="flex items-center gap-3 text-left hover:opacity-80">
          <span className="font-display font-semibold text-base text-ink">Subscriptions</span>
          <span className="text-xs text-fade font-mono">{subs.length} tracked</span>
          {expiringCount > 0 && (
            <span className="text-xs font-semibold text-clay bg-clay/10 border border-clay/30 px-2 py-0.5 rounded-full">
              {expiringCount} expiring soon
            </span>
          )}
        </button>
        <div className="flex items-center gap-2">
          <button
            onClick={onAdd}
            className="text-xs font-semibold px-3 py-1.5 rounded-full bg-wood hover:bg-wood-dark text-cream transition-colors"
          >
            + Add
          </button>
          <button onClick={() => setOpen((v) => !v)} className="text-faint text-xs px-1">{open ? "▲" : "▼"}</button>
        </div>
      </div>
      {open && (
        <div className="px-4 pb-4 anim-rise">
          {subs.length === 0 ? (
            <p className="text-sm text-faint italic py-4 text-center">
              No subscriptions tracked yet. Add PS Plus, Prime Gaming, Xbox Game Pass, etc. to see countdown timers.
            </p>
          ) : (
            <div className="grid sm:grid-cols-2 gap-2.5">
              {subs.map((s) => (
                <SubscriptionCard key={s.id} sub={s} onEdit={onEdit} onRenew={onRenew} />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function SubscriptionModal({ sub, onSave, onDelete, onClose }) {
  const editing = !!sub;
  const [name, setName] = useState(sub?.name ?? "");
  const [endDate, setEndDate] = useState(sub?.endDate ?? todayISO());
  const [notes, setNotes] = useState(sub?.notes ?? "");
  const [error, setError] = useState("");

  const submit = (e) => {
    e.preventDefault();
    if (!name.trim()) { setError("Name is required."); return; }
    if (!endDate) { setError("End date is required."); return; }
    onSave({
      id: sub?.id ?? crypto.randomUUID(),
      name: name.trim(),
      endDate,
      notes: notes.trim(),
    });
  };

  const field = "w-full bg-cream border border-line rounded-lg px-3 py-2 text-ink text-sm focus:outline-none focus:border-wood focus:ring-1 focus:ring-wood/40";
  const label = "block text-xs font-bold text-fade uppercase tracking-wider mb-1.5";

  return (
    <Modal onClose={onClose}>
      <form onSubmit={submit} className="p-5 sm:p-6">
        <h2 className="font-display text-2xl font-semibold text-ink mb-5">
          {editing ? "Edit Subscription" : "Add Subscription"}
        </h2>
        <div className="space-y-4">
          <div>
            <label className={label}>Name *</label>
            <input value={name} onChange={(e) => setName(e.target.value)} className={field} placeholder="e.g. PS Plus Extra, Prime Gaming, Game Pass Ultimate" autoFocus />
          </div>
          <div>
            <label className={label}>Ends on *</label>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={field} />
            <p className="text-xs text-faint mt-1">When you renew, click the +1mo / +3mo / +1yr buttons on the card.</p>
          </div>
          <div>
            <label className={label}>Notes</label>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className={field} placeholder="e.g. Annual plan, auto-renew off, paid $79.99" />
          </div>
        </div>
        {error && <p className="mt-3 text-sm text-clay">{error}</p>}
        <div className="mt-6 flex justify-between gap-2">
          {editing && (
            <button type="button" onClick={() => onDelete(sub)} className="px-4 py-2 rounded-lg text-sm font-semibold text-clay hover:bg-clay/10 transition-colors">
              Delete
            </button>
          )}
          <div className="flex gap-2 ml-auto">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-semibold text-fade hover:bg-line/50 hover:text-ink transition-colors">
              Cancel
            </button>
            <button type="submit" className="px-4 py-2 rounded-lg text-sm font-semibold bg-wood hover:bg-wood-dark text-cream transition-colors">
              {editing ? "Save" : "Add"}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Table / cards                                                        */
/* ------------------------------------------------------------------ */

const COLUMNS = [
  { key: "title", label: "Title" },
  { key: "platform", label: "Platform" },
  { key: "source", label: "Source" },
  { key: "status", label: "Status" },
  { key: "rating", label: "Rating" },
  { key: "hoursPlayed", label: "Hours" },
  { key: "dateAdded", label: "Added" },
];

// Phones get the cards instead of the table, so sorting there is a dropdown
const MOBILE_SORTS = [
  { key: "dateAdded", dir: "desc", label: "Recently added" },
  { key: "dateAdded", dir: "asc", label: "Oldest added" },
  { key: "title", dir: "asc", label: "Title A–Z" },
  { key: "title", dir: "desc", label: "Title Z–A" },
  { key: "rating", dir: "desc", label: "Highest rated" },
  { key: "hoursPlayed", dir: "desc", label: "Most played" },
  { key: "platform", dir: "asc", label: "Platform" },
  { key: "status", dir: "asc", label: "Status" },
];

function GameTable({ games, sort, setSort, onEdit, onDelete, duplicatesMap }) {
  const header = (col) => {
    const active = sort.key === col.key;
    return (
      <th key={col.key} className="px-3 py-2.5 text-left">
        <button
          onClick={() => setSort((s) => (s.key === col.key ? { key: col.key, dir: s.dir === "asc" ? "desc" : "asc" } : { key: col.key, dir: "asc" }))}
          className={`text-xs font-bold uppercase tracking-wider transition-colors ${active ? "text-wood" : "text-faint hover:text-fade"}`}
        >
          {col.label} {active ? (sort.dir === "asc" ? "↑" : "↓") : ""}
        </button>
      </th>
    );
  };

  return (
    <>
      {/* Desktop table */}
      <div className="hidden sm:block bg-cream/80 border border-line rounded-2xl overflow-hidden shadow-sm shadow-wood-dark/5">
        <table className="w-full text-sm">
          <thead className="border-b border-line bg-card/70">
            <tr>
              {COLUMNS.map(header)}
              <th className="px-3 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {games.map((g) => {
              const sub = isSubDependent(g);
              return (
                <tr
                  key={g.id}
                  className={`border-b border-line/60 last:border-0 hover:bg-card transition-colors ${
                    g.status === "completed" ? "opacity-60" : ""
                  } ${sub ? "border-l-4 border-l-honey" : "border-l-4 border-l-transparent"}`}
                >
                  <td className="px-3 py-2.5 max-w-[280px]">
                    <button onClick={() => onEdit(g)} className="text-ink font-medium hover:text-wood transition-colors text-left truncate block max-w-full" title={g.title}>
                      {g.title}
                    </button>
                    {duplicatesMap?.get(g.id)?.length > 0 && (
                      <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                        <span className="text-[10px] text-faint uppercase tracking-wider">also on</span>
                        {duplicatesMap.get(g.id).map((d) => (
                          <span key={d.id} className="scale-90 origin-left"><PlatformBadge platform={d.platform} /></span>
                        ))}
                      </div>
                    )}
                    {g.notes && <div className="text-xs text-faint truncate" title={g.notes}>{g.notes}</div>}
                  </td>
                  <td className="px-3 py-2.5"><PlatformBadge platform={g.platform} /></td>
                  <td className="px-3 py-2.5"><SourceBadge source={g.source} leavingSoon={g.leavingSoon} /></td>
                  <td className="px-3 py-2.5"><StatusBadge status={g.status} /></td>
                  <td className="px-3 py-2.5 font-mono text-ink">{g.rating ?? <span className="text-faint">—</span>}</td>
                  <td className="px-3 py-2.5 font-mono text-ink">{g.hoursPlayed ?? <span className="text-faint">—</span>}</td>
                  <td className="px-3 py-2.5 font-mono text-xs text-fade">{g.dateAdded}</td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap">
                    <IconButton onClick={() => onEdit(g)} title="Edit">✎</IconButton>
                    <IconButton onClick={() => onDelete(g)} title="Delete" danger>✕</IconButton>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <div className="sm:hidden space-y-2.5">
        <label className="flex items-center justify-end gap-2 text-xs text-fade">
          Sort
          <select
            value={`${sort.key}:${sort.dir}`}
            onChange={(e) => {
              const [key, dir] = e.target.value.split(":");
              setSort({ key, dir });
            }}
            className="bg-cream border border-line rounded-lg px-2.5 py-1.5 text-sm text-ink focus:outline-none focus:border-wood"
          >
            {/* Keep a column sort picked on desktop selectable after resizing */}
            {!MOBILE_SORTS.some((s) => s.key === sort.key && s.dir === sort.dir) && (
              <option value={`${sort.key}:${sort.dir}`}>
                {COLUMNS.find((c) => c.key === sort.key)?.label ?? sort.key} {sort.dir === "asc" ? "↑" : "↓"}
              </option>
            )}
            {MOBILE_SORTS.map((s) => (
              <option key={`${s.key}:${s.dir}`} value={`${s.key}:${s.dir}`}>{s.label}</option>
            ))}
          </select>
        </label>
        {games.map((g) => {
          const sub = isSubDependent(g);
          return (
            <div
              key={g.id}
              className={`bg-cream/80 border border-line rounded-xl p-3.5 ${sub ? "border-l-4 border-l-honey" : ""} ${
                g.status === "completed" ? "opacity-60" : ""
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <button onClick={() => onEdit(g)} className="text-ink font-medium text-left leading-snug">
                  {g.title}
                </button>
                <div className="flex shrink-0">
                  <IconButton onClick={() => onEdit(g)} title="Edit">✎</IconButton>
                  <IconButton onClick={() => onDelete(g)} title="Delete" danger>✕</IconButton>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 mt-2">
                <PlatformBadge platform={g.platform} />
                <SourceBadge source={g.source} leavingSoon={g.leavingSoon} />
                <StatusBadge status={g.status} />
              </div>
              {(g.rating !== undefined || g.hoursPlayed !== undefined) && (
                <div className="flex gap-3 mt-2 text-xs font-mono text-fade">
                  {g.rating !== undefined && <span>Rating <span className="text-ink">{g.rating}</span>/10</span>}
                  {g.hoursPlayed !== undefined && <span><span className="text-ink">{g.hoursPlayed}</span> h played</span>}
                </div>
              )}
              {g.notes && <div className="text-xs text-faint truncate mt-1" title={g.notes}>{g.notes}</div>}
              {duplicatesMap?.get(g.id)?.length > 0 && (
                <div className="flex items-center gap-1 mt-2 flex-wrap">
                  <span className="text-[10px] text-faint uppercase tracking-wider">also on</span>
                  {duplicatesMap.get(g.id).map((d) => (
                    <span key={d.id} className="scale-90 origin-left"><PlatformBadge platform={d.platform} /></span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

function QuickRow({ g, children }) {
  return (
    <div
      className={`flex flex-wrap items-center gap-2 bg-cream/80 border border-line rounded-xl px-3.5 py-2.5 shadow-sm shadow-wood-dark/5 ${
        isSubDependent(g) ? "border-l-4 border-l-honey" : ""
      }`}
    >
      <span className="text-sm font-medium text-ink mr-1">{g.title}</span>
      <PlatformBadge platform={g.platform} />
      <SourceBadge source={g.source} leavingSoon={g.leavingSoon} />
      <StatusBadge status={g.status} />
      <span className="ml-auto flex flex-wrap gap-1.5">{children}</span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Yearly Recap                                                         */
/* ------------------------------------------------------------------ */

function YearlyRecapModal({ games, onClose, onEditGame }) {
  const years = useMemo(() => {
    const set = new Set();
    for (const g of games) {
      if (g.dateAdded) set.add(g.dateAdded.slice(0, 4));
      if (g.completedDate) set.add(g.completedDate.slice(0, 4));
    }
    set.add(new Date().getFullYear().toString());
    return [...set].sort().reverse();
  }, [games]);

  const [year, setYear] = useState(years[0]);

  const recap = useMemo(() => {
    const added = games.filter((g) => g.dateAdded?.startsWith(year));
    const completed = games.filter((g) => g.completedDate?.startsWith(year));

    const byPlatformAdded = {};
    for (const g of added) byPlatformAdded[g.platform] = (byPlatformAdded[g.platform] || 0) + 1;
    const topPlatformEntry = Object.entries(byPlatformAdded).sort((a, b) => b[1] - a[1])[0];

    const ratedCompleted = completed.filter((g) => typeof g.rating === "number");
    const avgRating = ratedCompleted.length
      ? (ratedCompleted.reduce((s, g) => s + g.rating, 0) / ratedCompleted.length).toFixed(1)
      : null;

    const topRated = [...completed]
      .filter((g) => typeof g.rating === "number")
      .sort((a, b) => b.rating - a.rating)
      .slice(0, 3);

    const currentlyPlaying = games.filter((g) => g.status === "playing");

    const oldestBacklog = [...games]
      .filter((g) => g.status === "backlog" && g.dateAdded)
      .sort((a, b) => a.dateAdded.localeCompare(b.dateAdded))[0];

    return { added, completed, topPlatform: topPlatformEntry, avgRating, topRated, currentlyPlaying, oldestBacklog };
  }, [games, year]);

  const Stat = ({ value, label, tone = "ink" }) => {
    const toneCls = {
      ink: "text-ink",
      sage: "text-sage",
      wood: "text-wood",
      honey: "text-honey",
      clay: "text-clay",
    };
    return (
      <div className="bg-card border border-line rounded-xl px-4 py-3">
        <div className={`font-display text-3xl font-bold leading-none ${toneCls[tone]}`}>{value}</div>
        <div className="text-xs text-fade mt-1.5 uppercase tracking-wider font-semibold">{label}</div>
      </div>
    );
  };

  const linkBtn = "text-left text-sm text-ink hover:text-wood font-medium";

  return (
    <Modal onClose={onClose} wide>
      <div className="p-5 sm:p-7">
        <div className="flex items-end justify-between gap-3 mb-5">
          <div>
            <p className="text-xs text-fade uppercase tracking-[0.2em] font-bold mb-1">Year in Review</p>
            <h2 className="font-display text-3xl sm:text-4xl font-semibold text-ink leading-tight">
              <span className="italic text-wood">{year}</span>
            </h2>
          </div>
          <select
            value={year}
            onChange={(e) => setYear(e.target.value)}
            className="bg-cream border border-line rounded-lg px-3 py-1.5 text-sm font-mono text-ink focus:outline-none focus:border-wood"
          >
            {years.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-5">
          <Stat value={recap.completed.length} label="Completed" tone="sage" />
          <Stat value={recap.added.length} label="Added" tone="wood" />
          <Stat value={recap.currentlyPlaying.length} label="Playing now" tone="ink" />
          <Stat value={recap.avgRating ?? "—"} label="Avg rating" tone="honey" />
        </div>

        <div className="space-y-4">
          {recap.topPlatform && (
            <div className="bg-card border border-line rounded-xl px-4 py-3 flex items-center gap-3">
              <PlatformBadge platform={recap.topPlatform[0]} />
              <div>
                <div className="text-sm text-ink"><strong>{recap.topPlatform[0]}</strong> was your most-added platform</div>
                <div className="text-xs text-fade">{recap.topPlatform[1]} games added in {year}</div>
              </div>
            </div>
          )}

          {recap.topRated.length > 0 && (
            <div>
              <h3 className="text-xs font-bold text-faint uppercase tracking-wider mb-2">Top rated completions</h3>
              <div className="space-y-1.5">
                {recap.topRated.map((g) => (
                  <div key={g.id} className="flex items-center gap-2 bg-card border border-line rounded-lg px-3 py-2">
                    <span className="font-display text-lg font-bold text-honey w-9 tabular-nums">{g.rating}</span>
                    <button onClick={() => { onEditGame(g); onClose(); }} className={linkBtn + " flex-1 truncate"}>{g.title}</button>
                    <PlatformBadge platform={g.platform} />
                  </div>
                ))}
              </div>
            </div>
          )}

          {recap.oldestBacklog && (
            <div className="bg-clay/5 border border-clay/30 rounded-xl px-4 py-3">
              <div className="text-xs font-bold text-clay uppercase tracking-wider mb-1">Longest in backlog</div>
              <button onClick={() => { onEditGame(recap.oldestBacklog); onClose(); }} className={linkBtn}>
                {recap.oldestBacklog.title}
              </button>
              <div className="text-xs text-fade font-mono mt-0.5">Added {recap.oldestBacklog.dateAdded} · still untouched</div>
            </div>
          )}

          {recap.added.length === 0 && recap.completed.length === 0 && (
            <p className="text-sm text-faint italic text-center py-6">No activity tracked for {year}.</p>
          )}
        </div>

        <div className="mt-6 flex justify-end">
          <button onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-semibold text-fade hover:bg-line/50 hover:text-ink transition-colors">
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Main App                                                             */
/* ------------------------------------------------------------------ */

const TABS = [
  { id: "all", label: "All" },
  { id: "psplus", label: "PS Plus" },
  { id: "prime", label: "Prime Catalog" },
  { id: "wishlist", label: "Wishlist" },
  { id: "leaving", label: "Leaving Soon" },
];

export default function App() {
  const [games, setGames] = useState(null); // null = not loaded yet
  const [subs, setSubs] = useState([]);
  // Imported games waiting for the user to confirm how each was acquired.
  // Kept on this device only; they reach the cloud once added to the library.
  const [reviewQueue, setReviewQueue] = useState([]);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState("all");
  const [filters, setFilters] = useState({ platforms: [], sources: [], statuses: [], subRisk: false, leavingSoon: false });
  const [sort, setSort] = useState({ key: "dateAdded", dir: "desc" });
  const [modal, setModal] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [syncState, setSyncState] = useState({ state: sync.isConfigured() ? "ok" : "off", at: sync.getLastSync() });
  const searchRef = useRef(null);
  // JSON of the library as the cloud last had it: auto-push skips states equal to it,
  // so opening the app or applying a pull doesn't write an identical gist revision.
  const syncedRef = useRef(null);
  const initialPullDoneRef = useRef(false);
  const pendingConflictRef = useRef(null);
  // Auto-push waits for the startup pull, so it can't race it into a false conflict
  const [pullSettled, setPullSettled] = useState(false);

  const toast = useCallback((msg, type = "info") => {
    const id = crypto.randomUUID();
    setToasts((t) => [...t, { id, msg, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);

  /* ---- load / persist ---- */
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw === null) {
        setGames(SAMPLE_DATA);
      } else {
        const parsed = JSON.parse(raw);
        setGames(Array.isArray(parsed) ? parsed : SAMPLE_DATA);
      }
    } catch {
      setGames(SAMPLE_DATA);
      toast("Could not load saved library — starting with sample data.", "error");
    }
    try {
      const raw = localStorage.getItem(SUBS_KEY);
      if (raw === null) {
        setSubs(SAMPLE_SUBS);
      } else {
        const parsed = JSON.parse(raw);
        setSubs(Array.isArray(parsed) ? parsed.map(sanitizeSub).filter(Boolean) : []);
      }
    } catch {
      setSubs([]);
    }
    try {
      const parsed = JSON.parse(localStorage.getItem(REVIEW_KEY) ?? "[]");
      setReviewQueue(Array.isArray(parsed) ? parsed.map(sanitizeReviewItem).filter(Boolean) : []);
    } catch {
      setReviewQueue([]);
    }
  }, [toast]);

  useEffect(() => {
    try {
      localStorage.setItem(REVIEW_KEY, JSON.stringify(reviewQueue));
    } catch {
      /* ignore */
    }
  }, [reviewQueue]);

  useEffect(() => {
    try {
      localStorage.setItem(SUBS_KEY, JSON.stringify(subs));
    } catch {
      /* ignore */
    }
  }, [subs]);

  useEffect(() => {
    if (games === null) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(games));
    } catch {
      toast("Failed to save your library (storage full or blocked).", "error");
    }
  }, [games, toast]);

  const markSynced = useCallback((gs, ss) => {
    syncedRef.current = JSON.stringify([gs, ss]);
  }, []);

  const handlePulled = useCallback((data) => {
    const remoteSubs = data.subscriptions.map(sanitizeSub).filter(Boolean);
    syncedRef.current = JSON.stringify([data.games, remoteSubs]);
    setGames(data.games);
    setSubs(remoteSubs);
  }, []);

  // Initial pull on load (if sync configured)
  useEffect(() => {
    if (games === null) return;
    if (initialPullDoneRef.current) return;
    initialPullDoneRef.current = true;
    if (!sync.isConfigured()) {
      setPullSettled(true);
      return;
    }
    setSyncState((s) => ({ ...s, state: "syncing" }));
    sync.pull()
      .then(({ data, seenBefore }) => {
        if (!data) {
          setSyncState({ state: "error", message: "cloud copy is empty or unreadable" });
          return;
        }
        // Cloud unchanged since our last sync but local differs: keep the local
        // edits and let the pending auto-push upload them.
        if (sync.hasUnpushedLocalChanges(data, games, subs, seenBefore)) {
          // Don't hide an error from a push that already ran
          setSyncState((s) => (s.state === "syncing" ? { state: "ok", at: sync.getLastSync() } : s));
          return;
        }
        handlePulled(data);
        sync.setLastSync(new Date().toISOString());
        setSyncState({ state: "ok", at: new Date().toISOString() });
      })
      .catch((e) => {
        setSyncState({ state: "error", message: e.message });
        toast(`Cloud pull failed: ${e.message}`, "error");
      })
      .finally(() => setPullSettled(true));
    // Guarded to run once; `subs` is intentionally the value from the first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [games, toast, handlePulled]);

  // Debounced auto-push when games/subs change
  useEffect(() => {
    if (games === null || !pullSettled) return;
    if (!sync.isConfigured()) return;
    const snapshot = JSON.stringify([games, subs]);
    if (snapshot === syncedRef.current) return;
    const timer = setTimeout(async () => {
      setSyncState((s) => ({ ...s, state: "syncing" }));
      try {
        const res = await sync.push(games, subs);
        if (res.conflict) {
          setSyncState({ state: "error", message: "cloud changed on another device" });
          // Don't steal focus from a modal the user is in; show it once that closes
          setModal((m) => {
            if (!m) return { type: "sync-conflict", remote: res.remote };
            pendingConflictRef.current = res.remote;
            return m;
          });
          return;
        }
        syncedRef.current = snapshot;
        setSyncState({ state: "ok", at: new Date().toISOString() });
      } catch (e) {
        setSyncState({ state: "error", message: e.message });
      }
    }, 2000);
    return () => clearTimeout(timer);
  }, [games, subs, pullSettled]);

  // A phone app resumed from the background (or a tab left open) never reloads, so
  // without this it keeps showing stale data and every edit ends in a sync conflict.
  // Only refresh while this device has nothing unpushed; otherwise the push decides.
  const latestRef = useRef(null);
  useEffect(() => {
    latestRef.current = JSON.stringify([games, subs]);
  }, [games, subs]);
  useEffect(() => {
    if (!pullSettled) return;
    let lastCheck = Date.now();
    let inFlight = false;
    const refresh = async () => {
      if (document.visibilityState !== "visible" || inFlight) return;
      if (!sync.isConfigured() || Date.now() - lastCheck < 30_000) return;
      if (!syncedRef.current || latestRef.current !== syncedRef.current) return;
      inFlight = true;
      lastCheck = Date.now();
      try {
        const { data, seenBefore } = await sync.pull({ markSeen: false });
        // Unchanged in the cloud, or edited here while the request was out
        if (!data?.exportedAt || data.exportedAt === seenBefore) return;
        if (latestRef.current !== syncedRef.current) return;
        sync.setSeen(data.exportedAt);
        handlePulled(data);
        sync.setLastSync(new Date().toISOString());
        setSyncState({ state: "ok", at: new Date().toISOString() });
        toast("Updated with changes from your other device.", "success");
      } catch {
        // Offline or rate-limited: try again on the next return to the app
      } finally {
        inFlight = false;
      }
    };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [pullSettled, handlePulled, toast]);

  const resolveSyncConflict = async (mode) => {
    const remote = modal.remote;
    setModal(null);
    if (mode === "cloud") {
      handlePulled(remote);
      sync.setSeen(remote.exportedAt);
      sync.setLastSync(new Date().toISOString());
      setSyncState({ state: "ok", at: new Date().toISOString() });
      toast(`Loaded cloud version (${remote.games.length} games).`, "success");
    } else {
      setSyncState({ state: "syncing" });
      try {
        await sync.push(games, subs, { force: true });
        markSynced(games, subs);
        setSyncState({ state: "ok", at: new Date().toISOString() });
        toast("Cloud overwritten with this device's library.", "success");
      } catch (e) {
        setSyncState({ state: "error", message: e.message });
        toast(`Push failed: ${e.message}`, "error");
      }
    }
  };

  useEffect(() => {
    if (modal !== null || !pendingConflictRef.current) return;
    setModal({ type: "sync-conflict", remote: pendingConflictRef.current });
    pendingConflictRef.current = null;
  }, [modal]);

  // Another tab of the app saved: take its library, or the two tabs would keep
  // overwriting each other's edits in localStorage
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== STORAGE_KEY && e.key !== SUBS_KEY && e.key !== REVIEW_KEY) return;
      try {
        const parsed = JSON.parse(e.newValue);
        if (!Array.isArray(parsed)) return;
        if (e.key === STORAGE_KEY) setGames(parsed);
        else if (e.key === REVIEW_KEY) setReviewQueue(parsed.map(sanitizeReviewItem).filter(Boolean));
        else setSubs(parsed.map(sanitizeSub).filter(Boolean));
      } catch {
        /* ignore */
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  /* ---- keyboard shortcuts ---- */
  useEffect(() => {
    const onKey = (e) => {
      const action = shortcutAction(e);
      if (action === "close") {
        setModal(null);
      } else if (action === "search") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (action === "add") {
        e.preventDefault();
        // Don't throw away a dialog that is already open (e.g. a sync conflict)
        setModal((m) => m ?? { type: "add" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (window.innerWidth >= 768) searchRef.current?.focus();
  }, []);

  /* ---- mutations ---- */
  const upsertGame = (g) => {
    setGames((gs) => {
      const exists = gs.some((x) => x.id === g.id);
      if (exists) {
        return gs.map((x) => {
          if (x.id !== g.id) return x;
          const next = { ...g };
          // completedDate auto-set / auto-clear
          if (next.status === "completed") {
            next.completedDate = x.status === "completed" ? x.completedDate ?? todayISO() : todayISO();
          } else {
            delete next.completedDate;
          }
          if (!isSubDependent(next)) delete next.leavingSoon;
          return next;
        });
      }
      return [...gs, g];
    });
    setModal(null);
    toast(games?.some((x) => x.id === g.id) ? "Saved." : `Added "${g.title}".`, "success");
  };

  const patchGame = (id, patch, msg) => {
    setGames((gs) =>
      gs.map((g) => {
        if (g.id !== id) return g;
        const next = { ...g, ...patch };
        if (!isSubDependent(next)) delete next.leavingSoon;
        return next;
      })
    );
    if (msg) toast(msg, "success");
  };

  const deleteGame = (g) => {
    setGames((gs) => gs.filter((x) => x.id !== g.id));
    setModal(null);
    toast(`Deleted "${g.title}".`, "success");
  };

  const importInto = (incoming, incomingSubs, overwrite) => {
    const g = mergeById(games, incoming, overwrite);
    const s = mergeById(subs, incomingSubs, overwrite);
    setGames(g.list);
    setSubs(s.list);
    setModal(null);
    const replaced = overwrite ? incoming.length - g.added : 0;
    const parts = [`${g.added} game${g.added === 1 ? "" : "s"} added`];
    if (replaced > 0) parts.push(`${replaced} overwritten`);
    if (s.added > 0) parts.push(`${s.added} subscription${s.added === 1 ? "" : "s"} added`);
    toast(`Imported: ${parts.join(", ")}.`, "success");
  };

  const handleImportParsed = (incoming, incomingSubs = []) => {
    const ids = new Set(games.map((g) => g.id));
    const conflictCount = incoming.filter((g) => ids.has(g.id)).length;
    if (conflictCount > 0) {
      setModal({ type: "conflict", incoming, incomingSubs, conflictCount });
    } else {
      importInto(incoming, incomingSubs, false);
    }
  };

  const resolveConflict = (mode) => {
    if (mode === "cancel") {
      setModal(null);
      return;
    }
    importInto(modal.incoming, modal.incomingSubs, mode === "overwrite");
  };

  const saveSub = (s) => {
    setSubs((ss) => {
      const exists = ss.some((x) => x.id === s.id);
      return exists ? ss.map((x) => (x.id === s.id ? s : x)) : [...ss, s];
    });
    setModal(null);
    toast(`Saved subscription "${s.name}".`, "success");
  };

  const deleteSub = (s) => {
    setSubs((ss) => ss.filter((x) => x.id !== s.id));
    setModal(null);
    toast(`Removed "${s.name}".`, "success");
  };

  const renewSub = (s, months) => {
    const next = { ...s, endDate: addMonths(s.endDate, months) };
    setSubs((ss) => ss.map((x) => (x.id === s.id ? next : x)));
    toast(`"${s.name}" renewed — now ends ${next.endDate}.`, "success");
  };

  const queueReview = (items) => {
    const { list, added } = mergeReview(reviewQueue, items);
    setReviewQueue(list);
    setModal({ type: "review" });
    // The form itself shows the count; a toast would cover its buttons on a phone
    if (added === 0) toast("These games are already waiting for review.", "info");
  };

  const updateReview = useCallback((ids, fn) => {
    setReviewQueue((q) => q.map((i) => (ids.has(i.id) ? fn(i) : i)));
  }, []);

  // `ids`: the queued games to finish now; the rest stay for a later pass
  const finishReview = (ids) => {
    const done = reviewQueue.filter((i) => ids.has(i.id));
    const left = reviewQueue.length - done.length;
    const { games: next, added, updated, skipped } = applyReview(done, games);
    setGames(next);
    setReviewQueue((q) => q.filter((i) => !ids.has(i.id)));
    const parts = [`Added ${added} game${added === 1 ? "" : "s"}`];
    if (updated > 0) parts.push(`updated ${updated}`);
    if (skipped > 0) parts.push(`skipped ${skipped}`);
    const msg = `${parts.join(", ")}.`;
    // Still open with games left: the form shows the result itself, since a
    // toast would sit over its buttons on a phone
    if (left === 0) {
      setModal(null);
      toast(msg, "success");
    }
    return msg;
  };

  /* ---- derived lists ---- */
  const quickMatches = useMemo(() => {
    const q = query.trim();
    if (!q) return null;
    return (games ?? []).filter((g) => matchesQuery(g, q));
  }, [query, games]);

  const visibleGames = useMemo(() => {
    if (!games) return [];
    let list = games;

    if (tab === "psplus") list = list.filter((g) => g.source === "ps_plus_monthly" || g.source === "ps_plus_catalog");
    else if (tab === "prime") list = list.filter((g) => g.source === "prime_gaming_catalog");
    else if (tab === "wishlist") list = list.filter((g) => g.status === "wishlist");
    else if (tab === "leaving") list = list.filter((g) => g.leavingSoon === true);

    const q = query.trim();
    if (q) list = list.filter((g) => matchesQuery(g, q));

    if (tab === "all") {
      const f = filters;
      if (f.platforms.length) list = list.filter((g) => f.platforms.includes(g.platform));
      if (f.sources.length) list = list.filter((g) => f.sources.includes(g.source));
      if (f.statuses.length) list = list.filter((g) => f.statuses.includes(g.status));
      if (f.subRisk) list = list.filter(isSubDependent);
      if (f.leavingSoon) list = list.filter((g) => g.leavingSoon === true);
    }

    const dir = sort.dir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      let va = a[sort.key];
      let vb = b[sort.key];
      if (va === undefined && vb === undefined) return 0;
      if (va === undefined) return 1;
      if (vb === undefined) return -1;
      if (typeof va === "string") {
        va = va.toLowerCase();
        vb = String(vb).toLowerCase();
        return va.localeCompare(vb) * dir;
      }
      return (va - vb) * dir;
    });
  }, [games, tab, query, filters, sort]);

  const duplicatesMap = useMemo(() => findDuplicates(games ?? []), [games]);

  const activeFilterCount =
    filters.platforms.length + filters.sources.length + filters.statuses.length + (filters.subRisk ? 1 : 0) + (filters.leavingSoon ? 1 : 0);

  if (games === null) {
    return <div className="min-h-screen flex items-center justify-center text-fade font-mono text-sm">Loading…</div>;
  }

  const renderQuickActions = (g) => (
    <>
      <QuickActionButton tone="wood" onClick={() => patchGame(g.id, { source: "purchased", leavingSoon: undefined }, `"${g.title}" marked as purchased.`)}>
        Mark Purchased
      </QuickActionButton>
      <QuickActionButton tone="amber" onClick={() => patchGame(g.id, { leavingSoon: !g.leavingSoon })}>
        {g.leavingSoon ? "Unflag Leaving" : "Leaving Soon"}
      </QuickActionButton>
      <QuickActionButton tone="red" onClick={() => setModal({ type: "delete", game: g })}>
        Remove
      </QuickActionButton>
    </>
  );

  return (
    <div className="min-h-screen text-ink pb-20">
      <div className="max-w-6xl mx-auto px-3 sm:px-6 pt-6 sm:pt-10">
        {/* Wood header */}
        <header className="wood-panel rounded-2xl px-5 sm:px-7 py-5 sm:py-6 flex flex-wrap items-end justify-between gap-4 mb-6 anim-rise">
          <div>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#f5ead3]">
              Game <span className="italic text-[#e8c896]">Vault</span>
            </h1>
            <p className="text-xs mt-1.5 font-mono text-[#d8c2a0]/80 flex items-center gap-2">
              <span>{games.length} games · NS1 / NS2 / PS / Steam / Epic / GOG / Prime</span>
              {sync.isConfigured() && (
                <button
                  onClick={() => setModal({ type: "io" })}
                  title={syncState.state === "ok" ? `Synced ${sync.relativeTime(syncState.at)}` : syncState.state === "syncing" ? "Syncing…" : syncState.state === "error" ? syncState.message : "Connected"}
                  className="inline-flex items-center gap-1 hover:opacity-80"
                >
                  <span className={`w-2 h-2 rounded-full ${
                    syncState.state === "ok" ? "bg-emerald-300" :
                    syncState.state === "syncing" ? "bg-amber-300 animate-pulse" :
                    syncState.state === "error" ? "bg-red-300" : "bg-[#d8c2a0]"
                  }`}></span>
                  <span className="text-[10px] uppercase tracking-wider">cloud</span>
                </button>
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setModal({ type: "recap" })}
              className="px-3.5 py-2 rounded-xl text-sm font-semibold border border-[#caa978]/40 text-[#f0e2c8] hover:bg-[#f0e2c8]/10 transition-colors"
            >
              Recap
            </button>
            <button
              onClick={() => setModal({ type: "io" })}
              className="px-3.5 py-2 rounded-xl text-sm font-semibold border border-[#caa978]/40 text-[#f0e2c8] hover:bg-[#f0e2c8]/10 transition-colors"
            >
              Export / Import
            </button>
            <button
              onClick={() => setModal({ type: "add" })}
              className="px-3.5 py-2 rounded-xl text-sm font-semibold bg-[#f0e2c8] hover:bg-[#fbf2dd] text-wood-dark transition-colors shadow-lg shadow-black/20"
            >
              + Add Game <span className="hidden sm:inline opacity-50 font-mono text-xs ml-1">N</span>
            </button>
          </div>
        </header>

        {/* Quick Check search */}
        <div className="mb-4 anim-rise" style={{ animationDelay: "60ms" }}>
          <div className="relative">
            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-faint text-lg pointer-events-none">⌕</span>
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Quick Check — do I already own this game?  ( / )"
              className="w-full bg-cream border-2 border-line focus:border-wood rounded-2xl pl-11 pr-10 py-3.5 text-base text-ink placeholder-faint focus:outline-none focus:ring-2 focus:ring-wood/20 transition-colors shadow-sm shadow-wood-dark/5"
            />
            {query && (
              <button
                onClick={() => setQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-faint hover:text-ink p-1"
                title="Clear"
              >
                ✕
              </button>
            )}
          </div>

          {quickMatches !== null && (
            <div className="mt-2.5 anim-rise">
              {quickMatches.length === 0 ? (
                <div className="rounded-xl border border-sage/40 bg-sage/10 px-4 py-3 text-sage font-semibold text-sm">
                  ✓ Not in your library — safe to buy.
                </div>
              ) : (
                <div className="rounded-xl border border-honey/40 bg-honey/10 px-4 py-3">
                  <p className="text-honey font-semibold text-sm mb-2">
                    Found {quickMatches.length} match{quickMatches.length > 1 ? "es" : ""} in your library:
                  </p>
                  <div className="space-y-1.5">
                    {quickMatches.map((g) => (
                      <div key={g.id} className="flex flex-wrap items-center gap-1.5 text-sm">
                        <button onClick={() => setModal({ type: "edit", game: g })} className="text-ink font-medium hover:text-wood mr-1">
                          {g.title}
                        </button>
                        <PlatformBadge platform={g.platform} />
                        <SourceBadge source={g.source} leavingSoon={g.leavingSoon} />
                        <StatusBadge status={g.status} />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {reviewQueue.length > 0 && (
          <button
            onClick={() => setModal({ type: "review" })}
            className="anim-rise w-full mb-4 flex items-center justify-between gap-3 rounded-xl border border-honey/40 bg-honey/10 hover:bg-honey/15 px-4 py-3 text-left transition-colors"
          >
            <span className="text-sm font-semibold text-honey">
              {reviewQueue.length} imported game{reviewQueue.length === 1 ? " is" : "s are"} waiting for you to check how you got {reviewQueue.length === 1 ? "it" : "them"}
            </span>
            <span className="shrink-0 text-xs font-semibold px-3 py-1.5 rounded-full bg-wood text-cream">Review</span>
          </button>
        )}

        {/* Tabs */}
        <nav className="flex gap-1.5 mb-4 overflow-x-auto pb-1 anim-rise" style={{ animationDelay: "100ms" }}>
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-1.5 rounded-full text-sm font-semibold whitespace-nowrap transition-colors ${
                tab === t.id ? "bg-wood text-cream shadow-sm" : "bg-cream text-fade border border-line hover:text-ink hover:border-wood/40"
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>

        <div className="space-y-4">
          <div className="anim-rise" style={{ animationDelay: "120ms" }}>
            <SubscriptionsPanel
              subs={subs}
              onAdd={() => setModal({ type: "sub-add" })}
              onEdit={(s) => setModal({ type: "sub-edit", sub: s })}
              onRenew={renewSub}
            />
          </div>
          <div className="anim-rise" style={{ animationDelay: "160ms" }}>
            <StatsPanel games={games} />
          </div>

          {tab === "all" && (
            <div className="anim-rise" style={{ animationDelay: "180ms" }}>
              <FilterBar filters={filters} setFilters={setFilters} />
            </div>
          )}

          {/* Content */}
          <main className="anim-rise" style={{ animationDelay: "220ms" }}>
            {games.length === 0 ? (
              <div className="text-center py-20 bg-cream/60 border border-dashed border-line rounded-2xl">
                <p className="font-display text-2xl font-semibold text-ink mb-3">Your library is empty</p>
                <p className="text-sm text-fade mb-5">Add your first game to start tracking.</p>
                <button onClick={() => setModal({ type: "add" })} className="px-5 py-2.5 rounded-xl font-semibold bg-wood hover:bg-wood-dark text-cream transition-colors">
                  + Add your first game
                </button>
              </div>
            ) : tab === "psplus" ? (
              <div className="space-y-5">
                {["ps_plus_monthly", "ps_plus_catalog"].map((src) => {
                  const group = visibleGames.filter((g) => g.source === src);
                  return (
                    <section key={src}>
                      <h2 className="font-display text-lg font-semibold text-ink mb-2">
                        {src === "ps_plus_monthly" ? "Monthly (Claimed)" : "Catalog"}{" "}
                        <span className="font-mono text-sm text-faint">({group.length})</span>
                      </h2>
                      {group.length === 0 ? (
                        <p className="text-sm text-faint italic">None tracked.</p>
                      ) : (
                        <div className="space-y-2">{group.map((g) => <QuickRow key={g.id} g={g}>{renderQuickActions(g)}</QuickRow>)}</div>
                      )}
                    </section>
                  );
                })}
                <a
                  href="https://store.playstation.com/zh-hant-tw/pages/ps-plus"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block text-sm text-wood hover:text-wood-dark underline underline-offset-2"
                >
                  Check Taiwan PS Plus Catalog →
                </a>
              </div>
            ) : tab === "prime" ? (
              <div className="space-y-2">
                {visibleGames.length === 0 ? (
                  <p className="text-sm text-fade text-center py-10">No Prime Gaming Collection games tracked.</p>
                ) : (
                  visibleGames.map((g) => <QuickRow key={g.id} g={g}>{renderQuickActions(g)}</QuickRow>)
                )}
              </div>
            ) : tab === "wishlist" ? (
              <div className="space-y-2">
                {visibleGames.length === 0 ? (
                  <p className="text-sm text-fade text-center py-10">Wishlist is empty.</p>
                ) : (
                  visibleGames.map((g) => (
                    <QuickRow key={g.id} g={g}>
                      <QuickActionButton
                        tone="wood"
                        onClick={() => patchGame(g.id, { status: "backlog", source: "purchased" }, `"${g.title}" purchased → moved to backlog.`)}
                      >
                        Mark Purchased
                      </QuickActionButton>
                      <QuickActionButton tone="red" onClick={() => setModal({ type: "delete", game: g })}>
                        Remove
                      </QuickActionButton>
                    </QuickRow>
                  ))
                )}
              </div>
            ) : tab === "leaving" ? (
              <div className="space-y-2">
                {visibleGames.length === 0 ? (
                  <p className="text-sm text-fade text-center py-10">Nothing flagged as leaving soon. 🎉</p>
                ) : (
                  visibleGames.map((g) => <QuickRow key={g.id} g={g}>{renderQuickActions(g)}</QuickRow>)
                )}
              </div>
            ) : visibleGames.length === 0 ? (
              <div className="text-center py-16 bg-cream/60 border border-dashed border-line rounded-2xl">
                <p className="text-fade mb-3">No games match your filters.</p>
                {activeFilterCount > 0 && (
                  <button
                    onClick={() => setFilters({ platforms: [], sources: [], statuses: [], subRisk: false, leavingSoon: false })}
                    className="px-4 py-2 rounded-lg text-sm font-semibold border border-line text-ink hover:bg-card transition-colors"
                  >
                    Clear Filters
                  </button>
                )}
              </div>
            ) : (
              <GameTable
                games={visibleGames}
                sort={sort}
                setSort={setSort}
                onEdit={(g) => setModal({ type: "edit", game: g })}
                onDelete={(g) => setModal({ type: "delete", game: g })}
                duplicatesMap={duplicatesMap}
              />
            )}
          </main>
        </div>

        <footer className="mt-10 text-center text-xs text-faint leading-relaxed">
          {sync.isConfigured() ? (
            <>Saved in this browser and synced to your private GitHub gist — <strong className="text-fade">Export JSON</strong> still makes an offline backup.</>
          ) : (
            <>Data is stored in this browser only (localStorage) — use <strong className="text-fade">Export JSON</strong> for backups, or set up Cloud Sync to share between devices.</>
          )}
          <br />
          Shortcuts: <kbd className="font-mono text-fade">N</kbd> add · <kbd className="font-mono text-fade">/</kbd> search ·{" "}
          <kbd className="font-mono text-fade">Esc</kbd> close
        </footer>
      </div>

      {/* Modals */}
      {modal?.type === "add" && <AddEditModal games={games} onSave={upsertGame} onClose={() => setModal(null)} />}
      {modal?.type === "edit" && <AddEditModal game={modal.game} games={games} onSave={upsertGame} onClose={() => setModal(null)} />}
      {modal?.type === "io" && (
        <ExportImportModal
          games={games}
          subs={subs}
          syncState={syncState}
          setSyncState={setSyncState}
          onPulled={handlePulled}
          onConflict={(remote) => setModal({ type: "sync-conflict", remote })}
          onSynced={markSynced}
          onClose={() => setModal(null)}
          onImportParsed={handleImportParsed}
          onReviewImport={queueReview}
          toast={toast}
        />
      )}
      {modal?.type === "review" && reviewQueue.length > 0 && (
        <ReviewModal
          queue={reviewQueue}
          games={games}
          onUpdate={updateReview}
          onFinish={finishReview}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === "sub-add" && (
        <SubscriptionModal onSave={saveSub} onDelete={deleteSub} onClose={() => setModal(null)} />
      )}
      {modal?.type === "sub-edit" && (
        <SubscriptionModal sub={modal.sub} onSave={saveSub} onDelete={deleteSub} onClose={() => setModal(null)} />
      )}
      {modal?.type === "recap" && (
        <YearlyRecapModal games={games} onClose={() => setModal(null)} onEditGame={(g) => setModal({ type: "edit", game: g })} />
      )}
      {modal?.type === "delete" && (
        <Modal onClose={() => setModal(null)}>
          <div className="p-6">
            <h2 className="font-display text-xl font-semibold text-ink mb-2">Delete game?</h2>
            <p className="text-sm text-fade mb-5">
              "<span className="text-ink">{modal.game.title}</span>" ({modal.game.platform}) will be permanently removed.
            </p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setModal(null)} className="px-4 py-2 rounded-lg text-sm font-semibold text-fade hover:bg-line/50 hover:text-ink transition-colors">
                Cancel
              </button>
              <button onClick={() => deleteGame(modal.game)} className="px-4 py-2 rounded-lg text-sm font-semibold bg-clay hover:bg-[#8e3826] text-cream transition-colors">
                Delete
              </button>
            </div>
          </div>
        </Modal>
      )}
      {modal?.type === "sync-conflict" && (
        <Modal onClose={() => setModal(null)}>
          <div className="p-6">
            <h2 className="font-display text-xl font-semibold text-ink mb-2">Sync conflict</h2>
            <p className="text-sm text-fade mb-4 leading-relaxed">
              The cloud copy was updated from another device{" "}
              {modal.remote.exportedAt && <span className="font-mono text-ink">({sync.relativeTime(modal.remote.exportedAt)})</span>}
              {" "}and this device hasn't seen those changes. To avoid losing anything, nothing was overwritten.
            </p>
            <div className="grid grid-cols-2 gap-2 mb-5 text-center">
              <div className="bg-card border border-line rounded-xl px-3 py-2.5">
                <div className="font-display text-2xl font-bold text-ink">{modal.remote.games.length}</div>
                <div className="text-xs text-fade uppercase tracking-wider font-semibold mt-0.5">games in cloud</div>
              </div>
              <div className="bg-card border border-line rounded-xl px-3 py-2.5">
                <div className="font-display text-2xl font-bold text-ink">{games.length}</div>
                <div className="text-xs text-fade uppercase tracking-wider font-semibold mt-0.5">games on this device</div>
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button onClick={() => setModal(null)} className="px-4 py-2 rounded-lg text-sm font-semibold text-fade hover:bg-line/50 hover:text-ink transition-colors">
                Decide Later
              </button>
              <button onClick={() => resolveSyncConflict("cloud")} className="px-4 py-2 rounded-lg text-sm font-semibold border border-line text-ink hover:bg-card transition-colors">
                Use Cloud Version
              </button>
              <button onClick={() => resolveSyncConflict("mine")} className="px-4 py-2 rounded-lg text-sm font-semibold bg-wood hover:bg-wood-dark text-cream transition-colors">
                Keep This Device's
              </button>
            </div>
          </div>
        </Modal>
      )}
      {modal?.type === "conflict" && (
        <Modal onClose={() => setModal(null)}>
          <div className="p-6">
            <h2 className="font-display text-xl font-semibold text-ink mb-2">Import conflict</h2>
            <p className="text-sm text-fade mb-5">
              {modal.conflictCount} game{modal.conflictCount > 1 ? "s" : ""} in this file already exist in your library (same ID).
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button onClick={() => resolveConflict("cancel")} className="px-4 py-2 rounded-lg text-sm font-semibold text-fade hover:bg-line/50 hover:text-ink transition-colors">
                Cancel
              </button>
              <button onClick={() => resolveConflict("skip")} className="px-4 py-2 rounded-lg text-sm font-semibold border border-line text-ink hover:bg-card transition-colors">
                Skip Existing
              </button>
              <button onClick={() => resolveConflict("overwrite")} className="px-4 py-2 rounded-lg text-sm font-semibold bg-wood hover:bg-wood-dark text-cream transition-colors">
                Overwrite
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Toasts */}
      <div className="fixed bottom-4 right-4 z-[60] space-y-2 max-w-sm">
        {toasts.map((t) => (
          <button
            key={t.id}
            onClick={() => setToasts((ts) => ts.filter((x) => x.id !== t.id))}
            className={`anim-pop block w-full text-left px-4 py-3 rounded-xl text-sm font-medium shadow-xl border ${
              t.type === "error"
                ? "bg-[#f6e2db] border-clay/40 text-clay"
                : t.type === "success"
                ? "bg-[#e9efdc] border-sage/40 text-sage"
                : "bg-cream border-line text-ink"
            }`}
          >
            {t.msg}
          </button>
        ))}
      </div>
    </div>
  );
}
