import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  addMonths,
  todayISO,
  csvEscape,
  daysBetween,
  findDuplicates,
  fuzzyMatch,
  gamesToCSV,
  isSubDependent,
  matchesQuery,
  mergeById,
  parseBackup,
  parsePastedTitles,
  REVIEW_TYPE,
  applyReview,
  matchReview,
  mergeReview,
  parseReviewFile,
  reviewToGame,
  steamToReview,
  shortcutAction,
  sanitizeGame,
  sanitizeSub,
  sourcesForPlatform,
} from "./lib.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("fuzzyMatch", () => {
  it("ignores case, spaces and punctuation", () => {
    expect(fuzzyMatch("The Legend of Zelda: Tears of the Kingdom", "zelda tears")).toBe(true);
    expect(fuzzyMatch("The Legend of Zelda: Tears of the Kingdom", "zelda kingdom")).toBe(false);
    expect(fuzzyMatch("The Legend of Zelda: Tears of the Kingdom", "tears of the kingdom")).toBe(true);
    expect(fuzzyMatch("Hollow Knight", "hollow-knight")).toBe(true);
  });

  it("matches in either direction", () => {
    expect(fuzzyMatch("Control", "Control Ultimate Edition")).toBe(true);
    expect(fuzzyMatch("Control Ultimate Edition", "Control")).toBe(true);
  });

  it("matches Chinese titles", () => {
    expect(fuzzyMatch("薩爾達傳說 王國之淚", "王國之淚")).toBe(true);
  });

  it("matches Japanese and Korean titles", () => {
    expect(fuzzyMatch("ゼルダの伝説 ティアーズ オブ ザ キングダム", "ゼルダの伝説")).toBe(true);
    expect(fuzzyMatch("ドラゴンクエストXI", "ファイナルファンタジー")).toBe(false);
    expect(fuzzyMatch("젤다의 전설", "젤다")).toBe(true);
  });

  it("keeps kana voicing marks significant", () => {
    expect(fuzzyMatch("ガンダム", "カンダム")).toBe(false);
    expect(fuzzyMatch("バイオハザード RE:4", "ﾊﾞｲｵﾊｻﾞｰﾄﾞ")).toBe(true);
  });

  it("ignores accents and full-width characters", () => {
    expect(fuzzyMatch("Pokémon Legends: Z-A", "pokemon legends")).toBe(true);
    expect(fuzzyMatch("ＦＩＮＡＬ ＦＡＮＴＡＳＹ ＶＩＩ", "final fantasy vii")).toBe(true);
  });

  it("never matches empty input", () => {
    expect(fuzzyMatch("", "")).toBe(false);
    expect(fuzzyMatch("Hades", "")).toBe(false);
    expect(fuzzyMatch(undefined, "Hades")).toBe(false);
  });
});

describe("matchesQuery", () => {
  const game = { title: "Control", notes: "Claimed via Prime Gaming" };

  it("matches the title or the notes", () => {
    expect(matchesQuery(game, "control")).toBe(true);
    expect(matchesQuery(game, "prime gaming")).toBe(true);
    expect(matchesQuery(game, "hades")).toBe(false);
  });

  it("does not match everything with notes when the query has no letters", () => {
    expect(matchesQuery(game, "!!")).toBe(false);
    expect(matchesQuery(game, "  ")).toBe(false);
  });

  it("does not match everything with notes for a kana-only query", () => {
    expect(matchesQuery(game, "ゼルダ")).toBe(false);
    expect(matchesQuery({ title: "ゼルダの伝説", notes: "" }, "ゼルダ")).toBe(true);
  });
});

describe("sourcesForPlatform", () => {
  it("offers PS Plus sources only on PlayStation", () => {
    expect(sourcesForPlatform("PS5")).toContain("ps_plus_catalog");
    expect(sourcesForPlatform("Steam")).not.toContain("ps_plus_catalog");
  });

  it("offers Gift and Bundle / Key where a store can deliver them", () => {
    expect(sourcesForPlatform("Steam")).toEqual(expect.arrayContaining(["gift", "bundle"]));
    expect(sourcesForPlatform("PS5")).toEqual(expect.arrayContaining(["gift", "bundle"]));
    expect(sourcesForPlatform("Prime")).not.toContain("gift");
  });

  it("keeps the current source available when editing", () => {
    const list = sourcesForPlatform("Steam", "ps_plus_monthly");
    expect(list[0]).toBe("ps_plus_monthly");
    expect(list).toContain("purchased");
  });
});

