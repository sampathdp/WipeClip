"use client";

import { isPremiumEffect, isPremiumFilter, isPremiumTransition } from "@/lib/entitlements";
import { PROJECT_TEMPLATES, type ProjectTemplate } from "@/lib/editor/projectTemplates";
import { Hint, PanelShell } from "./Inspector";
import PremiumBadge from "./PremiumBadge";

/** Uses a look, transition or effect from a paid plan (export asks then). */
function usesPremium(t: ProjectTemplate): boolean {
  return isPremiumFilter(t.filter) || (!!t.transition && isPremiumTransition(t.transition)) || (t.effects ?? []).some((e) => isPremiumEffect(e.type));
}

/** Video templates (projectTemplates.ts): one click styles the whole
 * timeline; another template replaces it, and undo takes it back. */
export function TemplatesPanel({ hasClips, applied, onApply, onClose }: { hasClips: boolean; applied: string | null; onApply: (t: ProjectTemplate) => void; onClose: () => void }) {
  return (
    <PanelShell title="Templates" onClose={onClose}>
      <Hint className="mb-3">
        A finished style for the clips on your timeline: a look, transitions, a title, a name label, an animated ending and effects. Everything it adds stays editable.
      </Hint>
      <div className="grid grid-cols-2 gap-2">
        {PROJECT_TEMPLATES.map((t) => (
          <button
            key={t.id}
            type="button"
            disabled={!hasClips}
            onClick={() => onApply(t)}
            title={t.hint}
            aria-pressed={applied === t.id}
            className={`group flex flex-col overflow-hidden rounded-lg border text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2 disabled:cursor-not-allowed disabled:opacity-50 ${
              applied === t.id ? "border-accent-2" : "border-border hover:border-accent/40"
            }`}
          >
            <span className="relative flex h-16 items-center justify-center" style={{ background: `linear-gradient(135deg, ${t.swatch[0]}, ${t.swatch[1]})` }}>
              <span className="max-w-[90%] truncate px-1 text-sm font-black uppercase tracking-wide text-white drop-shadow">{t.title?.content.split("\n")[0] ?? t.label}</span>
              {t.aspect && <span className="absolute left-1.5 top-1.5 rounded bg-black/50 px-1 text-[9px] font-semibold text-white">{t.aspect}</span>}
              {usesPremium(t) && <PremiumBadge className="absolute right-1.5 top-1.5" />}
            </span>
            <span className="bg-surface px-2 py-1.5">
              <span className="block text-xs font-semibold text-foreground">{t.label}</span>
              <span className="line-clamp-2 block text-[10px] leading-snug text-muted">{t.hint}</span>
            </span>
          </button>
        ))}
      </div>
      <Hint className="mt-3">
        {hasClips ? "Picking another template replaces this one's titles and effects; your own layers stay. Undo takes it back." : "Add a video to the timeline first."}
      </Hint>
    </PanelShell>
  );
}
