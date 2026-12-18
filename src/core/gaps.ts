// 画像には写っていて読み取れているのに、武将のデータに入っていない項目を見つけて埋める。
// 画像ごとの読み取り結果 (保存してある) と武将のデータを比べるだけなので、AI は使わない。

import { extractionToPatch, mergeSynergies, normText, normalizeInput } from "./domain.ts";
import type { OcrExtraction } from "./ocrSchema.ts";
import type { WarlordInput } from "./types.ts";

const TEXT_FIELDS = [
  ["skill_name", "奥義スキル名"],
  ["skill_desc", "奥義スキルの効果"],
  ["awakening_skill_name", "覚醒スキル名"],
  ["awakening_priority", "覚醒スキルの優先度"],
  ["awakening_before_weapon", "覚醒スキルの効果 (武器覚醒前)"],
  ["awakening_after_weapon", "武器覚醒後の効果"],
  ["passive_skill", "受動スキル"],
  ["growth_total", "成長値の合計"],
  ["rarity", "レア度"],
  ["title_alias", "二つ名"],
  ["attack_growth", "攻の成長率"],
  ["defense_growth", "防の成長率"],
  ["stratagem_growth", "計の成長率"],
  ["troops_growth", "兵の成長率"],
] as const;

const NUMBER_FIELDS = [
  ["skill_gauge", "奥義ゲージ"],
  ["attack_base", "攻"],
  ["defense_base", "防"],
  ["stratagem_base", "計"],
  ["troops_base", "兵"],
] as const;

const same = (a: string | undefined, b: string | undefined) => {
  const n = (t: string | undefined) => (t ?? "").normalize("NFKC").replace(/[\s.,、。・]/g, "");
  return Boolean(n(a)) && n(a) === n(b);
};

export interface GapResult {
  /** 埋められる項目の名前 (例: 「覚醒スキルの効果 (武器覚醒前)」「天賦 星3」) */
  labels: string[];
  /** 埋めた後のデータ (埋める項目が無ければ元のまま) */
  filled: WarlordInput;
}

/**
 * 武将の空いている項目を、その武将の画像の読み取り結果から埋める。すでに入っている項目は変えない
 * (手で直した内容を消さないように)。
 */
export function fillGapsFromReadings(w: WarlordInput, readings: OcrExtraction[]): GapResult {
  const out: WarlordInput = { ...w, talents: [...w.talents], troop_variants: [...w.troop_variants], synergy_skills: [...w.synergy_skills] };
  const labels = new Set<string>();
  for (const ext of readings) {
    const p = extractionToPatch(ext);
    for (const [key, label] of TEXT_FIELDS) {
      const next = (p as Record<string, unknown>)[key];
      if (typeof next !== "string" || !next.trim()) continue;
      const cur = (out as unknown as Record<string, unknown>)[key];
      if (typeof cur === "string" && cur.trim()) continue;
      // 武器覚醒後の効果を、武器覚醒前の欄に入れない
      if (key === "awakening_before_weapon" && same(next, p.awakening_after_weapon || out.awakening_after_weapon)) continue;
      (out as unknown as Record<string, unknown>)[key] = next;
      labels.add(label);
    }
    for (const [key, label] of NUMBER_FIELDS) {
      const next = (p as Record<string, unknown>)[key];
      if (typeof next !== "number" || !next) continue;
      if ((out as unknown as Record<string, number>)[key]) continue;
      (out as unknown as Record<string, unknown>)[key] = next;
      labels.add(label);
    }
    if (p.has_awakening && !out.has_awakening) out.has_awakening = true;
    if (p.has_weapon_awakening && !out.has_weapon_awakening) {
      out.has_weapon_awakening = true;
      labels.add("専用武器覚醒あり");
    }
    // 天賦: 入っていない星だけ
    for (const t of p.talents ?? []) {
      if (!/\d/.test(t.effect) || out.talents.some((x) => x.star_level === t.star_level && /\d/.test(x.effect))) continue;
      out.talents = [...out.talents.filter((x) => x.star_level !== t.star_level), t].sort((a, b) => a.star_level - b.star_level);
      labels.add(`天賦 星${t.star_level}`);
    }
    // 兵種: 入っていない兵種だけ
    for (const v of p.troop_variants ?? []) {
      if (out.troop_variants.some((x) => normText(x) === normText(v))) continue;
      out.troop_variants.push(v);
      labels.add("兵種");
    }
    // 連携スキル: 入っていない行だけ (同じ相手でも効果が違えば別の行)
    if (p.synergy_skills?.length) {
      const merged = mergeSynergies(out.synergy_skills, p.synergy_skills);
      if (merged.length > out.synergy_skills.length) {
        out.synergy_skills = merged;
        labels.add("連携スキル");
      }
    }
  }
  return { labels: [...labels], filled: labels.size ? normalizeInput(out) : w };
}
