import { useRef, useState } from "react";
import { Download, FileJson, FileText, Images, Trash2, Upload } from "lucide-react";
import { api } from "../lib/api.ts";
import { useToast } from "../lib/toast.tsx";
import { saveFile, today } from "../lib/share.ts";
import { HealthPanel } from "./HealthPanel.tsx";
import { OniSeasonPanel } from "./OniSeasonPanel.tsx";
import { MeishoPanel } from "./MeishoPanel.tsx";
import { UpdatePanel } from "./UpdatePanel.tsx";
import { ReadingGapPanel } from "./ReadingGapPanel.tsx";
import type { Warlord } from "../../core/types.ts";

export function DataPanel({
  count,
  warlords,
  onImported,
  onOpenWarlord,
}: {
  count: number;
  warlords: Warlord[];
  onImported: () => void;
  onOpenWarlord: (id: string) => void;
}) {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<"merge" | "replace">("merge");
  const [withImages, setWithImages] = useState(count <= 100);
  const [busy, setBusy] = useState(false);
  const [artProgress, setArtProgress] = useState<string | null>(null);
  // まとめた ZIP は、保存画面を閉じてしまっても作り直さずにもう一度保存できるように持っておく
  const [artZips, setArtZips] = useState<{ blob: Blob; name: string }[]>([]);
  const saveArtZip = (zip: { blob: Blob; name: string }) => saveFile(zip.blob, zip.name, "戦国布武 武将の立ち絵");

  const exportArt = async () => {
    if (count === 0) return toast("info", "まだ武将が登録されていません");
    setBusy(true);
    try {
      const r = await api.exportArtZip((done, total) => setArtProgress(`${done} / ${total}`));
      const n = r.blobs.length;
      const zips = r.blobs.map((blob, i) => ({ blob, name: n === 1 ? `立ち絵-${today()}.zip` : `立ち絵-${today()}-${i + 1}of${n}.zip` }));
      setArtZips(zips);
      toast(
        "success",
        `${r.count} 人の立ち絵を ${n} 個の ZIP にまとめました`,
        `下の「1 / ${n} を保存」から順に保存してください (1 つ 28MB 以下)${r.missing ? `。画像が無い武将 ${r.missing} 人は入っていません` : ""}`,
      );
      if (n === 1) await saveArtZip(zips[0]);
    } catch (e) {
      toast("error", "立ち絵をまとめられませんでした", (e as Error).message);
    } finally {
      setArtProgress(null);
      setBusy(false);
    }
  };

  const [apexZips, setApexZips] = useState<{ blob: Blob; name: string }[]>([]);
  const saveApexZip = (zip: { blob: Blob; name: string }) => saveFile(zip.blob, zip.name, "戦国布武 頂点武将");
  const exportApex = async () => {
    if (!warlords.some((w) => w.faction === "頂点武将")) return toast("info", "頂点武将がまだ登録されていません");
    setBusy(true);
    try {
      const r = await api.exportApexZip();
      const n = r.blobs.length;
      const zips = r.blobs.map((blob, i) => ({ blob, name: n === 1 ? `頂点武将-${today()}.zip` : `頂点武将-${today()}-${i + 1}of${n}.zip` }));
      setApexZips(zips);
      toast(
        "success",
        `頂点武将 ${r.count} 人を ZIP にまとめました`,
        `データ (テキスト・JSON) と立ち絵が入っています${r.missing ? `。画像が無い ${r.missing} 人は立ち絵が入っていません` : ""}`,
      );
      if (n === 1) await saveApexZip(zips[0]);
    } catch (e) {
      toast("error", "頂点武将をまとめられませんでした", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const exportData = async () => {
    setBusy(true);
    try {
      await saveFile(await api.exportData(withImages), `warlords-${today()}.json`, "戦国布武 武将図鑑 バックアップ");
    } catch (e) {
      toast("error", "エクスポートに失敗しました", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (file: File) => {
    setBusy(true);
    try {
      const payload = JSON.parse(await file.text());
      if (mode === "replace" && !confirm("既存の武将データをすべて削除して置き換えます。よろしいですか？")) return;
      const res = await api.importData(payload, mode);
      toast(
        res.errors.length ? "warning" : "success",
        `インポート完了: 新規 ${res.created} 件 / 更新 ${res.updated} 件`,
        res.errors.length ? res.errors.slice(0, 3).join(" / ") : undefined,
      );
      onImported();
    } catch (e) {
      toast("error", "インポートに失敗しました", e instanceof SyntaxError ? "JSON ファイルを読み込めませんでした" : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const exportText = async () => {
    if (count === 0) return toast("info", "まだ武将が登録されていません");
    setBusy(true);
    try {
      await saveFile(await api.exportText(), `warlords-${today()}.txt`, "戦国布武 武将図鑑");
    } catch (e) {
      toast("error", "書き出しに失敗しました", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const deleteAll = async () => {
    if (!confirm(`登録されている ${count} 件の武将と、すべてのスクリーンショット・解析履歴を削除します。よろしいですか？`)) return;
    if (!confirm("本当に削除しますか？ 元に戻せません。\n(先にバックアップを保存しておくことをおすすめします)")) return;
    setBusy(true);
    try {
      await api.deleteEverything();
      toast("success", "すべてのデータを削除しました");
      onImported();
    } catch (e) {
      toast("error", "削除に失敗しました", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <UpdatePanel warlords={warlords} onChanged={onImported} onOpenWarlord={onOpenWarlord} />
      <ReadingGapPanel onChanged={onImported} onOpenWarlord={onOpenWarlord} />
      <HealthPanel warlords={warlords} onChanged={onImported} onOpenWarlord={onOpenWarlord} />
      <OniSeasonPanel warlords={warlords} onOpenWarlord={onOpenWarlord} />
      <MeishoPanel warlords={warlords} onOpenWarlord={onOpenWarlord} onChanged={onImported} />
      <section className="panel p-5 md:col-span-2">
        <h2 className="mb-1 flex items-center gap-2 font-serif text-lg font-bold text-gold-400">
          <FileText className="size-5" /> 全武将をテキストで保存
        </h2>
        <p className="mb-4 text-sm text-ash">
          登録されている全武将 ({count} 件) の情報を 1 つのテキストファイル (.txt) にまとめて保存します。「ファイル」アプリや iCloud Drive に保存したり、メモ帳などで開いたりできます。
        </p>
        <button
          onClick={exportText}
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-b from-shu-400 to-shu-600 px-4 py-2 font-bold text-white disabled:opacity-50"
        >
          <Download className="size-4" /> テキスト (.txt) を保存
        </button>
      </section>

      <section className="panel p-5 md:col-span-2">
        <h2 className="mb-1 flex items-center gap-2 font-serif text-lg font-bold text-gold-400">
          <Images className="size-5" /> 全武将の立ち絵をまとめて保存
        </h2>
        <p className="mb-4 text-sm text-ash">
          全武将 ({count} 件) の代表画像から立ち絵 (画面の左側) を切り出し、ZIP ファイルにまとめます (1 つ 28MB 以下になるように、いくつかに分けます)。ファイル名は「武将名_レア度_勢力.jpg」です。「ファイル」アプリで開くと展開できます。
        </p>
        <button
          onClick={exportArt}
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-b from-gold-500 to-gold-600 px-4 py-2 font-bold text-ebony-950 disabled:opacity-50"
        >
          <Images className="size-4" /> {artProgress ? `まとめています… ${artProgress}` : "立ち絵 (.zip) を保存"}
        </button>
        {artZips.length > 0 && !artProgress && (
          <div className="mt-3 flex flex-wrap gap-2">
            {artZips.map((zip, i) => (
              <button
                key={zip.name}
                onClick={() => void saveArtZip(zip)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gold-600/60 px-3 py-1.5 text-sm text-gold-300"
              >
                <Download className="size-4" /> {i + 1} / {artZips.length} を保存 ({(zip.blob.size / 1_000_000).toFixed(1)}MB)
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="panel p-5 md:col-span-2">
        <h2 className="mb-1 flex items-center gap-2 font-serif text-lg font-bold text-gold-400">
          <Images className="size-5" /> 頂点武将だけをまとめて保存
        </h2>
        <p className="mb-4 text-sm text-ash">
          頂点武将 ({warlords.filter((w) => w.faction === "頂点武将").length} 人) のデータと立ち絵を 1 つの ZIP にまとめます。中身: 頂点武将-データ.txt (読む用)・頂点武将-データ.json
          (シミュレーター用。頂天突破・名将の道・受動スキルも入っています)・立ち絵 フォルダ
        </p>
        <button
          onClick={exportApex}
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-b from-gold-500 to-gold-600 px-4 py-2 font-bold text-ebony-950 disabled:opacity-50"
        >
          <Download className="size-4" /> 頂点武将 (.zip) を保存
        </button>
        {apexZips.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {apexZips.map((zip, i) => (
              <button
                key={zip.name}
                onClick={() => void saveApexZip(zip)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gold-600/60 px-3 py-1.5 text-sm text-gold-300"
              >
                <Download className="size-4" /> {apexZips.length > 1 ? `${i + 1} / ${apexZips.length} を保存` : "もう一度保存"} ({(zip.blob.size / 1_000_000).toFixed(1)}MB)
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="panel p-5">
        <h2 className="mb-1 flex items-center gap-2 font-serif text-lg font-bold text-gold-400">
          <Download className="size-5" /> バックアップ (エクスポート)
        </h2>
        <p className="mb-3 text-sm text-ash">
          データはこの iPhone の中にだけ保存されています。機種変更やアプリ削除に備えて、ときどきバックアップを「ファイル」アプリや iCloud
          Drive に保存してください。({count} 件)
        </p>
        <label className="mb-4 flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={withImages} onChange={(e) => setWithImages(e.target.checked)} className="accent-gold-500" />
          スクリーンショット画像も含める (ファイルがかなり大きくなります。武将が多い時は外すのがおすすめ)
        </label>
        <button
          onClick={exportData}
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-b from-gold-500 to-gold-600 px-4 py-2 font-bold text-ebony-950 disabled:opacity-50"
        >
          <FileJson className="size-4" /> バックアップを保存
        </button>
      </section>

      <section className="panel p-5">
        <h2 className="mb-1 flex items-center gap-2 font-serif text-lg font-bold text-gold-400">
          <Upload className="size-5" /> 復元 (インポート)
        </h2>
        <p className="mb-4 text-sm text-ash">バックアップした JSON を読み込みます。武将は「武将名 + 通常/特異」で照合されます。</p>
        <div className="mb-4 space-y-2 text-sm">
          <label className="flex cursor-pointer items-center gap-2">
            <input type="radio" checked={mode === "merge"} onChange={() => setMode("merge")} className="accent-gold-500" />
            追加・上書き (同じ武将はファイルの内容で更新)
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-hi-400">
            <input type="radio" checked={mode === "replace"} onChange={() => setMode("replace")} className="accent-hi-500" />
            全置換 (既存データを削除してから読み込み)
          </label>
        </div>
        <button
          disabled={busy}
          onClick={() => fileRef.current?.click()}
          className="inline-flex items-center gap-2 rounded-lg border border-gold-600/60 px-4 py-2 font-bold text-gold-400 hover:bg-gold-500/10 disabled:opacity-50"
        >
          <Upload className="size-4" /> バックアップファイルを選択
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void onFile(f);
            e.target.value = "";
          }}
        />
      </section>
      <section className="panel border-hi-800/70 p-5 md:col-span-2">
        <h2 className="mb-1 flex items-center gap-2 font-serif text-lg font-bold text-hi-400">
          <Trash2 className="size-5" /> データの消去
        </h2>
        <p className="mb-4 text-sm text-ash">
          武将を個別に消すときは、図鑑の「選択して削除」か、武将の詳細画面の「消去」を使ってください。ここでは、武将・スクリーンショット・解析履歴を
          <span className="text-hi-400">すべて</span>削除します (API キーなどの設定は残ります)。
        </p>
        <button
          onClick={deleteAll}
          disabled={busy || count === 0}
          className="inline-flex items-center gap-2 rounded-lg border border-hi-600 bg-hi-800/40 px-4 py-2 font-bold text-hi-400 disabled:opacity-40"
        >
          <Trash2 className="size-4" /> すべてのデータを消去
        </button>
      </section>
    </div>
  );
}
