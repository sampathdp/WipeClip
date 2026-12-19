import type { Lang } from "@/lib/i18n";
import type { ToolContentSet } from "./types";
import en from "./en";
import de from "./de";
import es from "./es";
import fr from "./fr";
import it from "./it";
import nl from "./nl";
import pl from "./pl";

export type { ToolContent } from "./types";

const CONTENT: Record<Lang, ToolContentSet> = { en, de, fr, es, it, nl, pl };

export const getToolContent = (lang: Lang): ToolContentSet => CONTENT[lang];
