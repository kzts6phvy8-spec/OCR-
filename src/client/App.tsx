import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, BookOpen, Loader2, Database, Download, Save, ScanLine, Settings as SettingsIcon, Upload } from "lucide-react";
import { isPending, type OcrJob, type Warlord } from "../core/types.ts";
import { api } from "./lib/api.ts";
import { getQueueState, onQueueChange, resumeQueue, takeLostRecovered } from "./lib/queue.ts";
import { backfillSignatures } from "./lib/visual.ts";
import { logError } from "./lib/errorLog.ts";
import { activeModelLabel, bgActive, hasActiveKey, loadSettings, onSettingsChange, type Settings } from "./lib/settings.ts";
import { useToast } from "./lib/toast.tsx";
import { saveFile, today } from "./lib/share.ts";
import { UploadPanel } from "./components/UploadPanel.tsx";
import { WarlordGrid } from "./components/WarlordGrid.tsx";
import { WarlordDetail } from "./components/WarlordDetail.tsx";
import { DataPanel } from "./components/DataPanel.tsx";
import { SettingsPanel } from "./components/SettingsPanel.tsx";

type Tab = "zukan" | "upload" | "data" | "settings";

const TABS: { id: Tab; label: string; icon: typeof BookOpen }[] = [
  { id: "zukan", label: "武将図鑑", icon: BookOpen },
  { id: "upload", label: "スクショ解析", icon: ScanLine },
  { id: "data", label: "データ管理", icon: Database },
  { id: "settings", label: "設定", icon: SettingsIcon },
];

