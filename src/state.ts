/**
 * Application state, static catalogues (examples, fonts, canvas presets,
 * effect presets, swatches) and small shared helpers.
 *
 * Control values themselves live in the DOM, exactly as in the original
 * single-file tool; `state` only holds what has no control of its own.
 */
import type {
  AppState, Dims, Direction, EffectValues, Example, FontDef, Rgb,
} from "./types";

/** Element lookup by id. Defaults to HTMLInputElement, which covers the
 *  value/checked/hidden surface most controls use; pass a type argument
 *  for canvases, buttons and other elements. */
export function $<T extends HTMLElement = HTMLInputElement>(id: string): T {
  return document.getElementById(id) as T;
}

export const EXAMPLES: Record<string, Example> = {
  poster: { layout:"centered", text:
"# INK BLEED\n## Print like a worn photocopy.\nType **anything** — headings, *emphasis* and lists soak into the paper.\n- Feathered edges\n- Uneven ink density\n- Dirty grey paper" },
  spec: { layout:"label", text:
"# STUDIO SPEC\nClient | Yas's Ink Lab\nFormat | Post 4 : 5\nInk | Carbon black\nPaper | Recycled grey, heavy tooth\nFinish | Photocopy, worn edges\n- Markdown headings & lists\n- **Bold** and *italic* inline" },
  block: { layout:"label", text:
"## Notes on ink\nInk does not sit on paper, it **soaks into** it. Strokes thicken, edges feather, and density pools where the sheet drinks deepest.\n\nA worn photocopy adds its own history: *grey blotches*, hairline scratches, dust, and the soft halo of ink bleeding past every letterform.\n\n- Set the words\n- Tune the bleed\n- Print it worn" }
};
export const DEFAULT_TEXT = EXAMPLES.poster.text;

export const FONTS: FontDef[] = [
  { name:"Archivo", family:"'Archivo', sans-serif", cat:"Sans" },
  { name:"Libre Franklin", family:"'Libre Franklin', sans-serif", cat:"Sans" },
  { name:"Work Sans", family:"'Work Sans', sans-serif", cat:"Sans" },
  { name:"DM Sans", family:"'DM Sans', sans-serif", cat:"Sans" },
  { name:"Oswald", family:"'Oswald', sans-serif", cat:"Display" },
  { name:"Bebas Neue", family:"'Bebas Neue', sans-serif", cat:"Display" },
  { name:"Permanent Marker", family:"'Permanent Marker', cursive", cat:"Display" },
  { name:"Playfair Display", family:"'Playfair Display', serif", cat:"Serif" },
  { name:"Lora", family:"'Lora', serif", cat:"Serif" },
  { name:"Merriweather", family:"'Merriweather', serif", cat:"Serif" },
  { name:"Libre Baskerville", family:"'Libre Baskerville', serif", cat:"Serif" },
  { name:"IBM Plex Mono", family:"'IBM Plex Mono', monospace", cat:"Mono" },
  { name:"Space Mono", family:"'Space Mono', monospace", cat:"Mono" },
  { name:"JetBrains Mono", family:"'JetBrains Mono', monospace", cat:"Mono" },
  { name:"Caveat", family:"'Caveat', cursive", cat:"Hand" },
  { name:"Plex Arabic", family:"'IBM Plex Sans Arabic', sans-serif", cat:"Arabic" },
  { name:"Cairo", family:"'Cairo', sans-serif", cat:"Arabic" },
  { name:"Amiri", family:"'Amiri', serif", cat:"Arabic" }
];

export const CANVAS_PRESETS: Record<string, Dims> = {
  "post":{w:1080,h:1350}, "square":{w:1080,h:1080}, "story":{w:1080,h:1920},
  "wide":{w:1920,h:1080}, "a4-150":{w:1240,h:1754}, "a4-300":{w:2480,h:3508}
};

