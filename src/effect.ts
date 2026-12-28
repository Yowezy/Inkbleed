/**
 * The ink-bleed rendering pipeline: seeded noise fields, Markdown source
 * layout, the print composite, and PNG/JPG/SVG export generation.
 *
 * Includes every response curve and cache used by the print effect.
 */
import { $, clamp, effectiveDir, exportDims, hexToRgb, num, state } from "./state";
import type {
  Block, F32, Cell, ColourBin, Dims, ExportResult, Line, NoiseFields, Row,
  SourceField, SvgLevel, TexImage, TextureField, Token,
} from "./types";

/** Drop cached uploaded-texture fields (after upload / clear / reset). */
export function clearTextureCache(): void {
  texCache = {};
}

/** Drop every size-keyed render cache. Called around large exports so
 *  preview fields and export fields never coexist, and export-size
 *  fields are not retained afterwards. */
export function clearRenderCaches(): void {
  noiseCache={ key:"", fields:null };
  dispCache={ key:"", dx:null, dy:null };
  grainCache={ key:"", data:null };
  texCache={};
  sourceCache={ key:"", alpha:new Float32Array(0), data:new Float32Array(0), keepColour:false, glyph:72 };
  inkCache={ key:"", alpha:null, halo:null, colour:null };
}

/* ---------------- seeded noise fields ---------------- */
const GRAD_X: number[] =[1,-1,0,0,0.7071,-0.7071,0.7071,-0.7071];
const GRAD_Y: number[] =[0,0,1,-1,0.7071,0.7071,-0.7071,-0.7071];
function makePermutation(seed: number): number[]{
  var rand=(seed*2654435761)>>>0, perm: number[] = [], i: number, j: number, tmp: number;
  function next(): number { rand^=rand<<13; rand^=rand>>>17; rand^=rand<<5; rand>>>=0; return rand/4294967296; }
  for(i=0;i<256;i++) perm[i]=i;
  for(i=255;i>0;i--){ j=Math.floor(next()*(i+1)); tmp=perm[i]; perm[i]=perm[j]; perm[j]=tmp; }
  return perm.concat(perm);
}
function fade(t: number): number{ return t*t*t*(t*(t*6-15)+10); }
function perlin2(perm: number[], x: number, y: number): number{
  var xi=Math.floor(x), yi=Math.floor(y);
  var xf=x-xi, yf=y-yi, u=fade(xf), v=fade(yf);
  xi&=255; yi&=255;
  var h00=perm[perm[xi]+yi]&7,   h10=perm[perm[xi+1]+yi]&7;
  var h01=perm[perm[xi]+yi+1]&7, h11=perm[perm[xi+1]+yi+1]&7;
  var d00=GRAD_X[h00]*xf+GRAD_Y[h00]*yf;
  var d10=GRAD_X[h10]*(xf-1)+GRAD_Y[h10]*yf;
  var d01=GRAD_X[h01]*xf+GRAD_Y[h01]*(yf-1);
  var d11=GRAD_X[h11]*(xf-1)+GRAD_Y[h11]*(yf-1);
  return ((d00+(d10-d00)*u)*(1-v)+(d01+(d11-d01)*u)*v)*1.3;
}
function fbm2(perm: number[], x: number, y: number, octaves: number, decay?: number): number{
  var total=0, amp=0.55, norm=0, i;
  decay=decay||0.55;
  for(i=0;i<octaves;i++){
    total+=perlin2(perm,x,y)*amp; norm+=amp;
    x=x*2.03+13.7; y=y*2.03+7.3; amp*=decay;
  }
  return total/norm;
}
function seededRand(seed: number): () => number{
  var s=seed>>>0;
  return function(){ s^=s<<13; s^=s>>>17; s^=s<<5; s>>>=0; return s/4294967296; };
}
export let noiseCache: { key: string; fields: NoiseFields | null } = { key: "", fields: null };
export let dispCache: { key: string; dx: F32 | null; dy: F32 | null } = { key: "", dx: null, dy: null };
function noiseFields(W: number, H: number, scale: number, wobbleSize: number): NoiseFields{
  var step=W>1400?3:2, gw=Math.ceil(W/step)+2, gh=Math.ceil(H/step)+2;
  var key=[W,H,state.seed].join("|");
  var dispKey=key+"|"+wobbleSize.toFixed(2);
  if(noiseCache.key===key && dispCache.key===dispKey){
    var hit=noiseCache.fields!;
    return { step:step, gw:gw, gh:gh, dx:dispCache.dx!, dy:dispCache.dy!,
      fibre:hit.fibre, mottle:hit.mottle, blotch:hit.blotch,
      scratch:hit.scratch, crease:hit.crease };
  }
  var fields: NoiseFields = { step:step, gw:gw, gh:gh,
    dx:new Float32Array(gw*gh), dy:new Float32Array(gw*gh),
    fibre:new Float32Array(gw*gh), mottle:new Float32Array(gw*gh),
    blotch:new Float32Array(gw*gh), scratch:new Float32Array(gw*gh),
    crease:new Float32Array(gw*gh) };
  var needStatic=noiseCache.key!==key, needDisp=dispCache.key!==dispKey;
  if(!needStatic){
    fields.fibre=noiseCache.fields!.fibre; fields.mottle=noiseCache.fields!.mottle;
    fields.blotch=noiseCache.fields!.blotch; fields.scratch=noiseCache.fields!.scratch;
    fields.crease=noiseCache.fields!.crease;
  }
  if(!needDisp){ fields.dx=dispCache.dx!; fields.dy=dispCache.dy!; }
  var perm=makePermutation(state.seed);
  var sheetW=W/scale, sheetH=H/scale, si;
  var snext=seededRand((state.seed*40503+7)>>>0), scratches: { x0: number; y0: number; x1: number; y1: number; strength: number }[] = [];
  for(si=0;si<9;si++){
    var sx0=snext()*sheetW, sy0=snext()*sheetH;
    var ang=snext()*Math.PI, len=90+snext()*380;
    scratches.push({ x0:sx0, y0:sy0, x1:sx0+Math.cos(ang)*len, y1:sy0+Math.sin(ang)*len,
      strength:0.15+snext()*0.45 });
  }
  /* seeded fold lines: mostly near-vertical/horizontal, one diagonal */
  var cnext=seededRand((state.seed*2246822519+13)>>>0), folds: { x: number; y: number; nx: number; ny: number; strength: number }[] = [];
  for(si=0;si<3;si++){
    var baseAng=[0.06,Math.PI/2+0.05,0.7][si]+(cnext()-0.5)*0.22;
    folds.push({ x:cnext()*sheetW, y:cnext()*sheetH,
      nx:-Math.sin(baseAng), ny:Math.cos(baseAng), strength:0.5+cnext()*0.5 });
  }
  for(var j=0;j<gh;j++){
    var v=(j*step)/scale;
    for(var i=0;i<gw;i++){
      var u=(i*step)/scale, idx=j*gw+i;
      if(needDisp){
        fields.dx[idx]=fbm2(perm,u/wobbleSize,v/wobbleSize,3,0.34);
        fields.dy[idx]=fbm2(perm,u/wobbleSize+31.7,v/wobbleSize+22.2,3,0.34);
      }
      if(!needStatic) continue;
      fields.fibre[idx]=fbm2(perm,u/20+57.1,v/10+40.0,2,0.45);
      fields.mottle[idx]=0.5+0.5*(0.62*fbm2(perm,u/115+91.3,v/115+63.9,3)+
                                  0.38*fbm2(perm,u/30+17.9,v/30+44.2,2));
      fields.blotch[idx]=0.68*fbm2(perm,u/210+123.4,v/210+86.4,3)+
                         0.32*fbm2(perm,u/58+71.6,v/58+29.1,2);
      var sc=0, k;
      for(k=0;k<scratches.length;k++){
        var sg=scratches[k], vx=sg.x1-sg.x0, vy=sg.y1-sg.y0;
        var tt=((u-sg.x0)*vx+(v-sg.y0)*vy)/(vx*vx+vy*vy);
        if(tt<0||tt>1) continue;
        var ddx=u-(sg.x0+vx*tt), ddy=v-(sg.y0+vy*tt);
        var dist2=ddx*ddx+ddy*ddy;
        if(dist2<6) sc=Math.max(sc, sg.strength*Math.exp(-dist2/1.1));
      }
      fields.scratch[idx]=sc;
      var cr=0;
      for(k=0;k<folds.length;k++){
        var fd=folds[k];
        var d=(u-fd.x)*fd.nx+(v-fd.y)*fd.ny;
        cr+=fd.strength*(-Math.exp(-(d*d)/9)+0.45*Math.exp(-((d-7)*(d-7))/16));
      }
      fields.crease[idx]=clamp(cr,-1,1);
    }
  }
  if(needStatic) noiseCache={ key:key, fields:fields };
  if(needDisp) dispCache={ key:dispKey, dx:fields.dx, dy:fields.dy };
  return fields;
}
function sampleField(arr: F32, i00: number, tx: number, ty: number, gw: number): number{
  var top=arr[i00]+(arr[i00+1]-arr[i00])*tx;
  var bottom=arr[i00+gw]+(arr[i00+gw+1]-arr[i00+gw])*tx;
  return top+(bottom-top)*ty;
}
/* Grain is stored as bytes, not floats: at 3840x2160 a Float32 grain
   field alone is 33 MB, and large exports must stay lean or the
   browser corrupts canvas tiles under memory pressure. */
