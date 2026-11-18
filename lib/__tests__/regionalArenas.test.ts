import { describe, it, expect } from "@jest/globals";
import { readFileSync } from "fs";
import { join } from "path";
import { arenasForPlay, regionFrom, REGIONAL_ARENAS, ALL_ARENAS } from "../regionalArenas";
import { ARENAS } from "../arenas";
import { CategoryColors } from "../../constants/design";

const ids = (list: { id: string }[]) => list.map((a) => a.id);

describe("regional arenas", () => {
  it("region from time zone first, then locale", () => {
    expect(regionFrom("Asia/Riyadh", "de-DE")).toBe("gulf");
    expect(regionFrom("Europe/Berlin", "ar-SY")).toBe("dach");
    expect(regionFrom("America/New_York", "ar-JO")).toBe("levant");
    expect(regionFrom("America/New_York", "en-US")).toBeNull();
    expect(regionFrom(null, null)).toBeNull();
  });

  it("order: mixed, active season, own region, regular arenas, other regions", () => {
    const list = ids(arenasForPlay("levant", ["ramadan"]));
    expect(list[0]).toBe("mixed");
    expect(list[1]).toBe("ramadan");
    expect(list[2]).toBe("region_levant");
    expect(list.slice(3, 3 + ARENAS.length - 1)).toEqual(ids(ARENAS).slice(1));
    expect(list.slice(-2)).toEqual(["region_gulf", "region_dach"]);
  });

  it("no Ramadan deck outside the season; no own deck without a region", () => {
    const list = ids(arenasForPlay(null, []));
    expect(list).not.toContain("ramadan");
    expect(list[1]).toBe(ids(ARENAS)[1]);
    expect(list).toHaveLength(ARENAS.length + REGIONAL_ARENAS.length - 1);
  });

  it("every deck has a card color and a seeded category in the SQL", () => {
    const sql = readFileSync(join(__dirname, "../../supabase/sql/regional_cards.sql"), "utf8");
    for (const a of REGIONAL_ARENAS) {
      expect(CategoryColors[a.id]).toBeDefined();
      expect(sql).toContain(`('${a.id}', '`);
    }
    expect(new Set(ids(ALL_ARENAS)).size).toBe(ALL_ARENAS.length);
  });
});
