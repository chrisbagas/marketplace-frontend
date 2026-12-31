"use client";

import { ActiveSelection, Group, Line, type FabricObject } from "fabric";
import { meta, type DesignEditor } from "../../engine/editor";
import type { PanelSection } from "../../engine/feature";
import { ColorPicker } from "../../ui/kit/ColorPicker";
import { Slider } from "../../ui/kit/controls";
import { PaintLayer } from "./PaintLayer";
import { fromFabricFill, toFabricFill, type Paint } from "../../ui/kit/paint";

const DEFAULT_OUTLINE_WIDTH = 3;

export function updatePaint(object: FabricObject, property: "stroke" | "fill", paint: Paint | null) {
  const parts = object instanceof Group ? object.getObjects() : [object];
  let resized = false;
  for (const part of parts) {
    part.set(property, toFabricFill(paint, part));
    if (property === "stroke") {
      const width = paint === null ? 0 : part.strokeWidth || DEFAULT_OUTLINE_WIDTH;
      resized = setWidth(part, width) || resized;
    }
  }
  if (resized && object instanceof Group) object.triggerLayout();
  return resized;
}

function setWidth(object: FabricObject, width: number) {
  if (object.strokeWidth === width) return false;
  const center = object.getRelativeCenterPoint();
  object.set("strokeWidth", width);
  object.setPositionByOrigin(center, "center", "center");
  object.setCoords();
  return true;
}

function canFill(object: FabricObject) {
  return meta(object).kkKind !== "drawing" && !(object instanceof Line);
}

function VectorPaint({ editor, objects }: { editor: DesignEditor; objects: FabricObject[] }) {
  const source = objects[0];
  const sample = source instanceof Group ? source.item(0) : source;
  const stroke = fromFabricFill(sample.stroke, sample);
  const fill = fromFabricFill(sample.fill, sample);
  const allFillable = objects.every(canFill);
  const useGradients = objects.every((object) => !(object instanceof Group));
  const finish = (final: boolean, widthChanged = false) => {
    if (widthChanged) {
      const active = editor.canvas.getActiveObject();
      if (active instanceof ActiveSelection) active.triggerLayout();
    }
    editor.touch();
    if (final) editor.commit();
  };

  return (
    <>
      {allFillable && (
        <ColorPicker label="Isian" value={fill} allowGradient={useGradients} allowNone onChange={(paint, final) => {
          for (const object of objects) updatePaint(object, "fill", paint);
          finish(final);
        }} />
      )}
      <ColorPicker label={allFillable ? "Warna garis tepi" : "Warna garis"} value={stroke} allowNone={allFillable} onChange={(paint, final) => {
        let resized = false;
        for (const object of objects) resized = updatePaint(object, "stroke", paint) || resized;
        finish(final, resized);
      }} />
      {stroke !== null && (
        <Slider label="Ketebalan garis" value={sample.strokeWidth} min={1} max={80} unit="px" onChange={(width, final) => {
          let resized = false;
          for (const object of objects) {
            if (object instanceof Group) {
              let groupResized = false;
              for (const part of object.getObjects()) if (part.stroke) groupResized = setWidth(part, width) || groupResized;
              if (groupResized) {
                object.triggerLayout();
                resized = true;
              }
            } else if (object.stroke) {
              resized = setWidth(object, width) || resized;
            }
          }
          finish(final, resized);
        }} />
      )}
    </>
  );
}

export const vectorPaintSection: PanelSection = {
  id: "vector-paint", title: "Isian & garis", order: 30, Component: VectorPaint,
  appliesTo: (objects) => objects.length > 0 && objects.every((object) => {
    const { kkKind } = meta(object);
    // Paint layers hold pixels-to-be, not outlines.
    return !(object instanceof PaintLayer) && (kkKind === "shape" || kkKind === "element" || kkKind === "drawing");
  }),
};