export let grainCache: { key: string; data: Uint8Array | null } = { key: "", data: null };
function grainField(W: number, H: number): Uint8Array{
  var key=[W,H,state.seed].join("|");
  if(grainCache.key===key) return grainCache.data!;
  var data=new Uint8Array(W*H), s=(state.seed*2654435761)>>>0;
  for(var i=0;i<data.length;i++){
    s^=s<<13; s^=s>>>17; s^=s<<5; s>>>=0;
    data[i]=s>>>24;
  }
  grainCache={ key:key, data:data };
  return data;
}
/* uploaded texture -> luminance field, cover-fitted, cached per size */
let texCache: Record<string, TextureField> = {};
function textureField(img: TexImage | null, W: number, H: number, scalePct?: number): TextureField | null{
  if(!img) return null;
  scalePct=scalePct||100;
  var key=img._texId+"|"+W+"x"+H+"|"+scalePct;
  if(texCache[key]) return texCache[key];
  var cv=document.createElement("canvas"); cv.width=W; cv.height=H;
  var ctx=cv.getContext("2d")!;
  var iw=img.naturalWidth||img.width, ih=img.naturalHeight||img.height;
  var s=Math.max(W/iw,H/ih)*(scalePct/100), dw=Math.max(1,iw*s), dh=Math.max(1,ih*s);
  var ox=(W-dw)/2, oy=(H-dh)/2;
  while(ox>0) ox-=dw;
  while(oy>0) oy-=dh;
  for(var ty=oy;ty<H;ty+=dh){
    for(var tx=ox;tx<W;tx+=dw) ctx.drawImage(img,tx,ty,dw,dh);
  }
  var d=ctx.getImageData(0,0,W,H).data;
  var lum=new Float32Array(W*H), sum=0;
  for(var i=0;i<W*H;i++){
    var a=d[i*4+3]/255;
    var l=(0.2126*d[i*4]+0.7152*d[i*4+1]+0.0722*d[i*4+2])/255;
    lum[i]=l*a+(1-a); sum+=lum[i];
  }
  var out={ lum:lum, mean:Math.max(0.05,sum/(W*H)) };
  texCache={}; texCache[key]=out;
  return out;
}

function boxBlur(data: F32, W: number, H: number, radius: number): F32{
  if(radius<0.4) return data;
  var r=Math.max(1,Math.round(radius)), tmp=new Float32Array(data.length);
  var x,y,c,acc,count;
  for(y=0;y<H;y++){
    var row=y*W;
    for(c=0;c<4;c++){
      acc=0; count=0;
      for(x=-r;x<=r;x++){ acc+=data[(row+Math.min(W-1,Math.max(0,x)))*4+c]; count++; }
      for(x=0;x<W;x++){
        tmp[(row+x)*4+c]=acc/count;
        acc+=data[(row+Math.min(W-1,x+r+1))*4+c]-data[(row+Math.max(0,x-r))*4+c];
      }
    }
  }
  for(x=0;x<W;x++){
    for(c=0;c<4;c++){
      acc=0; count=0;
      for(y=-r;y<=r;y++){ acc+=tmp[(Math.min(H-1,Math.max(0,y))*W+x)*4+c]; count++; }
      for(y=0;y<H;y++){
        data[(y*W+x)*4+c]=acc/count;
        acc+=tmp[(Math.min(H-1,y+r+1)*W+x)*4+c]-tmp[(Math.max(0,y-r)*W+x)*4+c];
      }
    }
  }
  return data;
}
function boxBlurAlpha(data: F32, W: number, H: number, radius: number): F32{
  if(radius<0.4) return data;
  /* The sliding-window sum never recovers from a NaN: one bad sample
     would smear black bars to the edge of the sheet. */
  for(var n=0;n<data.length;n++) if(!Number.isFinite(data[n])) data[n]=0;
  var r=Math.max(1,Math.round(radius)), tmp=new Float32Array(data.length);
  var x,y,acc,count;
  for(y=0;y<H;y++){
    var row=y*W; acc=0; count=0;
    for(x=-r;x<=r;x++){ acc+=data[row+Math.min(W-1,Math.max(0,x))]; count++; }
    for(x=0;x<W;x++){
      tmp[row+x]=acc/count;
      acc+=data[row+Math.min(W-1,x+r+1)]-data[row+Math.max(0,x-r)];
    }
  }
  for(x=0;x<W;x++){
    acc=0; count=0;
    for(y=-r;y<=r;y++){ acc+=tmp[Math.min(H-1,Math.max(0,y))*W+x]; count++; }
    for(y=0;y<H;y++){
      data[y*W+x]=acc/count;
      acc+=tmp[Math.min(H-1,y+r+1)*W+x]-tmp[Math.max(0,y-r)*W+x];
    }
  }
  return data;
}

/* ---------------- markdown ----------------
   # / ## / ### headings, **bold**, *italic*, `code`, - bullets,
   Label | value lines. Layout: centered, or label+value columns. */
