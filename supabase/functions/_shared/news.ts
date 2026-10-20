// supabase/functions/_shared/news.ts
// Headlines for the KI-Vorschläge (world-drafts): fetch a few public RSS /
// Atom / RDF feeds, parse them without any XML library, keep the fresh
// ones, de-duplicate. Pure functions except fetchFeeds().
//
// Only the headline, its link, a short summary and the date go to the
// model — never anything about EFRED's users.

export type Lane = 1 | 2 | 3; // 1 Welt heute · 2 Sport & Stars · 3 KI & Zukunft

export interface FeedConfig {
  id: string;
  name: string; // shown as "Quelle" on the card
  url: string;
  lane: Lane;
  lang: "de" | "ar" | "en";
}

// Several languages and outlets on purpose: the drafts should not see the
// world through one newsroom. Override without a deploy via the
// NEWS_FEEDS secret (JSON array of FeedConfig).
export const DEFAULT_FEEDS: FeedConfig[] = [
  { id: "bbc-world", name: "BBC", url: "https://feeds.bbci.co.uk/news/world/rss.xml", lane: 1, lang: "en" },
  { id: "bbc-arabic", name: "BBC عربي", url: "https://feeds.bbci.co.uk/arabic/rss.xml", lane: 1, lang: "ar" },
  { id: "dw-de", name: "DW", url: "https://rss.dw.com/rdf/rss-de-all", lane: 1, lang: "de" },
  { id: "dw-ar", name: "DW عربية", url: "https://rss.dw.com/rdf/rss-ar-all", lane: 1, lang: "ar" },
  { id: "tagesschau", name: "tagesschau", url: "https://www.tagesschau.de/xml/rss2/", lane: 1, lang: "de" },
  { id: "aljazeera-en", name: "Al Jazeera", url: "https://www.aljazeera.com/xml/rss/all.xml", lane: 1, lang: "en" },
  { id: "bbc-sport", name: "BBC Sport", url: "https://feeds.bbci.co.uk/sport/rss.xml", lane: 2, lang: "en" },
  { id: "kicker", name: "kicker", url: "https://newsfeed.kicker.de/news/aktuell", lane: 2, lang: "de" },
  { id: "bbc-culture", name: "BBC", url: "https://feeds.bbci.co.uk/news/entertainment_and_arts/rss.xml", lane: 2, lang: "en" },
  { id: "verge-ai", name: "The Verge", url: "https://www.theverge.com/rss/ai-artificial-intelligence/index.xml", lane: 3, lang: "en" },
  { id: "bbc-tech", name: "BBC", url: "https://feeds.bbci.co.uk/news/technology/rss.xml", lane: 3, lang: "en" },
  { id: "heise", name: "heise", url: "https://www.heise.de/rss/heise-top-atom.xml", lane: 3, lang: "de" },
];

export function feedsFromEnv(raw: string | undefined | null): FeedConfig[] {
  if (!raw) return DEFAULT_FEEDS;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_FEEDS;
    const ok = parsed.filter((f) =>
      f && typeof f.id === "string" && typeof f.name === "string" && typeof f.url === "string" &&
      f.url.startsWith("https://") && [1, 2, 3].includes(f.lane) && ["de", "ar", "en"].includes(f.lang)
    ) as FeedConfig[];
    return ok.length > 0 ? ok : DEFAULT_FEEDS;
  } catch {
    return DEFAULT_FEEDS;
  }
}

export interface Headline {
  feedId: string;
  source: string;
  lane: Lane;
  lang: "de" | "ar" | "en";
  title: string;
  link: string;
  summary: string;
  publishedAt: string | null; // ISO
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[code.toLowerCase()] ?? m;
  });
}

