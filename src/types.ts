/** Shared types for the Inkbleed tool. */

export type Mode = "text" | "art";
export type Layout = "centered" | "label";
export type DirMode = "auto" | "ltr" | "rtl";
export type Direction = "ltr" | "rtl";
export type BgMode = "paper" | "flat" | "transparent";
export type ExportFormat = "png" | "jpg" | "svg";
export type Align = "auto" | "left" | "center" | "right";

export interface FontDef {
  name: string;
  family: string;
  cat: string;
}

export interface Example {
  layout: Layout;
  text: string;
}

export interface Dims {
  w: number;
  h: number;
}

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** An uploaded image tagged with a cache id by the upload code. */
export type TexImage = HTMLImageElement & { _texId?: string };

export interface AppState {
  mode: Mode;
  layout: Layout;
  dirMode: DirMode;
  seed: number;
  artwork: TexImage | null;
  artworkName: string;
  comparing: boolean;
  fontFamily: string;
  fontName: string;
  customFont: FontDef | null;
  bgMode: BgMode;
  exportFormat: ExportFormat;
  align: Align;
  zoom: string;
  paperTex: TexImage | null;
  paperTexName: string;
  grungeTex: TexImage | null;
  grungeTexName: string;
  /** Fitted glyph size at 1080px sheet width, set while drawing the source. */
  _glyph1080: number;
  /** Bumped when a webfont finishes loading, to bust the source cache. */
  _fontEpoch?: number;
}

/** Effect slider values keyed by control id. */
export type EffectValues = Record<string, number>;

/* ---- Markdown source ---- */

export interface Token {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  spaceAfter?: boolean;
  /** Measured word width, set during wrapping. */
  w?: number;
}

export interface Block {
  type: string;
  tokens: Token[];
  label?: Token[];
  gap?: number;
}

export interface Line {
  words: Token[];
  width: number;
}

export interface Cell {
  line?: Line;
  x: number;
  w: number;
  align: string;
  muted?: boolean;
  bullet?: boolean;
}

export interface Row {
  y: number;
  h: number;
  size: number;
  weight: number;
  cells: Cell[];
}

/* ---- Rendering pipeline ---- */

/** Float32 field buffer (cache fields may come from either buffer kind). */
export type F32 = Float32Array<ArrayBufferLike>;

export interface NoiseFields {
  step: number;
  gw: number;
  gh: number;
  dx: F32;
  dy: F32;
  fibre: F32;
  mottle: F32;
  blotch: F32;
  scratch: F32;
  crease: F32;
}

export interface TextureField {
  lum: F32;
  mean: number;
}

export interface SourceField {
  key: string;
  alpha: F32;
  data: F32;
  keepColour: boolean;
  glyph: number;
}

/* ---- Export ---- */

export interface SvgLevel {
  t: number;
  o: number;
}

export interface ColourBin extends Rgb {
  hex?: string;
}

export interface ExportResult {
  blob: Blob | null;
  width: number;
  height: number;
  format: string;
  pathCount?: number;
  contourCount?: number;
  fileSize?: number;
  note?: string;
}

/** Verification handle exposed on window, as in the original single file. */
export interface InkLabHandle {
  render: (w?: number, h?: number) => HTMLCanvasElement;
  loadArtworkFile: (file: File | undefined) => Promise<boolean>;
  loadTextureFile: (file: File | undefined, kind: string) => Promise<boolean>;
  loadFontFile: (file: File | undefined) => Promise<boolean>;
  generateExport: (format?: string) => Promise<ExportResult>;
  parseMarkdown: (text: string) => Block[];
  canvasDims: () => Dims;
  exportDims: () => Dims;
  resetAll: () => void;
  undo: () => void;
  redo: () => void;
  pushHistory: () => void;
  historyState: () => { length: number; index: number };
  state: AppState;
}

declare global {
  interface Window {
    __inkLab: InkLabHandle;
  }
}
