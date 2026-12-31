import { isImage } from "../../engine/assets";
import { meta } from "../../engine/editor";
import type { EditorFeature } from "../../engine/feature";
import { ImageAdjustments, ImageCrop } from "./ImageSections";

export const imageFeature: EditorFeature = {
  id: "image",
  sections: [
    {
      id: "image-adjustments",
      title: "Penyesuaian gambar",
      order: 60,
      appliesTo: (objects) => objects.length === 1 && isImage(objects[0]),
      Component: ImageAdjustments,
    },
    {
      id: "image-crop",
      title: "Pangkas gambar",
      order: 61,
      appliesTo: (objects, editor) => {
        if (objects.length !== 1 || !isImage(objects[0])) return false;
        const assetId = meta(objects[0]).kkAssetId;
        return !!assetId && editor.assets.has(assetId);
      },
      Component: ImageCrop,
    },
  ],
};
