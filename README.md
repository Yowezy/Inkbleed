# Inkbleed

A single-file browser tool that makes type and logos look like ink spreading
into paper — a worn photocopy / stamped-print effect you can tune live and
export as a PNG.

## Features

- Type text or use a logo as the artwork source
- Ink-spread controls: softness, spread, and wobble
- Ink and background colour controls, including hex input
- Multiple font choices, including Arabic typefaces
- Live preview while you adjust
- PNG download of the finished artwork

## Usage

Open `index.html` in any modern browser. Type your text (or set up your
logo), adjust the ink controls and colours until the spread looks right,
then download the result as a PNG.

## Run locally

No build step and no dependencies to install. Either open the file
directly:

```bash
open index.html
```

or serve the folder with any static server, for example:

```bash
python3 -m http.server 8000
```

then visit `http://localhost:8000`.

Note: the tool loads fonts from Google Fonts, so an internet connection is
needed for the full font list. Everything else runs locally in the browser.