describe("parsePastedTitles", () => {
  it("drops prices, dates, labels and duplicates from a pasted store page", () => {
    const text = [
      "Your Library",
      "• God of War Ragnarok",
      "PS5",
      "NT$ 1,790",
      "2024/03/01",
      "Purchased",
      "Stellar Blade",
      "god of war ragnarok",
      "x",
      "  - Astro Bot |",
    ].join("\r\n");
    expect(parsePastedTitles(text)).toEqual(["God of War Ragnarok", "Stellar Blade", "Astro Bot"]);
  });
});

describe("csvEscape", () => {
  it("leaves plain values untouched and blanks missing ones", () => {
    expect(csvEscape("Hades")).toBe("Hades");
    expect(csvEscape(9)).toBe("9");
    expect(csvEscape(undefined)).toBe("");
    expect(csvEscape(null)).toBe("");
  });

  it("quotes commas, quotes and newlines", () => {
    expect(csvEscape("Hello, World")).toBe('"Hello, World"');
    expect(csvEscape('Say "hi"')).toBe('"Say ""hi"""');
    expect(csvEscape("a\nb")).toBe('"a\nb"');
    expect(csvEscape("a\r\nb")).toBe('"a\r\nb"');
    expect(csvEscape("line\r")).toBe('"line\r"');
  });
});

describe("gamesToCSV", () => {
  it("writes a BOM, a header and one quoted row per game", () => {
    const csv = gamesToCSV([
      { id: "1", title: "薩爾達傳說, 王國之淚", platform: "NS1", source: "purchased", status: "completed", rating: 10, dateAdded: "2023-05-12" },
    ]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const [header, row] = csv.slice(1).split("\r\n");
    expect(header).toBe("id,title,platform,source,status,rating,hoursPlayed,notes,dateAdded,completedDate,leavingSoon");
    expect(row).toBe('1,"薩爾達傳說, 王國之淚",NS1,purchased,completed,10,,,2023-05-12,,');
  });
});

describe("daysBetween", () => {
  it("counts whole days left until the end of the end date", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 25, 10, 0, 0));
    expect(daysBetween("2026-09-25")).toBe(0);
    expect(daysBetween("2026-09-26")).toBe(1);
    expect(daysBetween("2026-10-25")).toBe(30);
    expect(daysBetween("2026-09-24")).toBe(-1);
  });
});

describe("addMonths", () => {
  it("extends a future end date", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 25, 10, 0, 0));
    expect(addMonths("2026-10-15", 1)).toBe("2026-11-15");
    expect(addMonths("2026-10-15", 12)).toBe("2027-10-15");
  });

  it("clamps month-end dates instead of rolling into the next month", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 10, 10, 0, 0));
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-03-31", 1)).toBe("2026-04-30");
    expect(addMonths("2027-12-31", 2)).toBe("2028-02-29");
    expect(addMonths("2026-08-31", 12)).toBe("2027-08-31");
  });

  it("renews a lapsed subscription from today", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 25, 10, 0, 0));
    expect(addMonths("2026-01-01", 1)).toBe("2026-10-25");
    expect(addMonths("2026-09-25", 1)).toBe("2026-10-25");
  });

  it("returns the input unchanged when it is not a date", () => {
    expect(addMonths("not-a-date", 1)).toBe("not-a-date");
  });
});

describe("local dates east of UTC", () => {
  const originalTZ = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = "Asia/Taipei";
  });
  afterAll(() => {
    if (originalTZ === undefined) delete process.env.TZ;
    else process.env.TZ = originalTZ;
  });

  it("todayISO uses the local calendar day, not the UTC one", () => {
    vi.useFakeTimers();
    // 07:30 in Taipei is still the previous day in UTC
    vi.setSystemTime(new Date("2026-09-24T23:30:00Z"));
    expect(todayISO()).toBe("2026-09-25");
  });

  it("addMonths from today keeps the local day", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-24T23:30:00Z"));
    expect(addMonths("2026-01-01", 1)).toBe("2026-10-25");
  });
});

