import { useState } from "react";
import { ScanSearch } from "lucide-react";
import { api } from "../lib/api.ts";
import { useToast } from "../lib/toast.tsx";
import type { Warlord } from "../../core/types.ts";

// 「データ管理」の点検: 画像には写っていて読み取れているのに、武将のデータに入っていない項目を探して埋める

type Result = Awaited<ReturnType<typeof api.findReadingGaps>>;

const nameOf = (w: Warlord) => `${w.is_special ? "【特】" : ""}${w.name} (${w.faction || "勢力未入力"})`;

export function ReadingGapPanel({ onChanged, onOpenWarlord }: { onChanged: () => void; onOpenWarlord: (id: string) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  const check = async () => {
    setBusy(true);
    try {
      setResult(await api.findReadingGaps());
    } catch (e) {
      toast("error", "点検できませんでした", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const fill = async () => {
    if (!result?.gaps.length) return;
    setBusy(true);
    try {
      const n = await api.fillReadingGaps(result.gaps.map((g) => g.warlord.id));
      toast("success", `${n} 人の空いていた項目を、画像の読み取り結果から埋めました`, "AI は使っていません。すでに入っていた項目は変えていません");
      onChanged();
      setResult(await api.findReadingGaps());
    } finally {
      setBusy(false);
    }
  };

  const reanalyze = async () => {
    if (!result?.stale.length) return;
    const images = result.stale.reduce((a, s) => a + s.images, 0);
    if (!confirm(`${result.stale.length} 人の画像 ${images} 枚を、AI でもう一度読み取りますか？\nAI に ${images} 回問い合わせます (無料枠を使います)。`)) return;
    setBusy(true);
    try {
      for (const s of result.stale) await api.reanalyzeWarlord(s.warlord.id);
      toast("info", `${result.stale.length} 人の再解析を始めました`, "「スクショ解析」タブで進み具合を見られます");
      setResult(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel p-5 md:col-span-2">
      <h2 className="mb-1 flex items-center gap-2 font-serif text-lg font-bold text-gold-400">
        <ScanSearch className="size-5" /> 画像と照らし合わせて点検
      </h2>
      <p className="mb-3 text-sm text-ash">
        全武将を、登録してある画像の読み取り結果と照らし合わせます。画像からは読み取れているのに、データに入っていない項目 (覚醒スキルの効果・天賦・兵種など) を見つけて埋めます。AI は使いません。
      </p>
      <button
        onClick={() => void check()}
        disabled={busy}
        className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-b from-gold-500 to-gold-600 px-4 py-2 font-bold text-ebony-950 disabled:opacity-50"
      >
        <ScanSearch className="size-4" /> {busy ? "点検しています…" : "点検する"}
      </button>
      {result && (
        <div className="mt-4 space-y-4 text-sm">
          {result.gaps.length === 0 ? (
            <p className="text-emerald-300">画像から読み取れているのにデータに入っていない項目はありませんでした。</p>
          ) : (
            <div>
              <p className="mb-2 font-bold text-gold-300">埋められる武将: {result.gaps.length} 人</p>
              <ul className="scroll-thin max-h-72 space-y-1 overflow-y-auto">
                {result.gaps.map((g) => (
                  <li key={g.warlord.id}>
                    <button onClick={() => onOpenWarlord(g.warlord.id)} className="text-left underline decoration-ebony-600">
                      {nameOf(g.warlord)}
                    </button>
                    <span className="ml-1 text-xs text-ash">: {g.labels.join("、")}</span>
                  </li>
                ))}
              </ul>
              <button onClick={() => void fill()} disabled={busy} className="mt-2 rounded-lg border border-gold-600/60 px-3 py-1.5 font-bold text-gold-300 disabled:opacity-50">
                まとめて埋める (AI は使いません)
              </button>
            </div>
          )}
          {result.stale.length > 0 && (
            <div>
              <p className="mb-1 font-bold text-amber-200">読み取り結果が残っていない画像がある、足りない項目のある武将: {result.stale.length} 人</p>
              <p className="mb-2 text-xs text-ash">前の版で取り込んだ画像などは読み取り結果が残っていないので、AI で読み直さないと埋まらないかもしれません。</p>
              <ul className="scroll-thin max-h-48 space-y-1 overflow-y-auto">
                {result.stale.map((s) => (
                  <li key={s.warlord.id}>
                    <button onClick={() => onOpenWarlord(s.warlord.id)} className="text-left underline decoration-ebony-600">
                      {nameOf(s.warlord)}
                    </button>
                    <span className="ml-1 text-xs text-ash">: {s.missing.join("、")}</span>
                  </li>
                ))}
              </ul>
              <button onClick={() => void reanalyze()} disabled={busy} className="mt-2 rounded-lg border border-amber-400/60 px-3 py-1.5 font-bold text-amber-200 disabled:opacity-50">
                まとめて再解析 (AI を使います)
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
