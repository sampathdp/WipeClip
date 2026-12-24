/** Ready-made ways of applying a kit, by the kind of video. They name only
 * shapes, caption styles and which parts to add; every color, font and
 * logo comes from the kit, and nothing is tied to one project. Pure. */
import type { ApplyOptions } from "./apply.ts";

export interface BrandTemplate {
  id: string;
  label: string;
  options: ApplyOptions & { captionPresetId: string };
}

const t = (id: string, label: string, aspect: ApplyOptions["aspect"], captionPresetId: string, intro: boolean, outro: boolean, cornerLogo = true): BrandTemplate => ({
  id,
  label,
  options: { captions: true, titles: true, cornerLogo, intro, outro, aspect, captionPresetId },
});

export const BRAND_TEMPLATES: BrandTemplate[] = [
  t("long", "Long video (landscape)", "16:9", "clean", true, true),
  t("short", "Vertical short", "9:16", "bold", false, false),
  t("story", "Vertical story", "9:16", "keywords", false, true),
  t("clip", "Vertical highlight", "9:16", "karaoke", false, false),
  t("lesson", "Educational video", "16:9", "keywords", true, true),
  t("promo", "Business promotion", "4:5", "bold", true, true),
  t("product", "Product showcase", "1:1", "minimal", true, true),
  t("podcast", "Podcast", "1:1", "karaoke", true, false),
  t("corporate", "Corporate presentation", "16:9", "minimal", true, true, true),
];