describe("sanitizeGame", () => {
  const valid = { id: "g1", title: "Hades", platform: "Steam", source: "purchased", status: "backlog", dateAdded: "2024-01-01" };

  it("keeps a valid game", () => {
    expect(sanitizeGame(valid)).toEqual(valid);
  });

  it("rejects unknown platform, source or status", () => {
    expect(sanitizeGame({ ...valid, platform: "Xbox" })).toBeNull();
    expect(sanitizeGame({ ...valid, source: "stolen" })).toBeNull();
    expect(sanitizeGame({ ...valid, status: "meh" })).toBeNull();
    expect(sanitizeGame(null)).toBeNull();
    expect(sanitizeGame({ ...valid, title: "" })).toBeNull();
  });

  it("drops out-of-range optional fields", () => {
    const g = sanitizeGame({ ...valid, rating: 11, hoursPlayed: -1, notes: 5 });
    expect(g).not.toHaveProperty("rating");
    expect(g).not.toHaveProperty("hoursPlayed");
    expect(g).not.toHaveProperty("notes");
  });

  it("only keeps leavingSoon on subscription-dependent games", () => {
    expect(sanitizeGame({ ...valid, leavingSoon: true })).not.toHaveProperty("leavingSoon");
    expect(sanitizeGame({ ...valid, platform: "PS5", source: "ps_plus_catalog", leavingSoon: true }).leavingSoon).toBe(true);
  });

  it("assigns an id when missing", () => {
    const { id, ...noId } = valid;
    expect(typeof sanitizeGame(noId).id).toBe("string");
  });
});

describe("sanitizeSub", () => {
  it("requires a name and end date", () => {
    expect(sanitizeSub({ name: "PS Plus" })).toBeNull();
    expect(sanitizeSub({ endDate: "2026-01-01" })).toBeNull();
  });

  it("normalises fields", () => {
    expect(sanitizeSub({ id: "s1", name: "PS Plus", endDate: "2026-01-01T00:00:00Z", notes: 3 })).toEqual({
      id: "s1",
      name: "PS Plus",
      endDate: "2026-01-01",
      notes: "",
    });
  });
});

describe("isSubDependent", () => {
  it("flags subscription sources only", () => {
    expect(isSubDependent({ source: "game_pass" })).toBe(true);
    expect(isSubDependent({ source: "prime_gaming" })).toBe(false);
  });
});