export function parseInline(text: string): Token[]{
  var tokens: Token[] = [], re=/(\*\*[^*]+\*\*|\*[^*]+\*|_[^_]+_|`[^`]+`)/g, last=0, m: RegExpExecArray | null;
  while((m=re.exec(text))!==null){
    if(m.index>last) tokens.push({ text:text.slice(last,m.index) });
    var raw=m[0];
    if(raw.slice(0,2)==="**") tokens.push({ text:raw.slice(2,-2), bold:true });
    else if(raw[0]==="`") tokens.push({ text:raw.slice(1,-1), code:true });
    else tokens.push({ text:raw.slice(1,-1), italic:true });
    last=m.index+raw.length;
  }
  if(last<text.length) tokens.push({ text:text.slice(last) });
  return tokens.filter(function(t){ return t.text!==""; });
}
export function parseMarkdown(text: string): Block[]{
  var blocks: Block[] = [], pendingGap=0;
  String(text||"").split("\n").forEach(function(raw){
    var line=raw.replace(/\s+$/,"");
    if(line.trim()===""){ pendingGap=1; return; }
    var block: Block | null = null, m: RegExpMatchArray | null;
    if((m=line.match(/^(#{1,3})\s+(.*)$/))){
      block={ type:"h"+m[1].length, tokens:parseInline(m[2]) };
    } else if((m=line.match(/^\s*[-*•]\s+(.*)$/))){
      block={ type:"bullet", tokens:parseInline(m[1]) };
    } else if(line.indexOf(" | ")>-1){
      var parts=line.split(" | ");
      block={ type:"label", label:parseInline(parts[0].trim()),
              tokens:parseInline(parts.slice(1).join(" | ").trim()) };
    } else {
      block={ type:"p", tokens:parseInline(line.trim()) };
    }
    block!.gap=pendingGap; pendingGap=0;
    blocks.push(block!);
  });
  if(!blocks.length) blocks.push({ type:"p", tokens:[{text:" "}], gap:0 });
  return blocks;
}
const BLOCK_SCALE: Record<string, number> ={ h1:2.15, h2:1.55, h3:1.25, p:1, bullet:1, label:1 };
const BLOCK_WEIGHT: Record<string, number> ={ h1:800, h2:700, h3:700 };
function fontString(size: number, weight: number, token: Token | null): string{
  var fam=token&&token.code ? "'IBM Plex Mono', monospace" : state.fontFamily;
  var w=token&&token.bold ? Math.min(900,weight+300) : weight;
  return ((token&&token.italic)?"italic ":"")+w+" "+size+"px "+fam;
}
/* wrap styled tokens into visual lines of word tokens */
function wrapTokens(ctx: CanvasRenderingContext2D, tokens: Token[], size: number, weight: number, maxW: number): Line[]{
  var words: Token[] = [];
  tokens.forEach(function(t){
    t.text.split(/(\s+)/).forEach(function(part){
      if(part==="") return;
      if(/^\s+$/.test(part)){ if(words.length) words[words.length-1].spaceAfter=true; }
      else words.push({ text:part, bold:t.bold, italic:t.italic, code:t.code });
    });
  });
  if(!words.length) words.push({ text:" " });
  var spaceW=ctx.measureText(" ").width;
  var lines: Line[] = [], line: Token[] = [], lineW=0;
  words.forEach(function(word){
    ctx.font=fontString(size,weight,word);
    word.w=ctx.measureText(word.text).width;
    var add=(line.length?spaceW:0)+word.w;
    if(line.length && lineW+add>maxW){ lines.push({words:line,width:lineW}); line=[]; lineW=0; add=word.w; }
    line.push(word); lineW+=add;
  });
  if(line.length) lines.push({words:line,width:lineW});
  return lines;
}
/* layout blocks into rows of cells; x/w are relative to the text column */
function alignFor(fallback: string): string{
  return state.align==="auto" ? fallback : state.align;
}
function layoutBlocks(ctx: CanvasRenderingContext2D, blocks: Block[], baseSize: number, leading: number, maxW: number): { rows: Row[]; height: number }{
  var baseWeight=parseInt($("weightSelect").value,10)||700;
  var rows: Row[] = [], y=0;
  blocks.forEach(function(block,bi){
    var size=baseSize*(BLOCK_SCALE[block.type]||1);
    var weight=BLOCK_WEIGHT[block.type]||baseWeight;
    var gapBefore=0;
    if(bi>0){
      if(block.type==="h1") gapBefore=baseSize*0.7;
      else if(block.type==="h2") gapBefore=baseSize*0.65;
      else if(block.type==="h3") gapBefore=baseSize*0.5;
      else if(block.gap) gapBefore=baseSize*0.55;
      else if(block.type==="p") gapBefore=baseSize*0.18;
      else gapBefore=baseSize*0.08;
    }
    y+=gapBefore;
    var rowH=size*leading;
    function pushRow(cells: Cell[]): void{ rows.push({ y:y, h:rowH, size:size, weight:weight, cells:cells }); y+=rowH; }
    if(block.type==="label" && state.layout==="label"){
      var labelW=maxW*0.34, valueX=maxW*0.40, valueW=maxW-valueX;
      var labelLines=wrapTokens(ctx,block.label!,size,Math.min(800,weight+100),labelW);
      var valueLines=wrapTokens(ctx,block.tokens,size,weight,valueW);
      var n=Math.max(labelLines.length,valueLines.length);
      for(var i=0;i<n;i++){
        var cells: Cell[] = [];
        if(labelLines[i]) cells.push({ line:labelLines[i], x:0, w:labelW, align:alignFor("start"), muted:true });
        if(valueLines[i]) cells.push({ line:valueLines[i], x:valueX, w:valueW, align:alignFor("start") });
        pushRow(cells);
      }
    } else if(block.type==="bullet" && state.layout==="centered"){
      var cTokens=[{text:"• "}].concat(block.tokens);
      wrapTokens(ctx,cTokens,size,weight,maxW).forEach(function(ln){
        pushRow([{ line:ln, x:0, w:maxW, align:alignFor("center") }]);
      });
    } else if(block.type==="bullet"){
      var indent=size*0.95;
      var bLines=wrapTokens(ctx,block.tokens,size,weight,maxW-indent);
      bLines.forEach(function(ln,i){
        var cells: Cell[] = [{ line:ln, x:indent, w:maxW-indent, align:alignFor("start") }];
        if(i===0) cells.unshift({ bullet:true, x:0, w:indent, align:"start" });
        pushRow(cells);
      });
    } else {
      var tokens=block.tokens;
      if(block.type==="label"){
        tokens=block.label!.concat([{text:": "}]).concat(block.tokens);
      }
      wrapTokens(ctx,tokens,size,weight,maxW).forEach(function(ln){
        pushRow([{ line:ln, x:0, w:maxW,
                   align:alignFor(state.layout==="centered"?"center":"start") }]);
      });
    }
  });
  return { rows:rows, height:y };
}
function drawLine(ctx: CanvasRenderingContext2D, line: Line, x: number, y: number, size: number, weight: number, dir: string): void{
  var spaceW: number;
  ctx.font=fontString(size,weight,null);
  spaceW=ctx.measureText(" ").width;
  ctx.textAlign="left";
  if(dir==="rtl"){
    var cx=x+line.width;
    line.words.forEach(function(word,i){
      ctx.font=fontString(size,weight,word);
      cx-=word.w!;
      ctx.fillText(word.text,cx,y);
      if(i<line.words.length-1) cx-=spaceW;
    });
  } else {
    var lx=x;
    line.words.forEach(function(word,i){
      ctx.font=fontString(size,weight,word);
      ctx.fillText(word.text,lx,y);
      lx+=word.w!+(i<line.words.length-1?spaceW:0);
    });
  }
}

/* ---------------- source drawing ---------------- */
function drawSource(W: number, H: number, scale: number): HTMLCanvasElement{
  var cv=document.createElement("canvas"); cv.width=W; cv.height=H;
  var ctx=cv.getContext("2d")!;
  var ink=$("inkColor").value;
  state._glyph1080=200;

  if(state.mode==="art" && !state.artwork){
    ctx.fillStyle=ink; ctx.globalAlpha=0.55; ctx.textAlign="center"; ctx.textBaseline="middle";
    ctx.font="600 "+(54*scale)+"px 'IBM Plex Mono', monospace";
    ctx.fillText("DROP A LOGO", W/2, H/2-36*scale);
    ctx.font="500 "+(30*scale)+"px 'IBM Plex Mono', monospace";
    ctx.fillText("or upload artwork from the panel", W/2, H/2+30*scale);
    ctx.globalAlpha=1;
    return cv;
  }
  if(state.mode==="art" && state.artwork){
    var img=state.artwork;
    var iw=img.naturalWidth||1024, ih=img.naturalHeight||1024;
    var fit=num("artScale")/100;
    var s=Math.min((W*fit)/iw,(H*fit)/ih);
    ctx.drawImage(img,(W-iw*s)/2,(H-ih*s)/2,iw*s,ih*s);
    return cv;
  }

  /* markdown text, fitted to the sheet */
  var dir=effectiveDir();
  var leading=num("leading");
  var padFrac=num("textPad")/100;
  var pad=W*padFrac, maxW=W-pad*2;
  try{ (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing=(num("letterSpacing")*scale)+"px"; }catch(e){}
  var userSize=num("size")*scale, size=userSize;
  var blocks=parseMarkdown($("textInput").value);
  ctx.fillStyle=ink; ctx.textBaseline="middle"; ctx.direction=dir;
  var maxBlockH=H*clamp(0.86-Math.max(0,padFrac-0.09)*1.2,0.4,0.92), laid: { rows: Row[]; height: number } | null = null;
  for(var fitI=0;fitI<8;fitI++){
    laid=layoutBlocks(ctx,blocks,size,leading,maxW);
    if(laid.height<=maxBlockH && (size>=userSize-0.5 || laid.height>maxBlockH*0.88)) break;
    size=Math.min(userSize, size*Math.pow(maxBlockH/Math.max(laid!.height,1),0.65));
  }
  laid=layoutBlocks(ctx,blocks,size,leading,maxW);
  state._glyph1080=size/scale;
  var top=H/2-laid.height/2;
  laid.rows.forEach(function(row){
    var cy=top+row.y+row.h/2;
    row.cells.forEach(function(cell){
      ctx.globalAlpha=cell.muted?0.78:1;
      var cellX = dir==="rtl" ? (W-pad-cell.x-cell.w) : (pad+cell.x);
      if(cell.bullet){
        ctx.font=fontString(row.size,row.weight,null);
        ctx.textAlign="left";
        var bx = dir==="rtl" ? (cellX+cell.w-row.size*0.55) : cellX;
        ctx.fillText("•",bx,cy);
        return;
      }
      var lineX;
      if(cell.align==="center") lineX=cellX+(cell.w-cell.line!.width)/2;
      else if(cell.align==="left") lineX=cellX;
      else if(cell.align==="right") lineX=cellX+cell.w-cell.line!.width;
      else lineX = dir==="rtl" ? (cellX+cell.w-cell.line!.width) : cellX;
      drawLine(ctx,cell.line!,lineX,cy,row.size,row.weight,dir);
    });
    ctx.globalAlpha=1;
  });
  return cv;
}

function toField(src: HTMLCanvasElement, W: number, H: number): { alpha: F32; data: F32; keepColour: boolean }{
  var sctx=src.getContext("2d")!;
  var img=sctx.getImageData(0,0,W,H), d=img.data;
  var keepColour = state.mode==="art" && $("keepColour").checked;
  var invert = state.mode==="art" && $("invertArt").checked;
  var alpha=new Float32Array(W*H);
  /* The full RGBA float field is only needed to preserve artwork
     colour. Allocating it for text mode cost 133 MB at 3840x2160
     and pushed large exports into canvas corruption. */
  var out=keepColour ? new Float32Array(W*H*4) : new Float32Array(0);
  for(var i=0;i<W*H;i++){
    var r=d[i*4], g=d[i*4+1], b=d[i*4+2], a=d[i*4+3]/255;
    if(state.mode==="art" && !keepColour){
      var lum=(0.2126*r+0.7152*g+0.0722*b)/255;
      var mask=a*(invert?lum:1-lum);
      if(a<0.999 && !invert) mask=Math.max(mask, a*(1-lum*0.35));
      alpha[i]=mask;
    } else if(keepColour){
      out[i*4]=r*a; out[i*4+1]=g*a; out[i*4+2]=b*a; out[i*4+3]=a*255;
      alpha[i]=a;
    } else {
      alpha[i]=a;
    }
  }
  return { alpha:alpha, data:out, keepColour:keepColour };
}

/* ---------------- the print ----------------
   Approved character kept: glyph skeleton never bent, ink weight from
   blur + low soft threshold, grey absorption halo, uneven density,
   dirty grey paper. New sliders split the ageing into fibre / tooth /
   grain / creases / wear / scratches / dust, uploaded paper and grunge
   textures feed the same pipeline, Finish Soften closes the print. */
/* Source field cache: effect sliders must not redraw the type or
   re-read the artwork every frame — that was most of the drag lag. */
let sourceCache: SourceField = { key: "", alpha: new Float32Array(0), data: new Float32Array(0), keepColour: false, glyph: 72 };
let inkCache: { key: string; alpha: F32 | null; halo: F32 | null; colour: F32 | null } = { key: "", alpha: null, halo: null, colour: null };
function sourceField(W: number, H: number, scale: number): SourceField{
  var key=[W,H,state.mode,state.layout,state.align,state.dirMode,
    state.fontFamily,state._fontEpoch||0,
    $("weightSelect").value,$("size").value,$("leading").value,
    $("textPad").value,$("letterSpacing").value,$("inkColor").value,
    state.mode==="art"
      ? ((state.artwork?state.artwork._texId:"none")+"|"+$("artScale").value+
         "|"+$("keepColour").checked+"|"+$("invertArt").checked)
      : $("textInput").value].join("|");
  if(sourceCache.key===key){
    state._glyph1080=sourceCache.glyph;
    return sourceCache;
  }
  var src=drawSource(W,H,scale);
  var field=toField(src,W,H);
  sourceCache={ key:key, alpha:field.alpha, data:field.data,
    keepColour:field.keepColour, glyph:state._glyph1080||72 };
  return sourceCache;
}

/* Control response curves, every one anchored at the approved default
   so the default print is unchanged, but no slider has a dead zone:
   the old glyph-size caps silently froze Wobble above ~2.9px and
   Softness above ~5px, Wear could never exceed ~5% ink loss, the
   halo ignored Spread/Softness, and Dust only darkened fixed specks
   instead of accumulating. Curves follow the reference feel: gentle
   near the default, damage accelerating toward the top end. */
export function render(W: number, H: number, comparing: boolean): HTMLCanvasElement{
  W=Math.round(W); H=Math.round(H);
  var scale=W/1080;
  var source=sourceField(W,H,scale);
  var data=source.data, alphaSrc=source.alpha;

  var softRaw=num("softness"), spread=num("spread");
  var softCurve=softRaw<=0?0:3.4*Math.pow(softRaw/3.4,0.70);
  var softness=(softCurve<=0?0:
    3.4*Math.tanh(softCurve/7)/Math.tanh(3.4/7))*scale;
  var wobble=num("wobble")*0.96*scale;
  var wobbleSize=46*Math.pow(num("wobbleSize")/46,1.25);
  var rough=0.38*Math.pow(num("rough")/38,1.45);
  var fibreRaw=num("fibre");
  var fibrePaper=0.55*Math.pow(fibreRaw/55,1.1);
  var fibreEdge=0.35+0.65*Math.pow(fibreRaw/55,0.7);
  var tooth=0.45*Math.pow(num("tooth")/45,1.3);
  var grain=0.72*Math.pow(num("grain")/72,1.25);
  var creasesRaw=num("creases");
  var creases=creasesRaw<=0?0:0.06*Math.pow(creasesRaw/6,0.65);
  var wearRaw=num("wear");
  var wearK=wearRaw<=0?0:0.45*Math.pow(wearRaw/100,1.15);
  var scratches=0.30*Math.pow(num("scratches")/30,1.35);
  var dustRaw=num("dust");
  var haloScale=((0.45+0.55*Math.pow(spread/100,1.2))/
                 (0.45+0.55*Math.pow(0.52,1.2)))*
                ((softRaw/(softRaw+1.2))/(3.4/4.6));

  var plain = comparing || (state.mode==="art" && !state.artwork);
  var fields = plain ? null : noiseFields(W,H,scale,wobbleSize);
  var gr = grainField(W,H);
  var paperTex = (!plain && state.bgMode==="paper") ? textureField(state.paperTex,W,H,num("paperScale")) : null;
  var grungeTex = !plain ? textureField(state.grungeTex,W,H,num("grungeScale")) : null;
  var paperTexOpacity=num("paperOpacity")/100, grungeOpacity=num("grungeOpacity")/100;

  var alphaField=alphaSrc, colourData=null, colourHalo=null;
  if(!plain){
    /* displaced + blurred ink is cached: paper/spread/roughness sliders
       then only re-run the composite, so they track the thumb live */
    var inkKey=[source.key,state.seed,softRaw,num("wobble"),num("wobbleSize")].join("|");
    if(inkCache.key===inkKey){
      alphaField=inkCache.alpha!; colourHalo=inkCache.halo; colourData=inkCache.colour;
    } else {
      var displaced=new Float32Array(W*H);
      var dispColour=source.keepColour ? new Float32Array(data.length) : null;
      var step=fields!.step, gw=fields!.gw;
      var fdx=fields!.dx, fdy=fields!.dy;
      for(var y=0;y<H;y++){
        var gy=y/step, gy0=Math.floor(gy), gty=gy-gy0;
        for(var x=0;x<W;x++){
          var gx=x/step, gx0=Math.floor(gx), gtx=gx-gx0;
          var gi=gy0*gw+gx0, idx=y*W+x;
          var gw00=(1-gtx)*(1-gty), gw10=gtx*(1-gty), gw01=(1-gtx)*gty, gw11=gtx*gty;
          var sx=x+(fdx[gi]*gw00+fdx[gi+1]*gw10+fdx[gi+gw]*gw01+fdx[gi+gw+1]*gw11)*wobble;
          var sy=y+(fdy[gi]*gw00+fdy[gi+1]*gw10+fdy[gi+gw]*gw01+fdy[gi+gw+1]*gw11)*wobble;
          if(!Number.isFinite(sx)) sx=x;
          if(!Number.isFinite(sy)) sy=y;
          sx=Math.min(W-1.001,Math.max(0,sx)); sy=Math.min(H-1.001,Math.max(0,sy));
          var x0=Math.floor(sx), y0=Math.floor(sy), tx=sx-x0, ty=sy-y0;
          var i00=y0*W+x0, i10=i00+1, i01=i00+W, i11=i01+1;
          var w00=(1-tx)*(1-ty), w10=tx*(1-ty), w01=(1-tx)*ty, w11=tx*ty;
          displaced[idx]=alphaSrc[i00]*w00+alphaSrc[i10]*w10+alphaSrc[i01]*w01+alphaSrc[i11]*w11;
          if(dispColour){
            for(var c=0;c<3;c++){
              dispColour[idx*4+c]=data[i00*4+c]*w00+data[i10*4+c]*w10+data[i01*4+c]*w01+data[i11*4+c]*w11;
            }
          }
        }
      }
      var haloField=new Float32Array(displaced);
      boxBlurAlpha(haloField,W,H,softness*1.7);
      boxBlurAlpha(haloField,W,H,softness*1.7);
      boxBlurAlpha(displaced,W,H,softness*0.75);
      boxBlurAlpha(displaced,W,H,softness*0.75);
      colourHalo=haloField;
      if(dispColour){
        boxBlur(dispColour,W,H,softness*0.75);
        boxBlur(dispColour,W,H,softness*0.75);
        colourData=dispColour;
      }
      alphaField=displaced;
      inkCache={ key:inkKey, alpha:alphaField, halo:colourHalo, colour:colourData };
    }
  } else if(source.keepColour){
    colourData=data;
  }

  var transparent = state.bgMode==="transparent";
  var flat = state.bgMode==="flat";
  var bg=hexToRgb($("bgColor").value), ink=hexToRgb($("inkColor").value);
  var threshold=(0.58-0.513*Math.pow(spread/100,1.6))*
    (softRaw>3.4?Math.pow(3.4/softRaw,0.18):1);
  var edge=Math.min(0.14,threshold*0.55);
  /* Edge roughness was wired but nearly invisible: the old 0.115
     coefficient moved the ink threshold by only ~0.009 (1 std of the
     fibre field) at the 38% default and ~0.037 at 100%, against a
     0.28-wide edge ramp. The roughness term now carries a 0.34
     coefficient (~3x), so 38% reads as a tasteful ragged edge and
     100% is unmistakable, while the separate fibre contribution
     keeps its original weight. */
  var roughAmp=Math.max(0,rough*fibreEdge*0.34+
    0.18*Math.max(0,Math.pow(fibreRaw/55,1.2)-1)*0.13*0.885);
  var dustP1=0.0012*Math.pow(dustRaw/40,1.6), dustP2=0.00045*Math.pow(dustRaw/40,1.6);

  var outCv=document.createElement("canvas"); outCv.width=W; outCv.height=H;
  var octx=outCv.getContext("2d")!;
  var out=octx.createImageData(W,H), od=out.data;
  var fstep=fields?fields.step:1, fgw=fields?fields.gw:1;
  var ffibre=fields?fields.fibre:null, fmottle=fields?fields.mottle:null,
      fblotch=fields?fields.blotch:null, fscratch=fields?fields.scratch:null,
      fcrease=fields?fields.crease:null;
  /* dust speckle indices walked incrementally instead of two modulos
     per pixel; same seeded positions as before at the default */
  var grLen=gr.length, dustI1=12345%grLen, dustI2=6789%grLen;

  for(var yy=0;yy<H;yy++){
    var fy=yy/fstep, fy0=Math.floor(fy), fty=fy-fy0;
    for(var xx=0;xx<W;xx++){
      var idx2=yy*W+xx;
      var a=alphaField[idx2];
      var alpha, paper=1;
      if(plain){
        alpha=a;
      } else {
        var fx=xx/fstep, fx0=Math.floor(fx), ftx=fx-fx0;
        var fi=fy0*fgw+fx0, fi1=fi+1, fi2=fi+fgw, fi3=fi2+1;
        var fw00=(1-ftx)*(1-fty), fw10=ftx*(1-fty), fw01=(1-ftx)*fty, fw11=ftx*fty;
        var fibre=ffibre![fi]*fw00+ffibre![fi1]*fw10+ffibre![fi2]*fw01+ffibre![fi3]*fw11;
        var mottle=fmottle![fi]*fw00+fmottle![fi1]*fw10+fmottle![fi2]*fw01+fmottle![fi3]*fw11;
        var blotch=fblotch![fi]*fw00+fblotch![fi1]*fw10+fblotch![fi2]*fw01+fblotch![fi3]*fw11;
        var scratch=fscratch![fi]*fw00+fscratch![fi1]*fw10+fscratch![fi2]*fw01+fscratch![fi3]*fw11;
        var crease=fcrease![fi]*fw00+fcrease![fi1]*fw10+fcrease![fi2]*fw01+fcrease![fi3]*fw11;
        var t=threshold+fibre*roughAmp;
        var core=(a-(t-edge))/(2*edge);
        core=core<0?0:core>1?1:core;
        core=core*core*(3-2*core);
        var density=(0.84+0.16*mottle)*(0.95+0.10*blotch);
        density=Math.min(1,Math.max(0.62,density));
        /* wear: faded patches where the sheet drank least */
        var wearMask=clamp((0.56-mottle)/0.28,0,1);
        density*=1-wearK*wearMask*wearMask;
        /* tooth: dry pinholes where ink could not grip */
        density*=1-tooth*0.9*Math.max(0,gr[idx2]/255-0.86)*3.2;
        var haloA=colourHalo?colourHalo[idx2]:a;
        var halo=Math.pow(Math.min(1,haloA*1.9),1.5)*0.38*(0.5+0.5*mottle)*haloScale;
        halo*=1-wearK*wearMask;
        alpha=Math.max(core*density, Math.min(0.85,halo)*(1-core));
        /* grunge texture: dark areas eat ink */
        var grungeMask=0;
        if(grungeTex){
          grungeMask=clamp((grungeTex.mean-grungeTex.lum[idx2])/grungeTex.mean,0,1)*grungeOpacity;
          alpha*=1-grungeMask*0.6;
        }
        if(flat){
          paper=1-grungeMask*0.18;
        } else {
          paper=0.962+blotch*grain*0.19+(gr[idx2]/255-0.5)*tooth*0.14+
            fibre*fibrePaper*0.07-scratch*scratches*0.26+crease*creases*0.14;
          if(paperTex){
            var rel=paperTex.lum[idx2]/paperTex.mean;
            paper*=(1-paperTexOpacity)+paperTexOpacity*clamp(0.35+0.65*rel,0.45,1.12);
          }
          paper*=1-grungeMask*0.28;
          paper=clamp(paper,0.62,1.05);
          if(gr[dustI1]/255>1-dustP1) paper-=0.288;
          if(gr[dustI2]/255>1-dustP2) paper-=0.42;
        }
      }

      var r,g,b;
      if(source.keepColour && colourData){
        var pa=Math.max(a,0.001), ci=idx2*4;
        r=Math.min(255,colourData[ci]/pa);
        g=Math.min(255,colourData[ci+1]/pa);
        b=Math.min(255,colourData[ci+2]/pa);
      } else { r=ink.r; g=ink.g; b=ink.b; }

      /* A single non-finite alpha/paper value writes as pure black
         in ImageData and tears into bars; never let one through. */
      if(!Number.isFinite(alpha)) alpha=0;
      if(!Number.isFinite(paper)) paper=1;
      alpha=clamp(alpha,0,1);
      var o=idx2*4;
      if(transparent){
        od[o]=r; od[o+1]=g; od[o+2]=b; od[o+3]=alpha*255;
      } else {
        var br=Math.min(255,bg.r*paper), bgc=Math.min(255,bg.g*paper), bb=Math.min(255,bg.b*paper);
        od[o]  =br+(r-br)*alpha;
        od[o+1]=bgc+(g-bgc)*alpha;
        od[o+2]=bb+(b-bb)*alpha;
        od[o+3]=255;
      }
      dustI1+=31; if(dustI1>=grLen) dustI1-=grLen;
      dustI2+=17; if(dustI2>=grLen) dustI2-=grLen;
    }
  }
  octx.putImageData(out,0,0);

  /* Finish: a final soften over the whole print */
  var softenRaw=plain?0:num("soften");
  var radius=(softenRaw<=0?0:4.2*Math.pow(softenRaw/100,1.15))*scale;
  if(radius>=0.12){
    var copy=document.createElement("canvas"); copy.width=W; copy.height=H;
    copy.getContext("2d")!.drawImage(outCv,0,0);
    octx.clearRect(0,0,W,H);
    try{ octx.filter="blur("+radius.toFixed(2)+"px)"; }catch(e){}
    octx.drawImage(copy,0,0);
    try{ octx.filter="none"; }catch(e){}
  }
  return outCv;
}


/* ---------------- export: PNG / JPG / true-vector SVG ----------------
   SVG is traced, not embedded: marching squares over a lightly blurred
   ink alpha mask at export resolution, one compound <path> per alpha
   level (faint halo through dense core, stacked with fill-opacity so
   density variation survives). Contours are simplified gently and then
   emitted as smooth cubic Beziers, so edges stay curved instead of
   faceting into straight polygon segments when scaled in Figma. */
/* Build stacked alpha levels: each level's fill-opacity is the increment
   needed for the stack to reach its cumulative density target. More,
   finer levels than a 5-step posterise keep the bleed gradient smooth. */
function stackedLevels(thresholds: number[], cumulative: number[]): SvgLevel[]{
  var levels: SvgLevel[] = [], reached=0;
  thresholds.forEach(function(t,index){
    var target=cumulative[index];
    var increment=1-(1-target)/(1-reached);
    levels.push({ t:t, o:Math.round(increment*1000)/1000 });
    reached=target;
  });
  return levels;
}
const SVG_LEVELS: SvgLevel[] = stackedLevels(
  [18, 45, 76, 108, 140, 172, 203, 230],
  [0.14, 0.24, 0.35, 0.47, 0.59, 0.71, 0.83, 0.94]
);
const SVG_COLOUR_LEVELS: SvgLevel[] = stackedLevels(
  [30, 76, 122, 168, 212],
  [0.22, 0.40, 0.58, 0.76, 0.92]
);

/* Separable [1,2,1]/4 blur, two passes. Marching squares over the raw
   mask inherits the pixel staircase; blurring first rounds the iso-lines
   without visibly changing the ink shape. */
function blurField(values: Uint8Array, W: number, H: number): Uint8Array{
  var current=values;
  for(var pass=0;pass<2;pass++){
    var horizontal=new Uint8Array(W*H), out=new Uint8Array(W*H), x, y, i;
    for(y=0;y<H;y++){
      var row=y*W;
      for(x=0;x<W;x++){
        var left=current[row+Math.max(0,x-1)], centre=current[row+x];
        var right=current[row+Math.min(W-1,x+1)];
        horizontal[row+x]=(left+2*centre+right+2)>>2;
      }
    }
    for(y=0;y<H;y++){
      var rowUp=Math.max(0,y-1)*W, rowMid=y*W, rowDown=Math.min(H-1,y+1)*W;
      for(x=0;x<W;x++){
        i=rowMid+x;
        out[i]=(horizontal[rowUp+x]+2*horizontal[i]+horizontal[rowDown+x]+2)>>2;
      }
    }
    current=out;
  }
  return current;
}

function simplifyClosed(points: number[][], tolerance: number): number[][]{
  if(points.length<4) return points;
  var minDist=tolerance*0.75, minDist2=minDist*minDist;
  var kept=[points[0]], last=points[0], i, dx, dy;
  for(i=1;i<points.length;i++){
    dx=points[i][0]-last[0]; dy=points[i][1]-last[1];
    if(dx*dx+dy*dy>=minDist2){ kept.push(points[i]); last=points[i]; }
  }
  if(kept.length>1){
    dx=kept[kept.length-1][0]-kept[0][0]; dy=kept[kept.length-1][1]-kept[0][1];
    if(dx*dx+dy*dy<minDist2) kept.pop();
  }
  if(kept.length<4) return kept;
  var ext=kept.concat([kept[0]]);
  var keep=new Uint8Array(ext.length);
  keep[0]=1; keep[ext.length-1]=1;
  var stack: number[][] = [[0,ext.length-1]];
  while(stack.length){
    var seg=stack.pop()!, start=seg[0], end=seg[1];
    if(end-start<2) continue;
    var ax=ext[start][0], ay=ext[start][1];
    var bx=ext[end][0]-ax, by=ext[end][1]-ay;
    var len2=bx*bx+by*by;
    var maxDist=-1, maxIndex=-1;
    for(i=start+1;i<end;i++){
      var px=ext[i][0]-ax, py=ext[i][1]-ay, dist;
      if(len2===0) dist=Math.sqrt(px*px+py*py);
      else dist=Math.abs(px*by-py*bx)/Math.sqrt(len2);
      if(dist>maxDist){ maxDist=dist; maxIndex=i; }
    }
    if(maxIndex>-1 && maxDist>tolerance){
      keep[maxIndex]=1;
      stack.push([start,maxIndex]);
      stack.push([maxIndex,end]);
    }
  }
  var out: number[][] = [];
  for(i=0;i<kept.length;i++) if(keep[i]) out.push(kept[i]);
  return out;
}

/* Trace every level of a byte field in one scan. Returns, per level, an
   array of simplified closed contours ([[x,y],...] in field pixels). */
function traceField(values: Uint8Array, W: number, H: number, levels: SvgLevel[], tolerance: number): number[][][][]{
  var PW=W+2, PH=H+2;
  var padded=new Uint8Array(PW*PH);
  var lowest=levels[0].t, highest=levels[levels.length-1].t;
  var minX=PW, minY=PH, maxX=-1, maxY=-1, x, y, i;
  for(y=0;y<H;y++){
    var srcRow=y*W, dstRow=(y+1)*PW+1;
    padded.set(values.subarray(srcRow,srcRow+W),dstRow);
    for(x=0;x<W;x++){
      if(values[srcRow+x]>=lowest){
        if(x+1<minX) minX=x+1;
        if(x+1>maxX) maxX=x+1;
        if(y+1<minY) minY=y+1;
        if(y+1>maxY) maxY=y+1;
      }
    }
  }
  var empty=levels.map(function(){ return []; });
  if(maxX<0) return empty;

  var levelData=levels.map(function(): { a: number[]; b: number[]; pts: Map<number, number[]> } { return { a: [], b: [], pts: new Map() }; });
  var vOffset=PH*(PW-1);
  function edgeId(edge: number, cx: number, cy: number, vTL: number, vTR: number, vBR: number, vBL: number, T: number, pts: Map<number, number[]>): number{
    var id, px, py, t;
    if(edge===0){        /* top */
      id=cy*(PW-1)+cx; t=(T-vTL)/(vTR-vTL); px=cx+t; py=cy;
    } else if(edge===1){ /* right */
      id=vOffset+cy*PW+(cx+1); t=(T-vTR)/(vBR-vTR); px=cx+1; py=cy+t;
    } else if(edge===2){ /* bottom */
      id=(cy+1)*(PW-1)+cx; t=(T-vBL)/(vBR-vBL); px=cx+t; py=cy+1;
    } else {             /* left */
      id=vOffset+cy*PW+cx; t=(T-vTL)/(vBL-vTL); px=cx; py=cy+t;
    }
    if(!pts.has(id)) pts.set(id,[px-1,py-1]);
    return id;
  }

  var x0=Math.max(0,minX-1), x1=Math.min(PW-2,maxX);
  var y0=Math.max(0,minY-1), y1=Math.min(PH-2,maxY);
  for(y=y0;y<=y1;y++){
    var row=y*PW, rowBelow=row+PW;
    for(x=x0;x<=x1;x++){
      var vTL=padded[row+x], vTR=padded[row+x+1];
      var vBL=padded[rowBelow+x], vBR=padded[rowBelow+x+1];
      var lo=Math.min(vTL,vTR,vBR,vBL), hi=Math.max(vTL,vTR,vBR,vBL);
      if(hi<lowest || lo>=highest) continue;
      for(i=0;i<levels.length;i++){
        var T=levels[i].t;
        if(T<=lo || T>hi) continue;
        /* crossings in edge order: top, right, bottom, left */
        var cross: number[] = [];
        if((vTL>=T)!==(vTR>=T)) cross.push(0);
        if((vTR>=T)!==(vBR>=T)) cross.push(1);
        if((vBL>=T)!==(vBR>=T)) cross.push(2);
        if((vTL>=T)!==(vBL>=T)) cross.push(3);
        if(cross.length!==2 && cross.length!==4) continue;
        var data=levelData[i], pairs: number[][];
        if(cross.length===2){
          pairs=[[cross[0],cross[1]]];
        } else {
          /* saddle: pair to isolate outside corners when the centre is
             inside, inside corners when it is not */
          var centre=(vTL+vTR+vBR+vBL)/4;
          var useA=(vTL>=T)===(centre>=T);
          pairs=useA ? [[0,1],[2,3]] : [[3,0],[1,2]];
        }
        for(var p=0;p<pairs.length;p++){
          data.a.push(edgeId(pairs[p][0],x,y,vTL,vTR,vBR,vBL,T,data.pts));
          data.b.push(edgeId(pairs[p][1],x,y,vTL,vTR,vBR,vBL,T,data.pts));
        }
      }
    }
  }

  var minArea=Math.max(2,Math.pow(W/1080,2)*2);
  return levelData.map(function(data){
    var segCount=data.a.length, contours: number[][][] = [];
    if(!segCount) return contours;
    /* every crossing edge is shared by exactly two segments; pack both
       segment indices into one Map value */
    var PACK=16777216, adjacency=new Map(), s;
    for(s=0;s<segCount;s++){
      var ends=[data.a[s],data.b[s]];
      for(var e=0;e<2;e++){
        var prev=adjacency.get(ends[e]);
        adjacency.set(ends[e], prev===undefined ? s+1 : prev+(s+1)*PACK);
      }
    }
    var visited=new Uint8Array(segCount);
    for(s=0;s<segCount;s++){
      if(visited[s]) continue;
      visited[s]=1;
      var startEdge=data.a[s], curEdge=data.b[s], prevSeg=s;
      var chain=[startEdge,curEdge], guard=0;
      while(curEdge!==startEdge && guard++<=segCount){
        var packed=adjacency.get(curEdge);
        if(packed===undefined) break;
        var s1=(packed%PACK)-1, s2=Math.floor(packed/PACK)-1;
        var next=(s1===prevSeg)?s2:s1;
        if(next<0 || visited[next]) break;
        visited[next]=1;
        curEdge=(data.a[next]===curEdge)?data.b[next]:data.a[next];
        chain.push(curEdge);
        prevSeg=next;
      }
      if(chain.length<4 || curEdge!==startEdge) continue;
      var points: number[][] = [];
      for(var c=0;c<chain.length-1;c++){
        var pt=data.pts.get(chain[c]);
        if(pt) points.push(pt);
      }
      if(points.length<3) continue;
      var simplified=simplifyClosed(points,tolerance);
      if(simplified.length<3) continue;
      var area2=0;
      for(var q=0;q<simplified.length;q++){
        var p1=simplified[q], p2=simplified[(q+1)%simplified.length];
        area2+=p1[0]*p2[1]-p2[0]*p1[1];
      }
      if(Math.abs(area2)/2<minArea) continue;
      contours.push(simplified);
    }
    return contours;
  });
}

/* Emit contours as closed Catmull-Rom splines converted to cubic
   Beziers. Straight segments between simplified points are what made
   scaled exports look faceted; the spline passes through every traced
   point while curving between them. Control-point reach is clamped to
   half the segment length so short segments cannot overshoot into
   loops, and genuinely sharp corners (tight turns in the traced ink)
   keep a straight join instead of being rounded away. */
function contoursToPath(contours: number[][][], scaleX: number, scaleY: number): string{
  function fmt(v: number): string{
    var n=Math.round(v*10)/10;
    return String(n===0?0:n);
  }
  var parts: string[] = [];
  contours.forEach(function(contour){
    var count=contour.length;
    if(count<3) return;
    var pts=contour.map(function(pt){ return [pt[0]*scaleX, pt[1]*scaleY]; });
    parts.push("M"+fmt(pts[0][0])+" "+fmt(pts[0][1]));
    for(var i=0;i<count;i++){
      var p0=pts[(i-1+count)%count], p1=pts[i];
      var p2=pts[(i+1)%count], p3=pts[(i+2)%count];
      var segX=p2[0]-p1[0], segY=p2[1]-p1[1];
      var segLen=Math.sqrt(segX*segX+segY*segY);
      if(segLen<0.01) continue;
      /* turn angle at p1: keep sharp ink corners sharp */
      var inX=p1[0]-p0[0], inY=p1[1]-p0[1];
      var inLen=Math.sqrt(inX*inX+inY*inY);
      var sharp=inLen>0.01 &&
        (inX*segX+inY*segY)/(inLen*segLen)<0.25;
      if(sharp){
        parts.push("L"+fmt(p2[0])+" "+fmt(p2[1]));
        continue;
      }
      var c1x=p1[0]+(p2[0]-p0[0])/6, c1y=p1[1]+(p2[1]-p0[1])/6;
      var c2x=p2[0]-(p3[0]-p1[0])/6, c2y=p2[1]-(p3[1]-p1[1])/6;
      var reach1=Math.sqrt((c1x-p1[0])*(c1x-p1[0])+(c1y-p1[1])*(c1y-p1[1]));
      if(reach1>segLen/2){
        var f1=(segLen/2)/reach1;
        c1x=p1[0]+(c1x-p1[0])*f1; c1y=p1[1]+(c1y-p1[1])*f1;
      }
      var reach2=Math.sqrt((c2x-p2[0])*(c2x-p2[0])+(c2y-p2[1])*(c2y-p2[1]));
      if(reach2>segLen/2){
        var f2=(segLen/2)/reach2;
        c2x=p2[0]+(c2x-p2[0])*f2; c2y=p2[1]+(c2y-p2[1])*f2;
      }
      parts.push("C"+fmt(c1x)+" "+fmt(c1y)+" "+fmt(c2x)+" "+fmt(c2y)+
        " "+fmt(p2[0])+" "+fmt(p2[1]));
    }
    parts.push("Z");
  });
  return parts.join(" ");
}

function rgbHex(r: number, g: number, b: number): string{
  function part(v: number): string{ return Math.round(clamp(v,0,255)).toString(16).padStart(2,"0"); }
  return "#"+part(r)+part(g)+part(b);
}
/* dominant colours for Keep-original-colours artwork, posterised so the
   SVG stays a handful of editable paths instead of a raster */
function dominantColours(data: Uint8ClampedArray, alpha: Uint8Array): ColourBin[]{
  var BINS=4096;
  var weight=new Float64Array(BINS), sumR=new Float64Array(BINS);
  var sumG=new Float64Array(BINS), sumB=new Float64Array(BINS);
  var total=0, i;
  for(i=0;i<alpha.length;i++){
    var a=alpha[i];
    if(a<24) continue;
    var r=data[i*4], g=data[i*4+1], b=data[i*4+2];
    var bin=((r>>4)<<8)|((g>>4)<<4)|(b>>4);
    weight[bin]+=a; sumR[bin]+=r*a; sumG[bin]+=g*a; sumB[bin]+=b*a;
    total+=a;
  }
  if(!total) return [];
  var entries: number[] = [];
  for(i=0;i<BINS;i++) if(weight[i]>0) entries.push(i);
  entries.sort(function(p,q){ return weight[q]-weight[p]; });
  var colours: ColourBin[] = [], covered=0;
  for(i=0;i<entries.length && colours.length<8;i++){
    var bin2=entries[i];
    if(weight[bin2]/total<0.004 && colours.length) break;
    var colour={ r:sumR[bin2]/weight[bin2], g:sumG[bin2]/weight[bin2],
                 b:sumB[bin2]/weight[bin2] };
    var tooClose=colours.some(function(other){
      var dr=colour.r-other.r, dg=colour.g-other.g, db=colour.b-other.b;
      return dr*dr+dg*dg+db*db<1296;
    });
    covered+=weight[bin2];
    if(!tooClose) colours.push(colour);
    if(covered/total>0.985 && colours.length) break;
  }
  colours.forEach(function(colour){ colour.hex=rgbHex(colour.r,colour.g,colour.b); });
  return colours;
}

export function formatBytes(bytes: number): string{
  if(bytes<1024) return bytes+" B";
  if(bytes<1024*1024) return (bytes/1024).toFixed(bytes<10240?1:0)+" KB";
  return (bytes/(1024*1024)).toFixed(2)+" MB";
}

function generateSvgExport(ed: Dims): ExportResult{
  /* ink mask only: render transparent whatever the background mode is,
     the background becomes a rect (or nothing) in the SVG itself */
  var previousBg=state.bgMode;
  state.bgMode="transparent";
  var cv!: HTMLCanvasElement;
  clearRenderCaches();
  try{ cv=render(ed.w,ed.h,false); }
  finally{ state.bgMode=previousBg; clearRenderCaches(); }

  /* trace at export resolution; only gigantic exports trace a reduced
     mask and scale the coordinates back up (the paths stay vector) */
  var traceCv=cv;
  if(cv.width*cv.height>14000000){
    var factor=Math.sqrt((cv.width*cv.height)/14000000);
    traceCv=document.createElement("canvas");
    traceCv.width=Math.max(1,Math.round(cv.width/factor));
    traceCv.height=Math.max(1,Math.round(cv.height/factor));
    var tctx=traceCv.getContext("2d")!;
    tctx.imageSmoothingEnabled=true;
    tctx.drawImage(cv,0,0,traceCv.width,traceCv.height);
  }
  var W=traceCv.width, H=traceCv.height;
  var data=traceCv.getContext("2d")!.getImageData(0,0,W,H).data;
  var alpha=new Uint8Array(W*H), i;
  for(i=0;i<W*H;i++) alpha[i]=data[i*4+3];

  /* gentle simplification only: aggressive tolerance plus integer
     coordinates was the faceting seen when scaling in Figma */
  var tolerance=clamp(W/2600,0.4,1.0);
  var scaleX=ed.w/W, scaleY=ed.h/H;
  var paths: string[] = [], contourCount=0, notes: string[] = [];
  var keepColour=state.mode==="art" && $("keepColour").checked;

  function addTraced(values: Uint8Array, levels: SvgLevel[], fill: string): void{
    var traced=traceField(blurField(values,W,H),W,H,levels,tolerance);
    traced.forEach(function(contours,levelIndex){
      if(!contours.length) return;
      contourCount+=contours.length;
      paths.push('<path fill="'+fill+'" fill-opacity="'+levels[levelIndex].o+
        '" fill-rule="evenodd" d="'+
        contoursToPath(contours,scaleX,scaleY)+'"/>');
    });
  }

  if(keepColour){
    var colours=dominantColours(data,alpha);
    if(!colours.length) colours=[{ r:0, g:0, b:0, hex:$("inkColor").value }];
    /* nearest selected colour per 4-bit bin, then per pixel by lookup */
    var binColour=new Uint8Array(4096), bin;
    for(bin=0;bin<4096;bin++){
      var br=((bin>>8)&15)*16+8, bg2=((bin>>4)&15)*16+8, bb=(bin&15)*16+8;
      var best=0, bestDist=Infinity;
      colours.forEach(function(colour,index){
        var dr=br-colour.r, dg=bg2-colour.g, db=bb-colour.b;
        var dist=dr*dr+dg*dg+db*db;
        if(dist<bestDist){ bestDist=dist; best=index; }
      });
      binColour[bin]=best;
    }
    var assignment=new Uint8Array(W*H);
    for(i=0;i<W*H;i++){
      assignment[i]=alpha[i]>12
        ? binColour[((data[i*4]>>4)<<8)|((data[i*4+1]>>4)<<4)|(data[i*4+2]>>4)]
        : 255;
    }
    colours.forEach(function(colour,index){
      var values=new Uint8Array(W*H);
      for(i=0;i<W*H;i++) if(assignment[i]===index) values[i]=alpha[i];
      addTraced(values,SVG_COLOUR_LEVELS,colour.hex!);
    });
    if(colours.length>1){
      notes.push("Artwork colours posterised to "+colours.length+" vector inks.");
    }
  } else {
    addTraced(alpha,SVG_LEVELS,$("inkColor").value);
  }

  var background="";
  if(state.bgMode==="flat" || state.bgMode==="paper"){
    background='<rect width="'+ed.w+'" height="'+ed.h+'" fill="'+
      $("bgColor").value+'"/>';
  }
  if(state.bgMode==="paper"){
    notes.push("Paper texture/grain not included — flat paper-colour background.");
  }

  var svg='<?xml version="1.0" encoding="UTF-8"?>\n'+
    '<svg xmlns="http://www.w3.org/2000/svg" width="'+ed.w+'" height="'+ed.h+
    '" viewBox="0 0 '+ed.w+' '+ed.h+'">\n'+
    (background?background+"\n":"")+
    paths.join("\n")+"\n</svg>\n";
  var blob=new Blob([svg],{ type:"image/svg+xml" });
  return { blob:blob, width:ed.w, height:ed.h, format:"svg",
           pathCount:paths.length, contourCount:contourCount,
           fileSize:blob.size, note:notes.join(" ") };
}

export function generateExport(format?: string): Promise<ExportResult>{
  format=format||state.exportFormat;
  var ed=exportDims();
  if(format==="svg"){
    return Promise.resolve(generateSvgExport(ed));
  }
  clearRenderCaches();
  var cv=render(ed.w,ed.h,false);
  clearRenderCaches();
  return new Promise(function(resolve){
    if(format==="jpg" && state.bgMode==="transparent"){
      /* Only a transparent sheet needs flattening; copying an opaque
         3840x2160 canvas for JPG wasted another full-size buffer. */
      var flat=document.createElement("canvas"); flat.width=cv.width; flat.height=cv.height;
      var fx=flat.getContext("2d")!;
      fx.fillStyle=$("bgColor").value; fx.fillRect(0,0,flat.width,flat.height);
      fx.drawImage(cv,0,0);
      flat.toBlob(function(blob){
        resolve({ blob:blob, width:cv.width, height:cv.height, format:"jpg" });
      },"image/jpeg",0.92);
      return;
    }
    if(format==="jpg"){
      cv.toBlob(function(blob){
        resolve({ blob:blob, width:cv.width, height:cv.height, format:"jpg" });
      },"image/jpeg",0.92);
      return;
    }
    cv.toBlob(function(blob){
      resolve({ blob:blob, width:cv.width, height:cv.height, format:"png" });
    },"image/png");
  });
}
