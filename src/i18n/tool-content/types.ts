/** Long-form copy for one free tool page, on top of the dictionary's steps,
 * facts and FAQs. Every claim here describes what the engine really does:
 * check backend/app before changing one. */
export interface ToolContent {
  /** Two or three sentences answering the page's question, shown under the h1. */
  answer: string;
  compare: {
    title: string;
    head: [string, string, string];
    rows: [string, string, string][];
  };
  useCases: { title: string; items: { title: string; text: string }[] };
  limits: { title: string; items: string[] };
  /** The tool a visitor is likely to want next. */
  next: { text: string; path: string; label: string };
  faqs: { q: string; a: string }[];
}

export type ToolContentSet = Record<"removeBackground" | "sharpenImage" | "extractVideoFrame", ToolContent>;