describe("review queue", () => {
  const library = [
    { id: "1", title: "Hades", platform: "Steam", source: "purchased", status: "completed", dateAdded: "2024-01-01" },
    { id: "2", title: "Stardew Valley", platform: "NS1", source: "purchased", status: "playing", dateAdded: "2024-01-01" },
  ];

  it("turns Steam games into unconfirmed purchase guesses with hours played", () => {
    const [item] = steamToReview([{ appid: 1, name: "Celeste", playtime_forever: 95 }]);
    expect(item).toMatchObject({ title: "Celeste", platform: "Steam", source: "purchased", sure: false, hoursPlayed: 1.6 });
  });

  it("ignores Steam entries without a usable name", () => {
    const items = steamToReview([{ appid: 1 }, { name: 42 }, null, { name: "  " }, { name: "Celeste", playtime_forever: 0 }]);
    expect(items.map((i) => i.title)).toEqual(["Celeste"]);
    expect(items[0]).not.toHaveProperty("hoursPlayed");
  });

  it("reads a review file and drops entries it can't use", () => {
    const items = parseReviewFile({
      type: REVIEW_TYPE,
      items: [
        { title: "Rocket League", platform: "Epic", source: "epic_free", sure: true, reason: "$0 order", dateAdded: "2020-09-23" },
        { title: "No platform", source: "purchased" },
        { title: "Bad platform", platform: "Xbox", source: "purchased" },
        { title: "", platform: "PS5", source: "purchased" },
      ],
    });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ title: "Rocket League", platform: "Epic", source: "epic_free", sure: true, dateAdded: "2020-09-23" });
  });

  it("does not trust a guess the platform can't have", () => {
    const [item] = parseReviewFile({ type: REVIEW_TYPE, items: [{ title: "Celeste", platform: "Steam", source: "ps_plus_monthly", sure: true }] });
    expect(item.source).toBe("purchased");
    expect(item.sure).toBe(false);
  });

  it("only accepts files marked as review files", () => {
    expect(parseReviewFile({ games: [] })).toBeNull();
    expect(parseReviewFile([{ title: "Hades", platform: "Steam", source: "purchased" }])).toBeNull();
  });

  it("keeps the user's answers when the same game is imported again", () => {
    const first = steamToReview([{ name: "Celeste" }]);
    first[0].source = "gift";
    const { list, added } = mergeReview(first, steamToReview([{ name: "CELESTE" }, { name: "Hades" }]));
    expect(added).toBe(1);
    expect(list.map((i) => [i.title, i.source])).toEqual([["Celeste", "gift"], ["Hades", "purchased"]]);
  });

  it("matches queued games to the library by platform and exact title", () => {
    const queue = steamToReview([{ name: "HADES" }, { name: "Stardew Valley" }, { name: "Hades II" }]);
    const m = matchReview(queue, library);
    expect(m.get(queue[0].id).owned?.id).toBe("1");
    expect(m.get(queue[1].id)).toEqual({ owned: null, elsewhere: ["NS1"] });
    expect(m.get(queue[2].id)).toEqual({ owned: null, elsewhere: [] });
  });

  it("keeps a chosen status and ignores unknown ones", () => {
    const items = parseReviewFile({ type: REVIEW_TYPE, items: [
      { title: "Hades", platform: "Steam", source: "purchased", status: "completed" },
      { title: "Celeste", platform: "Steam", source: "purchased", status: "beaten" },
    ] });
    expect(items[0].status).toBe("completed");
    expect(items[1]).not.toHaveProperty("status");
    expect(reviewToGame(items[0]).status).toBe("completed");
    expect(reviewToGame(items[1]).status).toBe("backlog");
  });

  it("adds new games, updates owned ones in place and never duplicates them", () => {
    const owned = [
      { id: "1", title: "Hades", platform: "Steam", source: "purchased", status: "completed", completedDate: "2024-02-01", hoursPlayed: 40, dateAdded: "2024-01-01" },
      { id: "2", title: "Celeste", platform: "Steam", source: "purchased", status: "backlog", dateAdded: "2024-01-01" },
    ];
    const queue = steamToReview([
      { name: "Hades", playtime_forever: 60 },
      { name: "CELESTE", playtime_forever: 300 },
      { name: "Moonlighter" },
    ]);
    queue[1] = { ...queue[1], source: "free", skip: false }; // the user changed an owned game
    const { games, added, updated, skipped } = applyReview(queue, owned);
    expect([added, updated, skipped]).toEqual([1, 1, 1]);
    expect(games).toHaveLength(3);
    expect(games[0]).toEqual(owned[0]);
    expect(games[1]).toMatchObject({ id: "2", title: "Celeste", source: "free", status: "backlog", hoursPlayed: 5 });
    expect(games[2]).toMatchObject({ title: "Moonlighter", source: "purchased", status: "backlog" });
  });

  it("only changes an owned game's status when one was chosen", () => {
    const owned = [{ id: "1", title: "Hades", platform: "Steam", source: "purchased", status: "completed", completedDate: "2024-02-01", hoursPlayed: 40, dateAdded: "2024-01-01" }];
    const [item] = steamToReview([{ name: "Hades", playtime_forever: 60 }]);
    const kept = applyReview([{ ...item, skip: false }], owned).games[0];
    expect(kept).toMatchObject({ status: "completed", completedDate: "2024-02-01", hoursPlayed: 40 });
    const dropped = applyReview([{ ...item, skip: false, status: "dropped" }], owned).games[0];
    expect(dropped.status).toBe("dropped");
    expect(dropped).not.toHaveProperty("completedDate");
  });

  it("makes a backlog game from a confirmed item", () => {
    const [item] = parseReviewFile({ type: REVIEW_TYPE, items: [{ title: "Control", platform: "GOG", source: "prime_gaming", notes: "Prime Gaming", dateAdded: "2023-05-01" }] });
    expect(reviewToGame(item)).toMatchObject({ title: "Control", platform: "GOG", source: "prime_gaming", status: "backlog", notes: "Prime Gaming", dateAdded: "2023-05-01" });
  });
});

