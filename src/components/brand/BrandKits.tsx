"use client";

/** Brand Kit (desktop app): make and keep brand identities, see them, and
 * put one on the open project. Everything is stored and applied on this
 * computer (lib/editor/brand). It opens over the editor. */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { allOptions, type ApplyOptions } from "@/lib/editor/brand/apply";
import { addUpload } from "@/lib/editor/brand/media";
import { exportKit, importKit, PACKAGE_EXT } from "@/lib/editor/brand/packageFile";
import { createKit, defaultKitId, deleteKit, duplicateKit, getAsset, listKits, saveKit, setDefaultKit } from "@/lib/editor/brand/store";
import { BRAND_TEMPLATES } from "@/lib/editor/brand/templates";
import { captionPresetsOf, COLOR_ROLES, type AssetSlot, type BrandKit, type CaptionPreset, type CornerLogo, type SequencePreset } from "@/lib/editor/brand/types";
import { MUSIC_STYLES } from "@/lib/editor/musicGen";
import { TEXT_FONTS } from "@/lib/editor/textRaster";
import { newId } from "@/lib/editor/timeline";
import { confirmAction, saveExportFile } from "@/lib/platform";
import BrandPreview from "./BrandPreview";

const TABS = ["Identity", "Colors and fonts", "Logos", "Captions", "Intro and outro"] as const;
const input = "mt-1 w-full rounded-lg border border-border bg-surface px-2 py-1.5 text-xs text-foreground";
const label = "block text-xs font-semibold text-foreground";
const button = "btn-secondary rounded-full px-3 py-1.5 text-xs font-semibold disabled:opacity-50";
const message_ = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** Saves run one after another, and anything that reads waits for them. */
let saving: Promise<unknown> = Promise.resolve();
const queueSave = (kit: BrandKit, fail: (e: unknown) => void) => {
  saving = saving.then(() => saveKit(kit)).catch(fail);
};

const SLOTS: [AssetSlot, string][] = [
  ["logo", "Primary logo"],
  ["logoAlt", "Alternative logo"],
  ["logoLight", "Logo for light backgrounds"],
  ["logoDark", "Logo for dark backgrounds"],
  ["cornerLogo", "Corner logo (stays on screen)"],
];

function Field({ name, children }: { name: string; children: ReactNode }) {
  return (
    <label className={label}>
      {name}
      {children}
    </label>
  );
}

function Select<T extends string | number>({ name, value, options, onChange }: { name: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <Field name={name}>
      <select className={input} value={value} onChange={(e) => onChange(options.find(([v]) => String(v) === e.target.value)![0])}>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </Field>
  );
}

const Check = ({ name, on, onChange }: { name: string; on: boolean; onChange: (on: boolean) => void }) => (
  <label className="flex items-center gap-2 text-xs text-foreground">
    <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
    {name}
  </label>
);

const Range = ({ name, value, min, max, step, onChange }: { name: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void }) => (
  <Field name={`${name} (${Math.round(value * 100)}%)`}>
    <input type="range" className="mt-1 w-full" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
  </Field>
);

/** A stored picture, shown; its bytes are read only while it is on screen. */
function Thumb({ id }: { id: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let made: string | null = null;
    let live = true;
    void getAsset(id).then((a) => {
      if (!live || !a) return;
      made = URL.createObjectURL(a.blob);
      setUrl(made);
    });
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [id]);
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={url} alt="" className="h-12 w-20 rounded-lg bg-slate-500/40 object-contain p-1" /> : <span className="text-xs text-amber-700">Missing file</span>;
}

