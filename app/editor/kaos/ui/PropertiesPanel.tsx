"use client";

import { meta } from "../engine/editor";
import { useEditor, useSelection } from "../engine/react";
import { Section, cx } from "./kit/controls";

/** Right "Properti" panel: feature sections matching the selection (`[]` = document). */
export function PropertiesPanel({ className, bare }: { className?: string; bare?: boolean }) {
  const editor = useEditor();
  const objects = useSelection();
  const sections = editor.features
    .flatMap((f) => f.sections ?? [])
    .filter((s) => s.appliesTo(objects, editor))
    .sort((a, b) => a.order - b.order);
  const summary = objects.length === 0
    ? "Tidak ada yang dipilih"
    : objects.length === 1
      ? meta(objects[0]).kkName ?? "Lapisan"
      : `${objects.length} lapisan dipilih`;

  return (
    <section aria-label="Properti" className={cx("flex min-h-0 flex-col bg-white", className)}>
      {!bare && (
        <div className="flex h-9 shrink-0 items-center gap-2 border-b border-neutral-200 px-3">
          <h2 className="text-xs font-semibold">Properti</h2>
          <span className="min-w-0 truncate text-[11px] text-ink/50" title={summary}>{summary}</span>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {sections.map((s) => (
          <Section key={s.id} title={s.title}>
            <s.Component editor={editor} objects={objects} />
          </Section>
        ))}
      </div>
    </section>
  );
}
