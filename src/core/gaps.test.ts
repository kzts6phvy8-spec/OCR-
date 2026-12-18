import { describe, expect, it } from "vitest";
import { fillGapsFromReadings } from "./gaps.ts";
import { emptyWarlordInput } from "./domain.ts";
import { makeExtraction } from "./testUtils.ts";

describe("画像の読み取り結果から、空いている項目を埋める", () => {
  it("空いている項目だけ埋め、入っている項目は変えない。武器覚醒後の文は前の欄に入れない", () => {
    const w = { ...emptyWarlordInput(), name: "木下藤吉郎", skill_desc: "手で直した奥義", has_awakening: true, has_weapon_awakening: true, awakening_after_weapon: "後の効果" };
    const readings = [
      makeExtraction({ name: "木下藤吉郎", skill: { name: "奥義", gauge: 2, desc: "読み取った奥義" } }),
      makeExtraction({ name: "木下藤吉郎", awakening: { visible: true, skill_name: null, priority: null, before_weapon_effect: "後の効果", weapon_awakening_visible: true, after_weapon_effect: "後の効果" } }),
      makeExtraction({ name: "木下藤吉郎", awakening: { visible: true, skill_name: null, priority: null, before_weapon_effect: "前の効果", weapon_awakening_visible: false, after_weapon_effect: null } }),
      makeExtraction({ name: "木下藤吉郎", talents: [{ star_level: 3, position: "2段目左", name: "", effect: "物理防御+30%", unlocked: true }] }),
    ];
    const r = fillGapsFromReadings(w, readings);
    expect(r.filled.skill_desc).toBe("手で直した奥義");
    expect(r.filled.skill_gauge).toBe(2);
    expect(r.filled.awakening_before_weapon).toBe("前の効果");
    expect(r.filled.talents.map((t) => t.star_level)).toEqual([3]);
    expect(r.labels).toContain("覚醒スキルの効果 (武器覚醒前)");
  });
});
