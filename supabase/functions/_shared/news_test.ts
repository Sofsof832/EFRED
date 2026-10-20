// Deno tests for news.ts (KI-Vorschläge headlines). Run from the repo root:
//   deno test supabase/functions/_shared/news_test.ts
// No network: everything here is parsing and selection.
import { strict as assert } from "node:assert";
import {
  cleanText, decodeEntities, DEFAULT_FEEDS, feedsFromEnv, normalizeTitle, parseFeed, selectHeadlines, utcDay,
  type FeedConfig, type Headline,
} from "./news.ts";

const feed: FeedConfig = { id: "t", name: "Test", url: "https://example.com/rss", lane: 1, lang: "en" };

Deno.test("parseFeed: RSS 2.0 with CDATA, entities and an http link", () => {
  const xml = `<?xml version="1.0"?><rss><channel><title>x</title>
    <item><title><![CDATA[Talks &amp; ceasefire]]></title><link>http://example.com/a?x=1&amp;y=2</link>
      <description>&lt;p&gt;Leaders &quot;agree&quot;&lt;/p&gt;</description><pubDate>Mon, 19 Oct 2026 08:00:00 GMT</pubDate></item>
    <item><title>No link</title></item>
  </channel></rss>`;
  const items = parseFeed(xml, feed);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "Talks & ceasefire");
  assert.equal(items[0].link, "https://example.com/a?x=1&y=2");
  assert.equal(items[0].summary, 'Leaders "agree"');
  assert.equal(items[0].publishedAt, "2026-10-19T08:00:00.000Z");
  assert.equal(items[0].lane, 1);
});

Deno.test("parseFeed: RDF (dc:date) and Atom (rel=alternate)", () => {
  const rdf = `<rdf:RDF><item rdf:about="https://dw.com/x"><title>DW Titel</title><link>https://dw.com/x</link>
    <dc:date>2026-10-19T06:30:00Z</dc:date></item></rdf:RDF>`;
  assert.equal(parseFeed(rdf, feed)[0].publishedAt, "2026-10-19T06:30:00.000Z");
  const atom = `<feed><entry><title>Atom title</title><link rel="self" href="https://h.de/self"/>
    <link rel="alternate" href="https://h.de/story"/><updated>2026-10-19T05:00:00Z</updated>
    <summary>Kurz</summary></entry></feed>`;
  const [e] = parseFeed(atom, feed);
  assert.equal(e.link, "https://h.de/story");
  assert.equal(e.summary, "Kurz");
});

Deno.test("parseFeed: guid fallback, non-https links are dropped", () => {
  const xml = `<rss><item><title>Guid only</title><guid>https://g.com/1</guid></item>
    <item><title>FTP</title><link>ftp://x.com/1</link></item></rss>`;
  const items = parseFeed(xml, feed);
  assert.deepEqual(items.map((i) => i.link), ["https://g.com/1"]);
});

Deno.test("decodeEntities / cleanText", () => {
  assert.equal(decodeEntities("&#x627;&#1604;&amp;"), "ال&");
  assert.equal(decodeEntities("&bogus; &#0;"), "&bogus; &#0;");
  assert.equal(cleanText("  <b>a</b>\n\n b  "), "a b");
});

Deno.test("feedsFromEnv: only https feeds with a valid lane and language, else defaults", () => {
  assert.equal(feedsFromEnv(undefined), DEFAULT_FEEDS);
  assert.equal(feedsFromEnv("not json"), DEFAULT_FEEDS);
  assert.equal(feedsFromEnv(JSON.stringify([{ id: "x", name: "X", url: "http://x.com", lane: 1, lang: "en" }])), DEFAULT_FEEDS);
  const ok = feedsFromEnv(JSON.stringify([
    { id: "x", name: "X", url: "https://x.com/rss", lane: 2, lang: "ar" },
    { id: "y", name: "Y", url: "https://y.com/rss", lane: 4, lang: "en" },
  ]));
  assert.deepEqual(ok.map((f) => f.id), ["x"]);
  for (const f of DEFAULT_FEEDS) assert.ok(f.url.startsWith("https://"), f.id);
});

const h = (over: Partial<Headline>): Headline => ({
  feedId: "a", source: "A", lane: 1, lang: "en", title: "t", link: "https://a.com/1", summary: "", publishedAt: null, ...over,
});

Deno.test("selectHeadlines: fresh first, age cap, per-feed and per-lane caps, de-duplicated", () => {
  const now = new Date("2026-10-19T12:00:00Z");
  const iso = (hoursAgo: number) => new Date(now.getTime() - hoursAgo * 3600_000).toISOString();
  const all = [
    h({ title: "Old story", link: "https://a.com/old", publishedAt: iso(50) }),
    h({ title: "Newest story", link: "https://a.com/new", publishedAt: iso(1) }),
    h({ title: "Newest  STORY!", link: "https://b.com/dup", feedId: "b", publishedAt: iso(2) }),
    h({ title: "Second", link: "https://a.com/2", publishedAt: iso(3) }),
    h({ title: "Third", link: "https://a.com/3", publishedAt: iso(4) }),
    h({ title: "Undated", link: "https://a.com/u", feedId: "c" }),
    h({ title: "Future", link: "https://a.com/f", publishedAt: new Date(now.getTime() + 5 * 3600_000).toISOString() }),
    h({ title: "Sport", link: "https://s.com/1", lane: 2, feedId: "s", publishedAt: iso(1) }),
    h({ title: "Already drafted", link: "https://a.com/d", feedId: "d", publishedAt: iso(1) }),
  ];
  const out = selectHeadlines(all, {
    now, maxAgeHours: 36, perFeed: 2, perLane: { 1: 3, 2: 5, 3: 5 },
    usedLinks: new Set(), usedTitles: new Set([normalizeTitle("Already drafted")]),
  });
  assert.deepEqual(out.map((x) => x.title), ["Newest story", "Sport", "Second", "Undated"]);
});

Deno.test("utcDay counts UTC days", () => {
  const d = new Date("2026-10-19T23:30:00-02:00"); // already the 20th in UTC
  assert.equal(utcDay(d), "2026-10-20");
  assert.equal(utcDay(d, 3), "2026-10-23");
});
