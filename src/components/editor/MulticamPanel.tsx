"use client";

import type { Multicam } from "@/lib/editor/types";
import { useState } from "react";
import { ActionButton, Hint, PanelShell } from "./Inspector";

/** Multicam (multicam.ts): video layers become camera angles synced by
 * sound; buttons cut to a camera at the playhead. */
export function MulticamPanel({
  multicam,
  mainLabel,
  candidates,
  current,
  syncing,
  onAddAngle,
  onRemoveAngle,
  onCut,
  onClearCuts,
  onRefresh,
  onClose,
  onAutoSwitch,
  switching = false,
}: {
  /** Cuts to whoever is speaking (speakerSwitch.ts); `wide`: the main
   * camera is a wide shot, shown when nobody leads. */
  onAutoSwitch?: (wide: boolean) => void;
  switching?: boolean;
  multicam: Multicam | null;
  mainLabel: string | null;
  /** Video layers that can become angles. */
  candidates: { id: string; label: string }[];
  /** The angle at the playhead (-1 main). */
  current: number;
  syncing: boolean;
  onAddAngle: (overlayId: string) => void;
  onRemoveAngle: (index: number) => void;
  onCut: (angle: number) => void;
  onClearCuts: () => void;
  onRefresh: () => void;
  onClose: () => void;
}) {
  const angles = multicam?.angles ?? [];
  const [wide, setWide] = useState<boolean | null>(null);
  const wideOn = wide ?? angles.length >= 2;
  const btn = (on: boolean) =>
    `rounded-lg border px-3 py-2 text-left text-xs font-semibold transition ${on ? "border-accent/60 bg-accent/10 text-foreground" : "border-border bg-surface text-foreground hover:border-accent/40"}`;
  return (
    <PanelShell title="Multicam" onClose={onClose}>
      <div className="space-y-4 text-xs">
        <Hint>
          Film one moment with several cameras, then cut between them. The main track is the main camera; add the other cameras as video layers (Elements &gt; Media &gt; Video layer) and turn them into angles here. They line up by their sound.
        </Hint>
        {!mainLabel ? (
          <p className="text-muted">Add a video to the main track first.</p>
        ) : (
          <>
            <div className="space-y-2">
              <p className="font-semibold uppercase tracking-wider text-muted">Cameras</p>
              <p className="rounded-lg bg-surface-2 px-2 py-1.5">1 · Main: {mainLabel}</p>
              {angles.map((a, i) => (
                <div key={`${a.sourceId}-${i}`} className="flex items-center justify-between gap-2 rounded-lg bg-surface-2 px-2 py-1.5">
                  <span className="truncate">
                    {i + 2} · {a.label}{" "}
                    <span className="text-muted">
                      ({a.delta >= 0 ? "+" : ""}
                      {a.delta.toFixed(2)} s)
                    </span>
                  </span>
                  <button type="button" className="text-[11px] font-semibold text-accent-2 hover:underline" onClick={() => onRemoveAngle(i)}>
                    Remove
                  </button>
                </div>
              ))}
              {candidates.length > 0 && (
                <div className="space-y-1">
                  {candidates.map((c) => (
                    <ActionButton key={c.id} onClick={() => onAddAngle(c.id)} disabled={syncing}>
                      {syncing ? "Syncing by sound…" : `Add “${c.label}” as a camera`}
                    </ActionButton>
                  ))}
                </div>
              )}
            </div>
            {angles.length > 0 && onAutoSwitch && (
              <div className="space-y-2 rounded-lg bg-surface-2/50 p-2.5">
                <p className="font-semibold uppercase tracking-wider text-muted">Switch by who&apos;s speaking</p>
                <label className="flex items-center gap-2 text-xs font-medium text-foreground">
                  <input type="checkbox" className="accent-[var(--accent)]" checked={wideOn} onChange={(e) => setWide(e.target.checked)} />
                  The main camera is a wide shot (shown when people talk over each other or nobody speaks)
                </label>
                <ActionButton onClick={() => onAutoSwitch(wideOn)} disabled={switching}>
                  {switching ? "Listening to each camera…" : "Cut to whoever is speaking"}
                </ActionButton>
                <Hint>
                  Uses each camera&apos;s own sound: it works when every person has a microphone on their camera (or close to it). Replaces the cuts; you can fine-tune them after. Undo puts the old ones back.
                </Hint>
              </div>
            )}
            {angles.length > 0 && (
              <div className="space-y-2">
                <p className="font-semibold uppercase tracking-wider text-muted">Cut at the playhead</p>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" className={btn(current === -1)} onClick={() => onCut(-1)}>
                    1 · Main
                  </button>
                  {angles.map((a, i) => (
                    <button key={i} type="button" className={btn(current === i)} onClick={() => onCut(i)}>
                      {i + 2} · {a.label}
                    </button>
                  ))}
                </div>
                <Hint>
                  {multicam?.cuts.length ?? 0} cut{multicam?.cuts.length === 1 ? "" : "s"}. Play, pause where the view should change, pick the camera. The sound stays the main camera&apos;s.
                </Hint>
                <div className="flex flex-wrap gap-2">
                  <ActionButton onClick={onRefresh}>Update after edits</ActionButton>
                  {!!multicam?.cuts.length && <ActionButton onClick={onClearCuts}>Clear cuts</ActionButton>}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </PanelShell>
  );
}
