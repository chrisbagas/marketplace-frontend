"use client";

// Canvas and image-tool workflow adapted from zyadhajaji/threadforge (MIT).
// License: /licenses/threadforge.txt. Stock garment credits: /models/CREDITS.md.
import { useEffect, useRef, useState } from "react";
import { FabricImage } from "fabric";
import Link from "next/link";
import { PRINT_CM } from "@/components/Mockup";
import { fitCustom, stockTemplates, type Side, type Template } from "./templates";
import { useArtwork } from "./useArtwork";

const sides: { id: Side; label: string }[] = [
  { id: "front", label: "Depan" }, { id: "back", label: "Belakang" },
  { id: "left", label: "Lengan kiri" }, { id: "right", label: "Lengan kanan" },
];
const imageTypes = "image/png,image/jpeg,image/webp";
const button = "btn-secondary btn-sm disabled:opacity-50";
type Custom = Template & { name: string };

export default function ShirtEditor() {
  const [side, setSide] = useState<Side>("front");
  const [customs, setCustoms] = useState<Partial<Record<Side, Custom>>>({});
  const custom = customs[side];
  const { area, src } = custom ?? stockTemplates[side];
  const host = useRef<HTMLDivElement>(null);
  const art = useArtwork(host, side, area);
  const { canvas, selected } = art;
  const [loaded, setLoaded] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ready = loaded === src;
  const sideLabel = sides.find((s) => side === s.id)!.label;

  useEffect(() => {
    const c = canvas.current!;
    const abort = new AbortController();
    setError(""); setLoaded("");
    FabricImage.fromURL(src, { signal: abort.signal }).then((img) => {
      if (abort.signal.aborted) { img.dispose(); return; }
      const box = fitCustom(img.width, img.height);
      img.set({ left: box.x, top: box.y, scaleX: box.w / img.width, scaleY: box.h / img.height });
      c.backgroundImage?.dispose();
      c.backgroundImage = img;
      c.requestRenderAll();
      setLoaded(src);
    }).catch(() => { if (!abort.signal.aborted) setError("Gambar latar tidak dapat dibuka."); });
    return () => abort.abort();
  }, [src, canvas]);

  // Keep one local photo per view until it is replaced, removed or the editor closes.
  const urls = useRef(new Map<Side, string>());
  const generation = useRef(0);
  useEffect(() => {
    const active = urls.current;
    return () => {
      generation.current++;
      for (const url of active.values()) URL.revokeObjectURL(url);
      active.clear();
    };
  }, []);

  async function setPhoto(file?: File) {
    if (!file) return;
    if (!imageTypes.split(",").includes(file.type)) { setError("Pilih foto PNG, JPG, atau WebP."); return; }
    const ticket = ++generation.current;
    setBusy(true); setError("");
    try {
      const bitmap = await createImageBitmap(file);
      const bounds = fitCustom(bitmap.width, bitmap.height);
      bitmap.close();
      if (generation.current !== ticket) return;
      const url = URL.createObjectURL(file);
      const old = urls.current.get(side);
      urls.current.set(side, url);
      if (old) URL.revokeObjectURL(old);
      setCustoms((prev) => ({ ...prev, [side]: { src: url, area: bounds, name: file.name } }));
    } catch {
      setError("Foto tidak dapat dibuka. Coba gambar lain.");
    } finally {
      if (generation.current === ticket) setBusy(false);
    }
  }

  function restoreTemplate() {
    if (!custom) return;
    urls.current.delete(side);
    setCustoms((prev) => ({ ...prev, [side]: undefined }));
    URL.revokeObjectURL(custom.src);
  }

  async function addFiles(files: File[]) {
    if (!files.length) return;
    setBusy(true); setError("");
    const failed: string[] = [];
    for (const file of files) {
      try { await art.add(file); } catch { failed.push(file.name); }
    }
    if (failed.length) setError(`Gambar tidak dapat ditambahkan: ${failed.join(", ")}. Pilih PNG, JPG, atau WebP.`);
    setBusy(false);
  }

  function download() {
    const c = canvas.current;
    if (!c || !art.layers.length || !ready) return;
    c.toCanvasElement().toBlob((blob) => {
      if (!blob) { setError("Gagal membuat PNG. Silakan coba lagi."); return; }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a"); a.href = url; a.download = `mockup-kaos-${side}.png`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, "image/png");
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <Link className="text-sm text-jade-700" href="/designer/studio">← Studio Kreator</Link>
      <h1 className="mt-3 text-3xl font-extrabold">Editor kaos</h1>
      <p className="mt-2 text-sm text-ink/70">Pilih sisi kaos, lalu susun gambar di dalam garis cetak. Setiap sisi menyimpan susunannya sendiri selama halaman terbuka.</p>
      <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label="Sisi kaos">
        {sides.map(({ id, label }) => <button key={id} disabled={busy} aria-pressed={side === id} onClick={() => setSide(id)} className={side === id ? "btn-primary btn-sm" : button}>{label}</button>)}
      </div>
      <div className="mt-4 grid items-start gap-6 md:grid-cols-[minmax(0,1fr)_21rem]">
        <figure className="card overflow-hidden p-3 md:sticky md:top-20">
          <div className="relative mx-auto aspect-[4/5] w-full max-w-[440px]">
            <div ref={host} className={`absolute inset-0 ${ready ? "" : "invisible"}`} aria-label={`Kanvas desain: ${sideLabel}`} />
            {ready && <div aria-hidden="true" className={`pointer-events-none absolute border border-dashed ${custom ? "border-jade-700" : "border-white/80"}`} style={{ left: `${100*area.x/640}%`, top: `${100*area.y/800}%`, width: `${100*area.w/640}%`, height: `${100*area.h/800}%` }} />}
          </div>
          <figcaption className="pt-2 text-center text-xs text-ink/65">{sideLabel} · {custom?.name ?? "Kaos hitam"}</figcaption>
        </figure>
        <section className="card space-y-5 p-5">
          <div><h2 className="font-bold">Latar · {sideLabel}</h2>
            <label htmlFor="photo" className="label mt-3">Foto model atau pakaian sendiri</label>
            <input id="photo" type="file" accept={imageTypes} disabled={busy} className="input w-full text-sm" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; void setPhoto(file); }} />
            {custom && <button className={`${button} mt-2`} disabled={busy} onClick={restoreTemplate}>Kembali ke templat bawaan</button>}
            <p className="mt-2 text-xs text-ink/65">Foto sendiri hanya mengganti latar sisi ini. Letakkan karya langsung pada foto tanpa membuat masker.</p>
          </div>
          <div><label htmlFor="art" className="label">Tambah gambar karya</label>
            <input id="art" multiple type="file" disabled={!ready || busy} accept={imageTypes} className="input w-full text-sm" onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ""; void addFiles(files); }} />
            <p className="mt-2 text-xs text-ink/65">Pilih satu atau beberapa PNG, JPG, atau WebP. Gambar baru berada di atas gambar sebelumnya.</p>
          </div>
          {!!art.layers.length && <div><label htmlFor="layer" className="label">Lapisan karya ({art.layers.length})</label>
            <select id="layer" className="input w-full" value={selected?.id ?? ""} onChange={(e) => art.select(Number(e.target.value))}>
              <option value="" disabled>Pilih gambar</option>
              {art.layers.map((layer, i) => <option key={layer.id} value={layer.id}>{i+1}. {layer.name}</option>)}
            </select></div>}
          {selected && <fieldset className="space-y-3">
            <legend className="font-bold">Atur gambar terpilih</legend>
            <p className="text-xs text-ink/65">Geser untuk memindahkan, tarik sudut untuk mengubah ukuran.{!custom && side === "front" && ` Lebar: ${(selected.widthPx * PRINT_CM.kaos.maxW / area.w).toLocaleString("id-ID", { maximumFractionDigits: 1 })} cm.`}</p>
            <label className="label" htmlFor="angle">Rotasi: {Math.round(selected.angle)}°</label>
            <input id="angle" className="w-full accent-jade-700" type="range" min={0} max={360} value={Math.round(selected.angle)} onChange={(e) => art.update({ angle: +e.target.value })} />
            <label className="label" htmlFor="opacity">Opasitas: {Math.round(selected.opacity*100)}%</label>
            <input id="opacity" className="w-full accent-jade-700" type="range" min={0} max={100} value={Math.round(selected.opacity*100)} onChange={(e) => art.update({ opacity: +e.target.value/100 })} />
            <div className="flex flex-wrap gap-2">
              <button aria-pressed={selected.flipX} className={button} onClick={() => art.update({ flipX: !selected.flipX })}>Cermin horizontal</button>
              <button aria-pressed={selected.flipY} className={button} onClick={() => art.update({ flipY: !selected.flipY })}>Cermin vertikal</button>
              <button className={button} onClick={art.center}>Posisikan di tengah</button>
              <button className={button} onClick={art.remove}>Hapus gambar</button>
            </div>
          </fieldset>}
          <button className="btn-primary w-full disabled:opacity-50" disabled={!art.layers.length || busy || !ready} onClick={download}>Unduh PNG · {sideLabel}</button>
          {error && <p role="alert" className="text-sm text-coral-600">{error}</p>}
          <p className="text-xs text-ink/60">PNG hanya memuat sisi yang sedang dibuka. Semua gambar tetap di perangkatmu; editor ini tidak menyimpan desain setelah halaman ditutup.</p>
        </section>
      </div>
    </div>
  );
}