describe("shortcutAction", () => {
  const body = { tagName: "BODY" };
  const key = (k, extra = {}) => ({ key: k, target: body, ...extra });

  it("maps the documented shortcuts", () => {
    expect(shortcutAction(key("n"))).toBe("add");
    expect(shortcutAction(key("N", { shiftKey: true }))).toBe("add");
    expect(shortcutAction(key("/"))).toBe("search");
    expect(shortcutAction(key("Escape"))).toBe("close");
    expect(shortcutAction(key("x"))).toBeNull();
  });

  it("leaves browser shortcuts like Ctrl/Cmd+N alone", () => {
    expect(shortcutAction(key("n", { ctrlKey: true }))).toBeNull();
    expect(shortcutAction(key("n", { metaKey: true }))).toBeNull();
    expect(shortcutAction(key("/", { altKey: true }))).toBeNull();
  });

  it("ignores keys typed into form fields, but Esc still closes", () => {
    for (const tagName of ["INPUT", "TEXTAREA", "SELECT"]) {
      expect(shortcutAction({ key: "n", target: { tagName } })).toBeNull();
    }
    expect(shortcutAction({ key: "n", target: { tagName: "DIV", isContentEditable: true } })).toBeNull();
    expect(shortcutAction({ key: "Escape", target: { tagName: "INPUT" } })).toBe("close");
  });
});

describe("findDuplicates", () => {
  const g = (id, title, platform = "Steam") => ({ id, title, platform });

  it("links fuzzy-matching titles in both directions", () => {
    const games = [g("a", "Hollow Knight", "NS1"), g("b", "hollow knight"), g("c", "Hades")];
    const m = findDuplicates(games);
    expect(m.get("a").map((x) => x.id)).toEqual(["b"]);
    expect(m.get("b").map((x) => x.id)).toEqual(["a"]);
    expect(m.has("c")).toBe(false);
  });

  it("collects every match for a title owned three times", () => {
    const m = findDuplicates([g("a", "Control"), g("b", "Control", "GOG"), g("c", "CONTROL", "PS5")]);
    expect(m.get("a").map((x) => x.id)).toEqual(["b", "c"]);
    expect(m.get("c").map((x) => x.id)).toEqual(["a", "b"]);
  });

  it("ignores titles with no letters or digits", () => {
    expect(findDuplicates([g("a", "!!!"), g("b", "???")]).size).toBe(0);
  });
});

describe("parseBackup", () => {
  const game = { id: "g1", title: "Hades", platform: "Steam", source: "purchased", status: "backlog", dateAdded: "2024-01-01" };
  const sub = { id: "s1", name: "PS Plus", endDate: "2026-01-01", notes: "" };

  it("reads the current export with subscriptions", () => {
    expect(parseBackup({ schema: 1, games: [game], subscriptions: [sub] })).toEqual({ games: [game], subs: [sub] });
  });

  it("still reads the bare games array older versions exported", () => {
    expect(parseBackup([game])).toEqual({ games: [game], subs: [] });
  });

  it("drops invalid entries and rejects other shapes", () => {
    expect(parseBackup({ games: [game, { title: "x" }], subscriptions: [{ name: "no date" }] })).toEqual({ games: [game], subs: [] });
    expect(parseBackup({ foo: 1 })).toBeNull();
    expect(parseBackup(null)).toBeNull();
  });
});

describe("mergeById", () => {
  const existing = [{ id: "a", v: 1 }, { id: "b", v: 1 }];
  const incoming = [{ id: "b", v: 2 }, { id: "c", v: 2 }];

  it("adds new ids and keeps existing ones when not overwriting", () => {
    expect(mergeById(existing, incoming, false)).toEqual({
      list: [{ id: "a", v: 1 }, { id: "b", v: 1 }, { id: "c", v: 2 }],
      added: 1,
    });
  });

  it("replaces existing ids when overwriting", () => {
    expect(mergeById(existing, incoming, true)).toEqual({
      list: [{ id: "a", v: 1 }, { id: "b", v: 2 }, { id: "c", v: 2 }],
      added: 1,
    });
  });
});