export default function BrandKits({
  busy,
  message,
  onClose,
  onApply,
}: {
  busy: boolean;
  message: string | null;
  onClose: () => void;
  onApply: (kitId: string, options: ApplyOptions) => void;
}) {
  const [kits, setKits] = useState<BrandKit[] | null>(null);
  const [kit, setKit] = useState<BrandKit | null>(null);
  const [fallback, setFallback] = useState<string | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]>("Identity");
  const [error, setError] = useState<string | null>(null);
  const [parts, setParts] = useState<ApplyOptions | null>(null);
  const [template, setTemplate] = useState("");

  const fail = useCallback((e: unknown) => setError(message_(e)), []);

  /** Lists the kits and shows `id`, else the default, else the newest. */
  const load = useCallback(
    async (id?: string) => {
      await saving;
      const [all, def] = await Promise.all([listKits(), defaultKitId()]);
      setKits(all);
      setFallback(def);
      setKit(all.find((k) => k.id === id) ?? all.find((k) => k.id === def) ?? all[0] ?? null);
      setParts(null);
      setTemplate("");
    },
    []
  );
  useEffect(() => {
    queueMicrotask(() => void load().catch(fail));
  }, [load, fail]);

  /** Every change is saved as it's made, in order. */
  const change = (next: BrandKit) => {
    setKit(next);
    setKits((all) => all?.map((k) => (k.id === next.id ? next : k)) ?? null);
    queueSave(next, fail);
  };
  const patch = (p: Partial<BrandKit>) => change({ ...kit!, ...p });
  const act = (work: () => Promise<unknown>) => {
    setError(null);
    void work().catch(fail);
  };

  const options = useMemo(() => parts ?? (kit ? allOptions(kit) : null), [parts, kit]);

  const upload = (kind: "image" | "font", accept: string, text: string, use: (id: string) => BrandKit, testId = text) => (
    <label className={`${button} inline-block cursor-pointer`}>
      {text}
      <input
        type="file"
        accept={accept}
        className="sr-only"
        data-testid={`brand-upload-${testId}`}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) act(async () => change(use((await addUpload(file, kind)).id)));
        }}
      />
    </label>
  );

  const fontSelect = (name: string, value: string, set: (v: string) => void, extra: [string, string][] = []) => (
    <Select
      name={name}
      value={value}
      onChange={set}
      options={[...extra, ...Object.entries(TEXT_FONTS).map(([k, f]) => [k, f.label] as [string, string]), ...(value.startsWith("asset:") ? [[value, "Uploaded font"] as [string, string]] : [])]}
    />
  );

  const colorFields = () => (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {COLOR_ROLES.map((role) => (
          <Field key={role} name={role[0].toUpperCase() + role.slice(1)}>
            <input type="color" className="mt-1 h-9 w-full" value={kit!.colors[role]} onChange={(e) => patch({ colors: { ...kit!.colors, [role]: e.target.value } })} />
          </Field>
        ))}
      </div>
      <div>
        <p className={label}>Extra palette colors</p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {kit!.colors.custom.map((c, i) => (
            <span key={i} className="flex items-center gap-1">
              <input type="color" aria-label={`Palette color ${i + 1}`} value={c} onChange={(e) => patch({ colors: { ...kit!.colors, custom: kit!.colors.custom.map((x, n) => (n === i ? e.target.value : x)) } })} />
              <button type="button" className="text-xs text-muted underline" onClick={() => patch({ colors: { ...kit!.colors, custom: kit!.colors.custom.filter((_, n) => n !== i) } })}>
                Remove
              </button>
            </span>
          ))}
          <button type="button" className={button} onClick={() => patch({ colors: { ...kit!.colors, custom: [...kit!.colors.custom, "#888888"] } })}>
            Add color
          </button>
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        {(["heading", "body", "caption"] as const).map((slot) => (
          <div key={slot}>
            {fontSelect(`${slot[0].toUpperCase() + slot.slice(1)} font`, kit!.fonts[slot], (v) => patch({ fonts: { ...kit!.fonts, [slot]: v } }))}
            <div className="mt-1">{upload("font", ".ttf,.otf,.woff,.woff2", `Upload ${slot} font`, (id) => ({ ...kit!, fonts: { ...kit!.fonts, [slot]: `asset:${id}` } }))}</div>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted">Uploaded fonts need the Pro plan to export. The built-in fonts don&apos;t.</p>
    </>
  );

  const logoFields = () => {
    const c = kit!.corner;
    const corner = (p: Partial<CornerLogo>) => patch({ corner: { ...c, ...p } });
    return (
      <>
        {SLOTS.map(([slot, name]) => (
          <div key={slot} className="flex flex-wrap items-center gap-2">
            <span className={`${label} w-52`}>{name}</span>
            {kit!.assets[slot] && <Thumb key={kit!.assets[slot]} id={kit!.assets[slot]!} />}
            {upload("image", "image/png,image/jpeg,image/webp,image/svg+xml", "Choose file", (id) => ({ ...kit!, assets: { ...kit!.assets, [slot]: id } }), `Choose ${slot}`)}
            {kit!.assets[slot] && (
              <button type="button" className="text-xs text-muted underline" onClick={() => patch({ assets: { ...kit!.assets, [slot]: undefined } })}>
                Remove
              </button>
            )}
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-2">
          <span className={`${label} w-52`}>Illustrations</span>
          {kit!.assets.illustrations.map((id) => (
            <button key={id} type="button" title="Remove" onClick={() => patch({ assets: { ...kit!.assets, illustrations: kit!.assets.illustrations.filter((x) => x !== id) } })}>
              <Thumb id={id} />
            </button>
          ))}
          {upload("image", "image/png,image/jpeg,image/webp,image/svg+xml", "Add illustration", (id) => ({ ...kit!, assets: { ...kit!.assets, illustrations: [...kit!.assets.illustrations, id] } }))}
        </div>
        <hr className="border-border" />
        <Check name="Show a logo in a corner of the video" on={c.on} onChange={(on) => corner({ on })} />
        <div className="grid gap-2 sm:grid-cols-3">
          <Select name="Position" value={c.position} onChange={(position) => corner({ position })} options={[["top-left", "Top left"], ["top-right", "Top right"], ["bottom-left", "Bottom left"], ["bottom-right", "Bottom right"]]} />
          <Select name="Motion" value={c.loop} onChange={(loop) => corner({ loop })} options={[["none", "Still"], ["pulse", "Pulse"], ["float", "Float"], ["heartbeat", "Heartbeat"]]} />
          <Select name="Shown" value={c.visibility} onChange={(visibility) => corner({ visibility })} options={[["content", "Not over intro and outro"], ["always", "The whole video"]]} />
          <Range name="Size" value={c.size} min={0.04} max={0.35} step={0.01} onChange={(size) => corner({ size })} />
          <Range name="Margin" value={c.margin} min={0} max={0.15} step={0.01} onChange={(margin) => corner({ margin })} />
          <Range name="Opacity" value={c.opacity} min={0.1} max={1} step={0.05} onChange={(opacity) => corner({ opacity })} />
        </div>
        <p className="text-xs text-muted">Logos keep their proportions, inside each shape&apos;s safe area.</p>
      </>
    );
  };

  const captionFields = () => {
    const presets = captionPresetsOf(kit!);
    const current = presets.find((p) => p.id === kit!.captionPresetId) ?? presets[0];
    const custom = kit!.captionPresets.some((p) => p.id === current.id);
    const edit = (p: Partial<CaptionPreset>) => patch({ captionPresets: kit!.captionPresets.map((x) => (x.id === current.id ? { ...x, ...p } : x)) });
    const colors: [CaptionPreset["color"], string][] = [...COLOR_ROLES.map((r) => [r, `Kit ${r}`] as [CaptionPreset["color"], string]), ["#ffffff", "White"], ["#000000", "Black"]];
    return (
      <>
        <Select name="Caption style" value={current.id} onChange={(captionPresetId) => patch({ captionPresetId })} options={presets.map((p) => [p.id, p.name])} />
        <div className="flex gap-2">
          <button
            type="button"
            className={button}
            onClick={() => {
              const copy = { ...current, id: newId("cps"), name: `${current.name} (mine)` };
              patch({ captionPresets: [...kit!.captionPresets, copy], captionPresetId: copy.id });
            }}
          >
            Customize a copy
          </button>
          {custom && (
            <button type="button" className={button} onClick={() => patch({ captionPresets: kit!.captionPresets.filter((p) => p.id !== current.id), captionPresetId: "clean" })}>
              Delete this style
            </button>
          )}
        </div>
        {custom && (
          <div className="grid gap-2 sm:grid-cols-3">
            <Field name="Style name">
              <input className={input} value={current.name} onChange={(e) => edit({ name: e.target.value })} />
            </Field>
            {fontSelect("Font", current.font, (font) => edit({ font }), [["", "Kit caption font"]])}
            <Select name="Weight" value={current.weight} onChange={(weight) => edit({ weight })} options={[[400, "Regular"], [700, "Bold"], [900, "Black"]]} />
            <Range name="Size" value={current.size} min={0.02} max={0.15} step={0.005} onChange={(size) => edit({ size })} />
            <Select name="Text color" value={current.color} onChange={(color) => edit({ color })} options={colors} />
            <Select name="Highlight color" value={current.highlight} onChange={(highlight) => edit({ highlight })} options={colors} />
            <Select name="Background color" value={current.background} onChange={(background) => edit({ background })} options={colors} />
            <Range name="Background strength" value={current.backgroundOpacity} min={0} max={1} step={0.05} onChange={(backgroundOpacity) => edit({ backgroundOpacity })} />
            <Select name="Outline color" value={current.strokeColor} onChange={(strokeColor) => edit({ strokeColor })} options={colors} />
            <Range name="Outline" value={current.strokeWidth} min={0} max={0.2} step={0.01} onChange={(strokeWidth) => edit({ strokeWidth })} />
            <Range name="Height on screen" value={current.y} min={0.1} max={0.92} step={0.01} onChange={(y) => edit({ y })} />
            <Range name="Line spacing" value={current.lineHeight} min={0.8} max={2} step={0.05} onChange={(lineHeight) => edit({ lineHeight })} />
            <Select name="Word highlighting" value={current.anim} onChange={(anim) => edit({ anim })} options={[["none", "None"], ["words", "Word by word"], ["karaoke", "Karaoke"]]} />
            <Select name="Entrance" value={current.animIn} onChange={(animIn) => edit({ animIn })} options={[["none", "None"], ["fade", "Fade"], ["pop", "Pop"], ["slideup", "Slide up"], ["bounce", "Bounce"]]} />
            <div className="space-y-1">
              <Check name="Shadow" on={current.shadow} onChange={(shadow) => edit({ shadow })} />
              <Check name="Capital letters" on={current.uppercase} onChange={(uppercase) => edit({ uppercase })} />
              <Check name="Highlight a key word" on={current.keywords} onChange={(keywords) => edit({ keywords })} />
            </div>
          </div>
        )}
        <p className="text-xs text-muted">Applying restyles the captions the project already has. Karaoke needs the Lite plan or higher to export.</p>
      </>
    );
  };

  const sequences = (which: "intros" | "outros") => {
    const chosenKey = which === "intros" ? "introId" : "outroId";
    const list = kit![which];
    const chosen = kit![chosenKey];
    const current = list.find((s) => s.id === chosen);
    const edit = (p: Partial<SequencePreset>) => patch({ [which]: list.map((s) => (s.id === chosen ? { ...s, ...p } : s)) });
    const anims: [SequencePreset["logoIn"], string][] = [["none", "None"], ["fade", "Fade"], ["pop", "Pop"], ["slideup", "Slide up"], ["zoomin", "Zoom in"], ["bounce", "Bounce"]];
    const title = which === "intros" ? "Intro" : "Outro";
    return (
      <fieldset className="space-y-2 rounded-2xl border border-border p-3">
        <legend className={label}>{title}</legend>
        <Select name={`${title} used`} value={chosen} onChange={(v) => patch({ [chosenKey]: v })} options={[["", "None"], ...list.map((s) => [s.id, s.name] as [string, string])]} />
        <div className="flex gap-2">
          <button
            type="button"
            className={button}
            onClick={() => {
              const from = current ?? list[0];
              const next: SequencePreset = { ...(from ?? { seconds: 3, background: "background", showLogo: true, showName: true, showSlogan: false, cta: "", handle: "", logoIn: "pop", textIn: "fade", out: "fade", music: "" }), id: newId("seq"), name: `${title} ${list.length + 1}` };
              patch({ [which]: [...list, next], [chosenKey]: next.id });
            }}
          >
            New {title.toLowerCase()} preset
          </button>
          {current && (
            <button type="button" className={button} onClick={() => patch({ [which]: list.filter((s) => s.id !== chosen), [chosenKey]: "" })}>
              Delete preset
            </button>
          )}
        </div>
        {current && (
          <div className="grid gap-2 sm:grid-cols-3">
            <Field name="Preset name">
              <input className={input} value={current.name} onChange={(e) => edit({ name: e.target.value })} />
            </Field>
            <Select name="Length" value={current.seconds} onChange={(seconds) => edit({ seconds })} options={[1.5, 2, 3, 4, 5, 7, 10].map((s) => [s, `${s} seconds`])} />
            <Select name="Background" value={current.background} onChange={(background) => edit({ background })} options={COLOR_ROLES.map((r) => [r, `Kit ${r}`])} />
            <Field name="Call to action">
              <input className={input} value={current.cta} onChange={(e) => edit({ cta: e.target.value })} />
            </Field>
            <Field name="Website or social handle">
              <input className={input} value={current.handle} onChange={(e) => edit({ handle: e.target.value })} />
            </Field>
            <Select name="Music" value={current.music} onChange={(music) => edit({ music })} options={[["", "Silent"], ...Object.entries(MUSIC_STYLES).map(([k, s]) => [k, s.label] as [string, string])]} />
            <Select name="Logo entrance" value={current.logoIn} onChange={(logoIn) => edit({ logoIn })} options={anims} />
            <Select name="Text entrance" value={current.textIn} onChange={(textIn) => edit({ textIn })} options={anims} />
            <Select name="Exit" value={current.out} onChange={(out) => edit({ out })} options={[["none", "None"], ["fade", "Fade"], ["pop", "Pop"], ["slideup", "Slide up"], ["zoomout", "Zoom out"]]} />
            <Check name="Logo" on={current.showLogo} onChange={(showLogo) => edit({ showLogo })} />
            <Check name="Brand name" on={current.showName} onChange={(showName) => edit({ showName })} />
            <Check name="Slogan" on={current.showSlogan} onChange={(showSlogan) => edit({ showSlogan })} />
          </div>
        )}
      </fieldset>
    );
  };

  const text = (name: string, key: "name" | "description" | "website" | "category" | "slogan", hint = "") => (
    <Field name={name}>
      <input className={input} value={kit![key]} placeholder={hint} onChange={(e) => change({ ...kit!, [key]: e.target.value })} />
    </Field>
  );

  return (
    <div className="fixed inset-0 z-[65] flex flex-col bg-background" role="dialog" aria-modal="true" aria-label="Brand Kit">
      <header className="flex flex-wrap items-center gap-2 border-b border-border bg-surface/80 px-4 py-2">
        <h1 className="text-sm font-bold text-foreground">Brand Kit</h1>
        <span className="hidden text-xs text-muted sm:inline">Kept on this computer</span>
        <span className="ml-auto" />
        <button type="button" className={button} onClick={() => act(async () => load((await createKit()).id))}>
          New brand kit
        </button>
        <label className={`${button} cursor-pointer`}>
          Import
          <input
            type="file"
            accept={`.${PACKAGE_EXT}`}
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) act(async () => load((await importKit(file)).id));
            }}
          />
        </label>
        <button type="button" onClick={onClose} className={button}>
          Back to editor
        </button>
      </header>
      {error && (
        <p role="alert" className="px-4 py-2 text-sm font-medium text-rose-600">
          {error}
        </p>
      )}

      {!kit || !options ? (
        <p className="p-6 text-sm text-muted">{kits ? "No brand kits yet. Make one, or import a kit file." : "Loading…"}</p>
      ) : (
        <main className="grid flex-1 gap-4 overflow-y-auto p-4 lg:grid-cols-[13rem_1fr_24rem] lg:overflow-hidden">
          <nav aria-label="Brand kits" className="space-y-1 lg:overflow-y-auto">
            {kits!.map((k) => (
              <button
                key={k.id}
                type="button"
                aria-current={k.id === kit.id}
                onClick={() => act(() => load(k.id))}
                className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs ${k.id === kit.id ? "btn-primary" : "btn-secondary"}`}
              >
                <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: k.colors.primary }} />
                <span className="min-w-0 flex-1 truncate">{k.name}</span>
                {k.id === fallback && <span className="opacity-70">Default</span>}
              </button>
            ))}
          </nav>

          <section className="space-y-3 lg:overflow-y-auto lg:pr-1">
            <div className="flex flex-wrap gap-2">
              <button type="button" className={button} onClick={() => act(async () => (await setDefaultKit(fallback === kit.id ? null : kit.id), load(kit.id)))}>
                {fallback === kit.id ? "Stop using as default" : "Set as default"}
              </button>
              <button type="button" className={button} onClick={() => act(async () => (await saving, load((await duplicateKit(kit.id)).id)))}>
                Duplicate
              </button>
              <button
                type="button"
                className={button}
                onClick={() =>
                  act(async () => {
                    await saving;
                    await saveExportFile(await exportKit(kit), `${kit.name}.${PACKAGE_EXT}`, "brand");
                  })
                }
              >
                Export
              </button>
              <button
                type="button"
                className={button}
                onClick={() =>
                  act(async () => {
                    if (!(await confirmAction(`Delete the brand kit "${kit.name}"? Projects it was applied to keep their look.`, { okLabel: "Delete brand kit" }))) return;
                    await saving;
                    await deleteKit(kit.id);
                    await load();
                  })
                }
              >
                Delete
              </button>
            </div>
            <div className="flex flex-wrap gap-1" role="tablist">
              {TABS.map((t) => (
                <button key={t} type="button" role="tab" aria-selected={t === tab} onClick={() => setTab(t)} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${t === tab ? "btn-primary" : "btn-secondary"}`}>
                  {t}
                </button>
              ))}
            </div>
            {tab === "Identity" && (
              <div className="grid gap-2 sm:grid-cols-2">
                {text("Brand name", "name")}
                {text("Category", "category", "Bakery, studio, school…")}
                {text("Slogan", "slogan")}
                {text("Description", "description")}
                <Field name="Website">
                  <input
                    className={input}
                    defaultValue={kit.website}
                    key={kit.id}
                    placeholder="https://"
                    onBlur={(e) => change({ ...kit, website: /^https?:\/\/\S+$/i.test(e.target.value.trim()) ? e.target.value.trim() : "" })}
                  />
                </Field>
                <Select name="Usual shape of video" value={kit.export.aspect} onChange={(aspect) => patch({ export: { aspect } })} options={[["", "Keep the project's"], ["16:9", "16:9"], ["9:16", "9:16"], ["1:1", "1:1"], ["4:5", "4:5"], ["4:3", "4:3"]]} />
              </div>
            )}
            {tab === "Colors and fonts" && <div className="space-y-3">{colorFields()}</div>}
            {tab === "Logos" && <div className="space-y-3">{logoFields()}</div>}
            {tab === "Captions" && <div className="space-y-3">{captionFields()}</div>}
            {tab === "Intro and outro" && (
              <div className="space-y-3">
                {sequences("intros")}
                {sequences("outros")}
              </div>
            )}
          </section>

          <aside className="space-y-3 lg:overflow-y-auto">
            <BrandPreview key={kit.id} kit={kit} options={options} />
            <div className="space-y-2 rounded-2xl border border-border p-3">
              <h2 className="text-sm font-semibold text-foreground">Apply to the open project</h2>
              <Select
                name="Template"
                value={template}
                onChange={(id) => {
                  setTemplate(id);
                  setParts(BRAND_TEMPLATES.find((t) => t.id === id)?.options ?? null);
                }}
                options={[["", "The kit's own settings"], ...BRAND_TEMPLATES.map((t) => [t.id, `${t.label} (${t.options.aspect})`] as [string, string])]}
              />
              <div className="grid grid-cols-2 gap-1">
                {(
                  [
                    ["captions", "Caption style"],
                    ["titles", "Titles and shapes"],
                    ["cornerLogo", "Corner logo"],
                    ["intro", "Intro"],
                    ["outro", "Outro"],
                  ] as const
                ).map(([k, name]) => (
                  <Check key={k} name={name} on={options[k]} onChange={(on) => setParts({ ...options, [k]: on })} />
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  className="btn-primary rounded-full px-4 py-2 text-xs font-semibold disabled:opacity-50"
                  onClick={() =>
                    act(async () => {
                      await saving;
                      onApply(kit.id, { aspect: kit.export.aspect || undefined, ...options });
                    })
                  }
                >
                  {busy ? "Applying…" : "Apply to project"}
                </button>
                <button type="button" disabled={busy} className={button} onClick={() => onApply("", options)}>
                  Remove brand items
                </button>
              </div>
              {message && (
                <p role="status" className="text-xs text-foreground">
                  {message}
                </p>
              )}
            </div>
          </aside>
        </main>
      )}
    </div>
  );
}
