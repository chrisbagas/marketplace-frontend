"use client";

import { Point, type FabricObject } from "fabric";
import { useState } from "react";
import type { DesignEditor } from "../../engine/editor";
import { IconButton, NumberField, Segmented } from "../../ui/kit/controls";
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical,
  AlignStartHorizontal, AlignStartVertical, FlipHorizontal2, FlipVertical2, RotateCcw, RotateCw,
} from "../../ui/kit/icons";

type Axis = "x" | "y";
type Unit = "cm" | "px";

const alignments = [
  { axis: "x", anchor: 0, label: "Ratakan kiri", icon: AlignStartVertical },
  { axis: "x", anchor: 0.5, label: "Tengahkan secara horizontal", icon: AlignCenterVertical },
  { axis: "x", anchor: 1, label: "Ratakan kanan", icon: AlignEndVertical },
  { axis: "y", anchor: 0, label: "Ratakan atas", icon: AlignStartHorizontal },
  { axis: "y", anchor: 0.5, label: "Tengahkan secara vertikal", icon: AlignCenterHorizontal },
  { axis: "y", anchor: 1, label: "Ratakan bawah", icon: AlignEndHorizontal },
] as const;
const units: { value: Unit; label: string }[] = [{ value: "cm", label: "cm" }, { value: "px", label: "px" }];
const number = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });

// The active-selection frame can have empty corners. Align to the union of its layers
// instead. Recompute corners rather than reading Fabric's cached hit-test coordinates,
// which may not be refreshed until a canvas transform ends.
function selectionBounds(objects: FabricObject[]) {
  let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity;
  for (const object of objects) {
    const { tl, tr, bl, br } = object.calcACoords();
    const matrix = object.group?.calcTransformMatrix();
    for (const corner of [tl, tr, bl, br]) {
      const point = matrix ? corner.transform(matrix) : corner;
      x = Math.min(x, point.x);
      y = Math.min(y, point.y);
      right = Math.max(right, point.x);
      bottom = Math.max(bottom, point.y);
    }
  }
  return { x, y, w: right - x, h: bottom - y };
}

export function PrecisionPanel({ editor, objects }: { editor: DesignEditor; objects: FabricObject[] }) {
  const [unit, setUnit] = useState<Unit>("cm");
  const active = editor.canvas.getActiveObject();
  if (!active || !objects.length) return null;

  const target = active;
  const side = editor.side;
  const area = editor.area;
  const print = editor.printCm;
  const pxX = unit === "cm" ? area.w / print.w : 1;
  const pxY = unit === "cm" ? area.h / print.h : 1;
  const bounds = selectionBounds(objects);
  const locked = objects.some((object) => editor.isLocked(object));
  const fieldKey = `${side}:${objects.map((object) => editor.idOf(object)).join(":")}`;
  const canChange = () => editor.side === side && editor.canvas.getActiveObject() === target
    && !editor.selected().some((object) => editor.isLocked(object));

  function translate(axis: Axis, delta: number, final: boolean) {
    if (Math.abs(delta) > 1e-8) {
      const prop = axis === "x" ? "left" : "top";
      editor.update(target, { [prop]: target[prop] + delta }, { commit: final });
    } else if (final) editor.commit();
  }

  function place(axis: Axis, value: number, final: boolean) {
    if (!canChange()) return;
    const current = selectionBounds(editor.selected());
    translate(axis, area[axis] + value * (axis === "x" ? pxX : pxY) - current[axis], final);
  }

  function align(axis: Axis, anchor: number) {
    if (!canChange()) return;
    const current = selectionBounds(editor.selected());
    const size = axis === "x" ? "w" : "h";
    translate(axis, area[axis] - current[axis] + anchor * (area[size] - current[size]), true);
  }

  function rotate(angle: number, final: boolean) {
    if (!canChange()) return;
    if (angle === target.angle) {
      if (final) editor.commit();
      return;
    }
    const origin = new Point(target.left, target.top).rotate(
      ((angle - target.angle) % 360) * Math.PI / 180,
      target.getRelativeCenterPoint(),
    );
    editor.update(target, { angle, left: origin.x, top: origin.y }, { commit: final });
  }

  function flip(prop: "flipX" | "flipY") {
    if (!canChange()) return;
    editor.update(target, { [prop]: !target[prop] }, { commit: true });
  }

  return (
    <div className="grid gap-2">
      <Segmented<Unit> label="Satuan posisi" hideLabel value={unit} options={units} onChange={setUnit} />
      <div key={`${fieldKey}:${unit}`} className="grid grid-cols-2 gap-1.5">
        <NumberField label="X" value={(bounds.x - area.x) / pxX} unit={unit} step={0.01} disabled={locked} onChange={(v, final) => place("x", v, final)} />
        <NumberField label="Y" value={(bounds.y - area.y) / pxY} unit={unit} step={0.01} disabled={locked} onChange={(v, final) => place("y", v, final)} />
      </div>
      <p className="text-[11px] text-ink/60">
        Dari sudut kiri atas area cetak. Ukuran batas: {number.format(bounds.w / pxX)} × {number.format(bounds.h / pxY)} {unit}.
      </p>
      <NumberField key={fieldKey} label="Rotasi" value={target.angle} unit="°" step={0.1} disabled={locked} onChange={rotate} />
      <div role="group" aria-label="Putar dan balik" className="flex flex-wrap gap-1">
        <IconButton label="Putar 90° ke kiri" icon={RotateCcw} disabled={locked} onClick={() => rotate(target.angle - 90, true)} />
        <IconButton label="Putar 90° ke kanan" icon={RotateCw} disabled={locked} onClick={() => rotate(target.angle + 90, true)} />
        <IconButton label="Balik kiri-kanan" icon={FlipHorizontal2} disabled={locked} active={target.flipX} onClick={() => flip("flipX")} />
        <IconButton label="Balik atas-bawah" icon={FlipVertical2} disabled={locked} active={target.flipY} onClick={() => flip("flipY")} />
      </div>
      <div role="group" aria-label="Perataan ke area cetak" className="grid gap-1">
        <p className="text-[11px] font-medium text-ink/60">Ratakan ke area cetak</p>
        <div className="flex flex-wrap gap-1">
          {alignments.map(({ axis, anchor, label, icon }) => (
            <IconButton key={label} label={label} icon={icon} disabled={locked} onClick={() => align(axis, anchor)} />
          ))}
        </div>
      </div>
      {locked && <p className="text-[11px] text-ink/60">Buka kunci lapisan yang dipilih untuk mengubah penempatan.</p>}
    </div>
  );
}
