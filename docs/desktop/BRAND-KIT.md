# Brand Kit (desktop app)

A brand kit holds a brand's name, colors, fonts, logos, caption style, intro and
outro. It can be applied to any project, and the AI Auto Creator can apply it to
the versions it makes. Everything is stored and processed on the computer: no
account, no external service, no cloud credits.

## Architecture

| Part | File |
| --- | --- |
| Types and built-in caption styles | `src/lib/editor/brand/types.ts` |
| Validation of kits and asset files | `src/lib/editor/brand/schema.ts` |
| Storage (IndexedDB `wipeclip-brand`) | `src/lib/editor/brand/store.ts` |
| Export and import (`.wipeclipbrand`) | `src/lib/editor/brand/packageFile.ts` |
| Safe areas, sizing, wrapping, contrast | `src/lib/editor/brand/layout.ts` |
| Putting a kit on a project | `src/lib/editor/brand/apply.ts` |
| Browser side (pictures, fonts, music) | `src/lib/editor/brand/media.ts` |
| Templates | `src/lib/editor/brand/templates.ts` |
| Screen and preview | `src/components/brand/` |

Applying a kit produces ordinary clips, layers, audio and sources. The editor and
the export need nothing new to draw them, and they stay editable.

- What the kit added has ids starting `brd_`. Applying again, or applying
  another kit, replaces those items. "Remove brand items" deletes them.
- An intro or outro is a held frame of the first or last clip with a background,
  logo and text on top. Later items move with it.
- Applying is one undo step.

## Schema (version 1)

`BrandKit`: `schema`, `id`, `createdAt`, `updatedAt`, `name`, `description`,
`website` (http or https only), `category`, `slogan`, `colors` (primary,
secondary, accent, background, text, custom list), `fonts` (heading, body,
caption; a built-in font key or `asset:<id>`), `assets` (logo, logoAlt,
logoLight, logoDark, cornerLogo, illustrations), `captionPresets` (custom
styles), `captionPresetId`, `corner`, `intros`, `outros`, `introId`, `outroId`,
`export.aspect`.

Files are stored once in a separate object store and referenced by id. A
duplicated kit shares them; a file is removed when no kit refers to it.

The project format gained one optional field, `TextStyle.keywords`. Older
projects load unchanged.

## Export and import

A `.wipeclipbrand` file is a zip holding `brand.json` and the kit's files.
Import checks sizes, paths and file contents, rebuilds the kit field by field,
rejects newer schema versions, and gives the files new ids. Accepted files are
PNG, JPEG, WebP, TTF, OTF, WOFF and WOFF2. An SVG picked in the app is converted
to PNG before it is stored; an SVG inside a package is refused.

## Tests

```
npm run desktop:test:js
```

`tests/desktop/brandKit.test.ts` covers the kit store, default kit, schema, asset
checks, package round trip and rejection, layout in all five shapes, applying,
reapplying, removing, undo and redo, missing files, caption styles, templates and
project file compatibility. `tests/desktop/autoCreator.test.ts` covers branded
Auto Creator versions.

The check in a real browser with the local engine compares the editor's picture
with the exported frames:

```
npx next dev desktop --port 3100
node tests/desktop/manual/preview-brand.mjs http://localhost:3100/ out-dir
```

Last run (2026-12-24, 46 checks passed):

| Measure | Result |
| --- | --- |
| Preview against export, intro / video / outro | 0.9 / 3.0 / 1.2 mean difference of 255 |
| Preview redraw when the shape changes | about 0.53 s, including a 0.2 s delay |
| Applying a kit (640x360 project, silent sequences) | about 0.7 s |
| Export of the branded 12 s project at 720p | 16 to 35 s across runs |

The comparison uses muted footage. With fully saturated color bars the editor's
picture and the exported file differ in color rendering (16 to 28 of 255 was
seen, part of it from a wrong seek in an early version of the script), with all
brand layers in the same places.

No comparison was made of export time with and without a kit, and nothing was
measured on an RTX 2060.

## Manual testing

1. `npm run desktop:dev`, then open a video project with a title and captions.
2. Open **Brand Kit** (start screen, or the More menu) and make a new kit.
3. Set the name, colors and a logo. Choose an intro and an outro.
4. Switch the preview between shapes and between Video, Intro and Outro.
5. Press **Apply to project**, go back, play it, undo, redo.
6. Export the video and compare it with the editor.
7. Export the kit, delete it, import the file.
8. In the AI Auto Creator, check that the default kit is preselected and
   generate the versions.

## Known limitations

- Captions made after a kit was applied are not branded until it is applied again.
- Changing the project's shape afterwards does not resize intro and outro
  backgrounds or move brand items. Apply the kit again.
- "Capital letters" rewrites the caption text. Only Undo brings the old casing back.
- Key word highlighting works on straight text only, not curved or animated letters.
- Sound for intros and outros is generated music only; there are no separate
  sound effects or picked audio files.
- Illustrations are stored with the kit but not placed automatically.
- Templates choose the shape, caption style and parts. They do not rearrange footage.
- The preview shows animations at rest.
- Uploaded fonts need the Pro plan to export and karaoke captions need Lite or
  higher, as elsewhere in the editor.
- The Auto Creator's rough preview does not show the brand look; open the version
  in the editor.
- Nothing has been tried in an installed, packaged build. The development build
  (`npm run desktop:dev`) was checked on 2026-12-24: apply, undo, redo, reapply,
  intro music, export, saving a kit through the native dialog, import, delete.
