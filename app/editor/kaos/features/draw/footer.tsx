"use client";

import type { DesignEditor } from "../../engine/editor";
import { IconButton } from "../../ui/kit/controls";
import { Paintbrush } from "../../ui/kit/icons";
import { newPaintLayer } from "./api";

export function DrawFooter({ editor }: { editor: DesignEditor }) {
  return (
    <IconButton
      size="sm" icon={Paintbrush} label="Lapisan lukis baru"
      onClick={() => {
        newPaintLayer(editor);
        if (editor.tool !== "eraser") editor.setTool("brush");
      }}
    />
  );
}