export function cleanText(s: string): string {
  const noCdata = s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  // Entities first (an encoded "&lt;p&gt;" becomes a tag), then strip tags.
  return decodeEntities(noCdata).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function firstTag(block: string, names: string[]): string | null {
  for (const name of names) {
    const re = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i");
    const m = re.exec(block);
    if (m) return m[1];
  }
  return null;
}

function atomLink(block: string): string | null {
  const links = [...block.matchAll(/<link\b([^>]*)\/?>/gi)].map((m) => m[1]);
  const pick = links.find((a) => /rel=["']alternate["']/i.test(a)) ?? links.find((a) => !/rel=/i.test(a)) ?? links[0];
  const href = pick ? /href=["']([^"']+)["']/i.exec(pick)?.[1] : null;
  return href ? decodeEntities(href) : null;
}

function toIso(raw: string | null): string | null {
  if (!raw) return null;
  const d = new Date(cleanText(raw));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

// RSS 2.0 <item>, RSS 1.0/RDF <item rdf:about>, Atom <entry>.
export function parseFeed(xml: string, feed: FeedConfig): Headline[] {
  const out: Headline[] = [];
  const blocks = [
    ...[...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map((m) => ({ atom: false, body: m[1] })),
    ...[...xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)].map((m) => ({ atom: true, body: m[1] })),
  ];
  for (const b of blocks) {
    const title = cleanText(firstTag(b.body, ["title"]) ?? "");
    let link = b.atom ? atomLink(b.body) : cleanText(firstTag(b.body, ["link"]) ?? "");
    if (!link && !b.atom) link = atomLink(b.body); // some RSS feeds use <link href>
    if (!link) {
      const guid = cleanText(firstTag(b.body, ["guid"]) ?? "");
      if (/^https:\/\//i.test(guid)) link = guid;
    }
    if (!title || !link) continue;
    link = link.trim();
    if (link.startsWith("http://")) link = "https://" + link.slice("http://".length);
    if (!/^https:\/\/[^\s]+$/i.test(link) || link.length > 500) continue;
    const summary = cleanText(firstTag(b.body, ["description", "summary", "content", "content:encoded"]) ?? "").slice(0, 400);
    const publishedAt = toIso(firstTag(b.body, ["pubDate", "dc:date", "published", "updated"]));
    out.push({
      feedId: feed.id, source: feed.name, lane: feed.lane, lang: feed.lang,
      title: title.slice(0, 300), link, summary, publishedAt,
    });
  }
  return out;
}

export function normalizeTitle(t: string): string {
  return t.toLowerCase().replace(/[\p{P}\p{S}]+/gu, " ").replace(/\s+/g, " ").trim();
}

export interface SelectOptions {
  now: Date;
  maxAgeHours: number;
  perFeed: number;
  perLane: Record<Lane, number>;
  usedLinks: Set<string>;
  usedTitles: Set<string>; // normalizeTitle() of headlines already drafted
}

// Fresh first; undated items only after dated ones and never beyond the
// age cap's double; one entry per normalized title/link.
export function selectHeadlines(all: Headline[], o: SelectOptions): Headline[] {
  const cutoff = o.now.getTime() - o.maxAgeHours * 3600_000;
  const seenTitle = new Set<string>(o.usedTitles);
  const seenLink = new Set<string>(o.usedLinks);
  const fresh = all
    .filter((h) => (h.publishedAt ? Date.parse(h.publishedAt) >= cutoff && Date.parse(h.publishedAt) <= o.now.getTime() + 3600_000 : true))
    .sort((a, b) => (b.publishedAt ? Date.parse(b.publishedAt) : 0) - (a.publishedAt ? Date.parse(a.publishedAt) : 0));
  const perFeedCount = new Map<string, number>();
  const perLaneCount = new Map<Lane, number>();
  const out: Headline[] = [];
  for (const h of fresh) {
    const nt = normalizeTitle(h.title);
    if (!nt || seenTitle.has(nt) || seenLink.has(h.link)) continue;
    const f = perFeedCount.get(h.feedId) ?? 0;
    const l = perLaneCount.get(h.lane) ?? 0;
    if (f >= o.perFeed || l >= o.perLane[h.lane]) continue;
    seenTitle.add(nt);
    seenLink.add(h.link);
    perFeedCount.set(h.feedId, f + 1);
    perLaneCount.set(h.lane, l + 1);
    out.push(h);
  }
  return out;
}

export async function fetchFeeds(
  feeds: FeedConfig[],
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 8000,
): Promise<{ headlines: Headline[]; failed: string[] }> {
  const results = await Promise.allSettled(feeds.map(async (feed) => {
    const res = await fetchImpl(feed.url, {
      headers: { "user-agent": "efred-world-drafts/1.0 (+https://sofsof832.github.io/EFRED/)", accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, */*" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`${feed.id}: HTTP ${res.status}`);
    const text = await res.text();
    return parseFeed(text.slice(0, 2_000_000), feed);
  }));
  const headlines: Headline[] = [];
  const failed: string[] = [];
  results.forEach((r, i) => {
    if (r.status === "fulfilled") headlines.push(...r.value);
    else failed.push(feeds[i].id);
  });
  return { headlines, failed };
}

export async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// UTC calendar day, the same calendar the database's current_date uses.
export function utcDay(d: Date, addDays = 0): string {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + addDays));
  return x.toISOString().slice(0, 10);
}