export const state: AppState = {
  mode:"text", layout:"centered", dirMode:"auto", seed:4173,
  artwork:null, artworkName:"", comparing:false,
  fontFamily:FONTS[0].family, fontName:FONTS[0].name, customFont:null,
  bgMode:"paper", exportFormat:"png", align:"auto", zoom:"fit",
  paperTex:null, paperTexName:"", grungeTex:null, grungeTexName:"",
  _glyph1080:72
};

export const EFFECT_IDS: string[] = ["softness","spread","wobble","wobbleSize","rough",
  "fibre","tooth","grain","creases","wear","scratches","dust","soften"];
/* Defaults reproduce the approved print: the ageing sliders split effects
   that were already in it, so they start low instead of stacking on top. */
export const DEFAULTS: EffectValues = { softness:3.4, spread:52, wobble:3, wobbleSize:46, rough:38,
  fibre:55, tooth:45, grain:72, creases:6, wear:8, scratches:30, dust:40, soften:0 };
export const PRESETS: Record<string, EffectValues> = {
  light:   { softness:2.1, spread:33, wobble:1.5, wobbleSize:53, rough:26, fibre:35, tooth:29, grain:45, creases:0, wear:0, scratches:10, dust:18, soften:0 },
  classic: { softness:3.4, spread:52, wobble:3,   wobbleSize:46, rough:38, fibre:55, tooth:45, grain:72, creases:6, wear:8, scratches:30, dust:40, soften:0 },
  soak:    { softness:6.0, spread:66, wobble:5,   wobbleSize:40, rough:46, fibre:70, tooth:56, grain:82, creases:33, wear:21, scratches:50, dust:55, soften:6 },
  copy:    { softness:3.2, spread:59, wobble:2.2, wobbleSize:36, rough:49, fibre:65, tooth:63, grain:88, creases:64, wear:30, scratches:71, dust:70, soften:10 },
  clean:   { softness:0.8, spread:15, wobble:0.8, wobbleSize:57, rough:15, fibre:20, tooth:16, grain:24, creases:0,  wear:0,  scratches:0,  dust:0,  soften:0 }
};
export const SWATCHES: Record<string, string[]> = {
  ink: ["#16130e","#1d3fae","#b3261e","#14532d","#4c1d95","#ffffff"],
  bg:  ["#e9e8e3","#f5f4f0","#ffffff","#e8e200","#16130e","#dfe7f5"]
};

/* ---------------- helpers ---------------- */
export function num(id: string): number{ return parseFloat($(id).value); }
export function clamp(v: number, lo: number, hi: number): number{ return Math.min(hi,Math.max(lo,v)); }
export function hexToRgb(hex: string): Rgb{
  var h=hex.replace("#","");
  if(h.length===3) h=h.split("").map(function(c){return c+c;}).join("");
  var n=parseInt(h,16);
  return { r:(n>>16)&255, g:(n>>8)&255, b:n&255 };
}
function isRtlText(t: string): boolean{
  var m=t.match(/[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]|[A-Za-z]/);
  return m ? /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(m[0]) : false;
}
export function effectiveDir(): Direction{
  if(state.dirMode!=="auto") return state.dirMode;
  return isRtlText($("textInput").value) ? "rtl" : "ltr";
}
export function canvasDims(): Dims{
  var v=$("canvasSelect").value;
  if(v==="custom"){
    return { w:Math.round(clamp(num("customW")||1080,200,6000)),
             h:Math.round(clamp(num("customH")||1350,200,6000)) };
  }
  return CANVAS_PRESETS[v] || CANVAS_PRESETS["post"];
}
export function exportDims(): Dims{
  var d=canvasDims(), s=parseFloat($("exportScale").value)||1;
  var w=Math.round(d.w*s), h=Math.round(d.h*s);
  var maxPx=36000000, px=w*h;
  if(px>maxPx){ var f=Math.sqrt(maxPx/px); w=Math.round(w*f); h=Math.round(h*f); }
  return { w:w, h:h };
}

