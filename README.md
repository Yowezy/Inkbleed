![Inkbleed — make type bleed](docs/banner.svg)

# Inkbleed

**Yas's Ink Lab** — a browser tool that makes type and logos look like ink
spreading into paper: a worn photocopy / stamped-print effect you tune live
and export as PNG, JPG or true-vector SVG.

The banner above was made with the tool itself: blue ink on grey paper,
Archivo ExtraBold, centered layout, seed 7953.

## Features

- **Text source** — Markdown (`#` headings, `**bold**`, `*italic*`, `` `code` ``,
  `-` lists, `Label | value` rows), three built-in examples (Poster, Spec, Block — previews that keep
  your own text and restore it on a second click), centered or
  label+value layout, auto/LTR/RTL direction (Arabic included), alignment,
  weight, size, line height, padding and letter spacing.
- **Artwork source** — upload or drag in a logo/image (PNG, SVG, JPG, WebP),
  scale it, keep its original colours or print it in the ink colour, and
  invert light artwork on dark.
- **Fonts** — 18 built-in typefaces (sans, display, serif, mono, hand and
  Arabic) with search, plus uploading your own WOFF2/TTF/OTF font.
- **Ink bleed effect** — softness and spread; wobble, wobble size and edge
  roughness; fibre, tooth, paper grain, creases, wear, scratches and dust;
  a finish-soften pass; five built-in presets (Light print, Classic bleed,
  Heavy soak, Photocopy, Almost clean) plus your own presets saved in the
  browser; seeded randomness with a new-seed button; hold-to-compare against
  the original; reset effect / reset everything.
- **Your textures** — upload paper and grunge textures, each with opacity
  and scale controls, feeding the same print pipeline.
- **Colour** — ink and background swatches, colour pickers and hex input;
  paper, flat or transparent background.
- **Canvas** — Post 4:5, Square, Story 9:16, Wide 16:9, A4 at 150/300 dpi,
  or a custom size; fit/50%/100% preview zoom with pan; undo/redo
  (buttons and Ctrl/Cmd+Z); dark/light theme.
- **Export** — PNG, JPG, or SVG traced into editable vector paths (no
  embedded raster), at 1×/1.5×/2×/3× scale, via download or copy-PNG to
  the clipboard.

## Run locally

```bash
npm install
npm run dev
```

Then open the URL Vite prints. Fonts load from Google Fonts, so an internet
connection is needed for the full font list; everything else runs locally
in the browser.

## Build

```bash
npm run build   # typecheck (tsc --noEmit) + vite build into dist/
npm run preview # serve the production build locally
```

## Project structure

TypeScript + Vite, no framework. The interface follows the shadcn/ui
design system (semantic tokens and component styles in vanilla CSS) with
official Lucide icons, each paired with a visible text label.

| File | Contents |
| --- | --- |
| `index.html` | Markup shell — every panel and control |
| `src/style.css` | shadcn/ui design tokens and component styles (vanilla CSS) |
| `src/types.ts` | Shared types |
| `src/state.ts` | App state, examples/fonts/presets/swatches, helpers |
| `src/exampleSession.ts` | Non-destructive example previews: stash and restore user text |
| `src/effect.ts` | Rendering pipeline: seeded noise, Markdown layout, print composite, PNG/JPG/SVG export generation |
| `src/ui.ts` | DOM wiring for every control, uploads, history, presets, boot |
| `src/main.ts` | Entry point |
| `docs/banner.svg` | README banner, rendered by the effect pipeline |