export default function App() {
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("zukan");
  const [warlords, setWarlords] = useState<Warlord[]>([]);
  const [loading, setLoading] = useState(true);
  const [jobs, setJobs] = useState<OcrJob[]>([]);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const knownStatus = useRef<Map<string, OcrJob["status"]> | null>(null);
  const knownLabel = useRef<Map<string, string> | null>(null);
  const sendingRef = useRef(0);

  const refreshWarlords = useCallback(async () => {
    try {
      setWarlords(await api.warlords());
    } catch (e) {
      toast("error", "武将一覧の読み込みに失敗しました", (e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  // 結果が続けて届く間は、図鑑の読み直しを 2 秒に 1 回までにまとめる (600 人以上を毎回読み直すと遅くなるため)
  const warlordTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshWarlordsSoon = useCallback(() => {
    if (warlordTimer.current) return;
    warlordTimer.current = setTimeout(() => {
      warlordTimer.current = null;
      void refreshWarlords();
    }, 2000);
  }, [refreshWarlords]);

  // バッチ (未完了が 0 になるまで) の集計。大量に解析してもトーストが溢れないよう、まとめて通知する
  const batchStats = useRef({ done: 0, merged: 0, failed: 0, warnings: 0 });

  const refreshJobs = useCallback(async () => {
    const list = await api.jobs();
    const prev = knownStatus.current;
    let changed = false;
    if (prev) {
      const stats = batchStats.current;
      const finishedNow: OcrJob[] = [];
      for (const job of list) {
        const before = prev.get(job.id);
        const finished = job.status === "done" || job.status === "error";
        if (before === undefined || before === job.status || !finished) continue;
        changed = true;
        finishedNow.push(job);
        if (job.status === "done") {
          stats.done++;
          if (job.merged) stats.merged++;
          if (job.warnings.length) stats.warnings++;
        } else stats.failed++;
      }
      // 少ない枚数なら 1 枚ずつ、多ければ失敗だけを知らせる
      const pending = list.filter((j) => isPending(j.status)).length;
      for (const job of finishedNow) {
        if (job.status === "error") {
          if (stats.failed <= 3) toast("error", `解析失敗: ${job.file_name}`, job.error ?? undefined);
        }
        else if (pending + finishedNow.length <= 3 && stats.done <= 3) {
          toast(
            job.warnings.length ? "warning" : "success",
            `${job.warlord_label} を${job.merged ? "統合更新" : "新規登録"}しました`,
            job.warnings.length ? job.warnings.join(" / ") : job.file_name,
          );
        }
      }
      if (pending === 0 && stats.done + stats.failed > 0 && finishedNow.length > 0) {
        toast(
          stats.failed ? "warning" : "success",
          `解析が完了しました (${stats.done + stats.failed} 枚)`,
          `成功 ${stats.done} 枚 (うち統合 ${stats.merged}) / 失敗 ${stats.failed} 枚${stats.warnings ? ` / 要確認 ${stats.warnings} 枚` : ""}`,
        );
        batchStats.current = { done: 0, merged: 0, failed: 0, warnings: 0 };
      }
    }
    // バックグラウンド解析: サーバーへの送信が終わった瞬間を知らせる (ここからはアプリを閉じてよい)
    const sendingNow = list.filter((j) => j.status === "queued" || j.status === "processing").length;
    const remoteNow = list.filter((j) => j.status === "remote").length;
    if (bgActive(loadSettings()) && sendingRef.current > 0 && sendingNow === 0 && remoteNow > 0) {
      toast("success", "送信完了！ アプリを閉じても大丈夫です", `サーバーで ${remoteNow} 枚を解析中。次に開いた時に結果を受け取ります`);
    }
    sendingRef.current = sendingNow;
    // 解析が終わった画面の保存先が変わった (名将の選び直しなど) 時も、図鑑の表示を読み直す
    const labels = new Map(list.map((j) => [j.id, `${j.warlord_id ?? ""}|${j.warlord_label ?? ""}`]));
    if (knownLabel.current && list.some((j) => j.status === "done" && knownLabel.current!.has(j.id) && knownLabel.current!.get(j.id) !== labels.get(j.id))) changed = true;
    knownLabel.current = labels;
    knownStatus.current = new Map(list.map((j) => [j.id, j.status]));
    setJobs(list);
    if (changed) refreshWarlordsSoon();
  }, [refreshWarlordsSoon, toast]);

  useEffect(() => {
    // 起動時の手直しと点検。1 つが失敗しても、ほかの手直しは続ける (失敗はエラーの記録に残す)
    const step = async (where: string, fn: () => Promise<void>) => {
      try {
        await fn();
      } catch (e) {
        logError(`起動時の手直し (${where})`, e instanceof Error ? e.message : String(e));
      }
    };
    void (async () => {
      // 天賦の並びのずれ (星 1・3・5・2・4) を、解放済み/未解放の並びから見分けて直す (AI なし)
      await step("天賦の並び", async () => {
        const r = await api.autoFixTalentOrder();
        if (r.fixed > 0 || r.cancelled > 0) {
          toast(
            "success",
            `${r.fixed} 人の天賦の並びを直しました`,
            `解放済みかどうかと効果の中身から見分けました (AI は使っていません)${r.cancelled ? `。いらなくなった読み直し ${r.cancelled} 件を取り消しました` : ""}`,
          );
          void refreshWarlords();
        }
      });
      // 名将の印を、すでにあるデータから付ける (AI なし)
      await step("名将", async () => {
        const meishoBefore = await api.meishoIds();
        // 頂点武将の名将 (名将の道) が名将修行の丸に入っていたら、名将の道の丸に移す
        await api.fixApexMeisho();
        const road = await api.fixMisreadAwakening();
        if (road > 0) toast("info", `名将修行と取り違えて入っていた「名将の道」の画面 ${road} 枚を、頂点武将に入れ直します`);
        const wrong = await api.fixMisassignedTraining();
        // 名将修行の丸 8 つへの入れ方を、入っている画面から決め直す (位置の読み違いで丸が空いていた分)
        await (await import("./lib/meishoSlots.ts")).recomputeAllMeishoTalents();
        if (wrong > 0) toast("info", `取り違えて入っていた名将修行の画面 ${wrong} 枚を見分け直します`, "読んだ追加天賦が、その名将のものと食い違っていました");
        const added = await api.markMeisho(meishoBefore);
        // 名将修行の決め直し・印の付け外しを、画面 (名将一覧の足りない丸など) に反映する
        void refreshWarlords();
        if (added.length === 0) return;
        toast(
          "success",
          `${added.length} 人に「名将」の印を付けました`,
          `${added.map((w) => `${w.is_special ? "【特】" : ""}${w.name} (${w.faction || "勢力未入力"})`).join("、")}。図鑑の「名将のみ」で絞り込めます`,
        );
      });
      // 武器覚醒前の効果の欄に、武器覚醒後の効果が入ってしまった武将を直す
      await step("覚醒スキル", async () => {
        const fixed = await api.fixAwakeningCopies();
        if (fixed.length === 0) return;
        void refreshWarlords();
        toast(
          "warning",
          `${fixed.length} 人の「武器覚醒前の効果」に、武器覚醒後の効果が入っていたので空にしました`,
          `${fixed.slice(0, 5).map((w) => w.name).join("、")}${fixed.length > 5 ? " ほか" : ""}。その武将の画面で「再解析」を押すと、武器覚醒前の画面から読み直します`,
        );
      });
      // 同じスクショが 2 重に登録された画像を 1 枚にまとめる
      await step("画像の重なり", async () => {
        const r = await api.dedupeImages();
        if (r.images === 0) return;
        toast("success", `同じスクショが 2 重に登録されていた ${r.warlords} 人から、重なった画像 ${r.images} 枚を外しました`);
        void refreshWarlords();
      });
      // 特異武将として登録されてしまった姫武将を通常に戻す
      await step("姫武将", async () => {
        const n = await api.fixHimeSpecial();
        if (n === 0) return;
        toast("success", `特異武将になっていた姫武将 ${n} 人を、姫武将 (特異ではない) に直しました`);
        void refreshWarlords();
      });
      // 古い表記の優先度を新しい表記 (甲・1 など) に直し、天賦・兵種の書き方をそろえる
      await step("優先度・書き方", async () => {
        const { updated, unmatched, rewritten } = await api.fillPriorities();
        if (rewritten > 0) void refreshWarlords();
        if (updated === 0) return;
        toast(
          "success",
          `${updated} 人の覚醒スキルの優先度を、発動条件から新しい表記に直しました`,
          unmatched ? `発動条件が一覧に無かった ${unmatched} 人は、そのままです (武将の編集画面で直せます)` : undefined,
        );
        void refreshWarlords();
      });
      // 鬼憑武将の連携スキルを、同じシーズンの組の鬼に広める
      await step("鬼の連携スキル", async () => {
        const n = await api.shareAllOniSynergies();
        if (n === 0) return;
        toast("success", `鬼憑武将の連携スキルを ${n} 人分整えました`, "混ざっていた通常・特異武将の連携を取り除き、同じ組の鬼の連携を入れました");
        void refreshWarlords();
      });
      // 自動点検 (結果は「データ管理」に出る)
      await step("自動点検", async () => {
        const r = await api.runHealthCheck();
        const many = r.warnings.filter((i) => i.kind === "too_many_images").length;
        const single = r.warnings.filter((i) => i.kind === "single_image").length;
        const oni = r.warnings.filter((i) => i.kind === "oni_group_incomplete").length;
        if (many || single || oni) {
          toast(
            "warning",
            `自動点検: ${[many && `画像が 7 枚以上 ${many} 人`, single && `画像が 1 枚だけ ${single} 人`, oni && `鬼の組の未登録 ${oni} 件`].filter(Boolean).join(" / ")}`,
            "「データ管理」タブの「自動点検」で見られます",
          );
        }
      });
      // 立ち絵の見比べを速くするため、まだ指紋の無い登録画像の指紋を少しずつ作る
      await step("立ち絵の指紋", () => backfillSignatures());
    })();
  }, [refreshWarlords, toast]);

  useEffect(() => {
    void refreshWarlords();
    void refreshJobs().then(() => resumeQueue());
    const offQueue = onQueueChange(() => {
      void refreshJobs();
      const lost = takeLostRecovered();
      if (lost > 0) toast("warning", `サーバーから消えていた依頼 ${lost} 枚を送り直しました`, "サーバーに解析待ちも受け取り待ちも無いのに、アプリでは解析待ちのままでした。送り直したので、また解析が進みます");
    });
    const offSettings = onSettingsChange(setSettings);
    return () => {
      offQueue();
      offSettings();
    };
  }, [refreshWarlords, refreshJobs]);

  const exportTxt = async () => {
    if (warlords.length === 0) return toast("info", "まだ武将が登録されていません");
    await saveFile(await api.exportText(), `warlords-${today()}.txt`, "戦国布武 武将図鑑");
  };
  const backup = async () => {
    // 武将が多いと画像込みでは巨大になるため、100 件を超えたら画像なし (画像込みはデータ管理から選べる)
    await saveFile(await api.exportData(warlords.length <= 100), `warlords-${today()}.json`, "戦国布武 武将図鑑 バックアップ");
  };

  const openWarlord = warlords.find((w) => w.id === openId) ?? null;
  const activeCount = jobs.filter((j) => isPending(j.status)).length;

  const badge = (id: Tab) =>
    id === "upload" && activeCount > 0 ? (
      <span className="absolute -top-1.5 -right-1.5 grid min-w-5 place-items-center rounded-full bg-hi-500 px-1 text-[10px] font-bold text-white">
        {activeCount}
      </span>
    ) : null;

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-ebony-700/80 bg-ebony-950/85 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center gap-x-3 px-4 py-3 sm:gap-x-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid size-10 place-items-center rounded-md border border-gold-600/60 bg-gradient-to-b from-hi-600 to-hi-800 font-serif text-xl font-extrabold text-gold-300 shadow-lg">
              武
            </div>
            <div className="leading-tight">
              <h1 className="gold-text font-serif text-lg font-extrabold tracking-wider whitespace-nowrap sm:text-xl">武将図鑑</h1>
              <p className="text-[11px] whitespace-nowrap text-ash">
                <span className="font-bold text-shu-300">{warlords.length}</span> 件保存済
              </p>
            </div>
          </div>
          <div className="ml-auto flex items-center gap-1.5 sm:order-last sm:ml-0">
            <button
              onClick={exportTxt}
              className="flex items-center gap-1 rounded-xl bg-gradient-to-b from-shu-400 to-shu-600 px-3 py-2 text-sm font-bold text-white"
              title="全武将をテキストで保存"
            >
              <Download className="size-4" /> .txt
            </button>
            <button onClick={backup} className="rounded-xl border border-ebony-600 p-2 text-gold-400" title="バックアップを保存" aria-label="バックアップを保存">
              <Save className="size-5" />
            </button>
            <button onClick={() => setTab("data")} className="rounded-xl border border-ebony-600 p-2 text-ash" title="バックアップから復元" aria-label="バックアップから復元">
              <Upload className="size-5" />
            </button>
          </div>
          <nav className="ml-auto hidden gap-1 rounded-lg border border-ebony-700 bg-ebony-900 p-1 sm:flex">
            {TABS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`relative flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  tab === id ? "bg-gradient-to-b from-gold-500 to-gold-600 text-ebony-950 shadow" : "text-ash hover:bg-ebony-800 hover:text-washi"
                }`}
              >
                <Icon className="size-4" />
                {label}
                {badge(id)}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <ReceivingBanner />

      {!hasActiveKey(settings) && tab !== "settings" && (
        <div className="mx-auto mt-4 w-full max-w-7xl px-4">
          <button
            onClick={() => setTab("settings")}
            className="flex w-full items-center gap-2 rounded-lg border border-hi-600/60 bg-hi-800/40 px-4 py-2 text-left text-sm text-hi-400"
          >
            <AlertTriangle className="size-4 shrink-0" />
            AI 解析を使うには API キーの登録が必要です (Gemini なら無料枠あり)。タップして設定 →
          </button>
        </div>
      )}

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] sm:pb-6">
        {tab === "zukan" && (
          <WarlordGrid
            warlords={warlords}
            loading={loading}
            onOpen={setOpenId}
            onCreate={() => setCreating(true)}
            onGoUpload={() => setTab("upload")}
            onChanged={refreshWarlords}
          />
        )}
        {tab === "upload" && (
          <UploadPanel jobs={jobs} warlords={warlords} model={activeModelLabel(settings)} hasApiKey={hasActiveKey(settings)} onOpenWarlord={setOpenId} />
        )}
        {tab === "data" && <DataPanel count={warlords.length} warlords={warlords} onImported={refreshWarlords} onOpenWarlord={setOpenId} />}
        {tab === "settings" && <SettingsPanel settings={settings} />}
      </main>

      {/* iPhone 用の下部タブバー */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-ebony-700 bg-ebony-950/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`flex flex-col items-center gap-0.5 py-2 text-[10px] ${tab === id ? "text-gold-400" : "text-ash"}`}
          >
            <span className="relative">
              <Icon className="size-6" />
              {badge(id)}
            </span>
            {label}
          </button>
        ))}
      </nav>

      {(openWarlord || creating) && (
        <WarlordDetail
          warlord={creating ? null : openWarlord}
          allWarlords={warlords}
          onClose={() => {
            setOpenId(null);
            setCreating(false);
          }}
          onSaved={(w) => {
            setCreating(false);
            setOpenId(w.id);
            void refreshWarlords();
          }}
          onDeleted={() => {
            setOpenId(null);
            void refreshWarlords();
          }}
          onOpenOther={(id) => {
            setCreating(false);
            setOpenId(id);
          }}
        />
      )}
    </div>
  );
}

/** サーバーの解析結果を図鑑に反映している間の進み具合 (どのタブでも見えるように上に出す) */
function ReceivingBanner() {
  const [r, setR] = useState(() => getQueueState().receiving);
  useEffect(() => {
    const off = onQueueChange(() => setR(getQueueState().receiving));
    return () => void off();
  }, []);
  if (!r) return null;
  return (
    <div className="mx-auto mt-3 flex w-full max-w-7xl items-center gap-2 px-4 text-xs text-sky-300">
      <Loader2 className="size-3.5 shrink-0 animate-spin" />
      <span>
        サーバーの解析結果を図鑑に反映しています ({r.done} / {r.total} 枚)。終わるまでアプリを開いたままにしてください
      </span>
    </div>
  );
}
