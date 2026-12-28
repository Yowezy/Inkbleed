/**
 * DOM wiring for every control: preview, sliders, segmented controls,
 * font picker, colours, presets, seed/reset, hold-to-compare, theme,
 * artwork/texture uploads, export panel, section collapse, zoom/pan,
 * clipboard copy, undo/redo, custom presets and boot.
 *
 */
import {
  clearTextureCache, dispCache, formatBytes, generateExport, grainCache,
  noiseCache, parseMarkdown, render,
} from "./effect";
import {
  $, DEFAULTS, DEFAULT_TEXT, EFFECT_IDS, EXAMPLES, FONTS,
  PRESETS, SWATCHES, canvasDims, num, effectiveDir, exportDims, state,
} from "./state";
import {
  EMPTY_SESSION, noteLayoutChange, noteUserEdit, parseSession, toggleExample,
  type ExampleSession,
} from "./exampleSession";
import createElement from "lucide/dist/esm/createElement.mjs";
import Moon from "lucide/dist/esm/icons/moon.mjs";
import Sun from "lucide/dist/esm/icons/sun.mjs";
import type {
  Align, BgMode, DirMode, EffectValues, ExportFormat, FontDef, Layout, Mode,
  TexImage,
} from "./types";

export function initUi(): void {
  /* ---------------- preview ---------------- */
  const preview = $<HTMLCanvasElement>("preview");
  let rafId: number | null = null;
  function requestRender(): void{
    if(rafId) return;
    rafId=requestAnimationFrame(function(){
      rafId=null;
      var d=canvasDims();
      document.documentElement.style.setProperty("--ar",(d.w/d.h).toFixed(4));
      var fit=Math.min(760/d.w,980/d.h);
      var cv=render(Math.round(d.w*fit),Math.round(d.h*fit),state.comparing);
      preview.width=cv.width; preview.height=cv.height;
      preview.getContext("2d")!.drawImage(cv,0,0);
      $("sheet").classList.toggle("checker",state.bgMode==="transparent");
      applyZoom();
      updateMeta();
    });
  }
  function updateMeta(): void{
    var ed=exportDims();
    $("dimOut").textContent=ed.w+" × "+ed.h;
    $("fmtOut").textContent=state.exportFormat.toUpperCase();
    $("seedTag").textContent="Seed "+state.seed;
    var dir=effectiveDir().toUpperCase();
    $("modeOut").textContent = state.mode==="art"
      ? ("Artwork"+(state.artworkName?" · "+state.artworkName:""))
      : ("Text · "+dir+" · "+(state.layout==="label"?"Label + value":"Centered"));
    $("dirOut").textContent=dir;
    $("textInput").dir=effectiveDir();
    $("textInput").lang=effectiveDir()==="rtl"?"ar":"en";
    $("fontOut").textContent=state.fontName;
     $("downloadBtn").querySelector("span")!.textContent="Download "+state.exportFormat.toUpperCase();
    $("svgNote").hidden=state.exportFormat!=="svg";
    $("bgRow").classList.toggle("disabled",state.bgMode==="transparent");
  }

  /* ---------------- example session ----------------
     Poster / Spec / Block are previews: the user's text is stashed
     before an example shows and restored exactly by clicking the
     same example again. Persisted, so reloads lose nothing. */
  const SESSION_STORE="inkbleed-example-session";
  let session: ExampleSession={ ...EMPTY_SESSION };
  function saveSession(): void{
    try{ localStorage.setItem(SESSION_STORE,JSON.stringify(session)); }catch(e){}
  }
  function paintExampleButtons(): void{
    document.querySelectorAll<HTMLElement>("[data-example]").forEach(function(btn){
      var key=btn.getAttribute("data-example")!;
      var active=session.activeExample===key;
      btn.setAttribute("aria-pressed",active?"true":"false");
      btn.title=active
        ? "Showing example — click again to get your text back"
        : btn.getAttribute("aria-label")+" — your text is kept";
    });
  }
  function restoreSession(): void{
    try{ session=parseSession(localStorage.getItem(SESSION_STORE)); }
    catch(e){ session={ ...EMPTY_SESSION }; }
    var active=session.activeExample ? EXAMPLES[session.activeExample] : null;
    if(active){
      $("textInput").value=active.text;
      state.layout=active.layout; setSeg("layout",active.layout);
    }else if(session.customText!==null){
      $("textInput").value=session.customText;
      if(session.customLayout){
        state.layout=session.customLayout; setSeg("layout",session.customLayout);
      }
    }
    paintExampleButtons();
  }
  $("textInput").addEventListener("input",function(){
    session=noteUserEdit(session,$("textInput").value,state.layout,EXAMPLES);
    saveSession();
    paintExampleButtons();
  });

  /* ---------------- controls wiring ---------------- */
  const PERCENT: string[] = ["artScale","spread","rough","fibre","tooth","grain","creases","wear","scratches","dust","soften",
    "textPad","paperOpacity","paperScale","grungeOpacity","grungeScale"];
  const FORMATS: Record<string, (v: number) => string> = {
    size:function(v: number){return Math.round(v)+" px";},
    leading:function(v: number){return v.toFixed(2);},
    softness:function(v: number){return v.toFixed(1)+" px";},
    wobble:function(v: number){return v.toFixed(v%1?1:0)+" px";},
    wobbleSize:function(v: number){return Math.round(v)+" px";},
    letterSpacing:function(v: number){return (v%1?v.toFixed(1):v)+" px";}
  };
  PERCENT.forEach(function(id){ FORMATS[id]=function(v: number){return Math.round(v)+" %";}; });
  function paintSlider(el: HTMLInputElement): void{
    var min=parseFloat(el.min), max=parseFloat(el.max), v=parseFloat(el.value);
    el.style.setProperty("--fill",(((v-min)/(max-min))*100)+"%");
    var out=document.querySelector('[data-out="'+el.id+'"]');
    if(out && FORMATS[el.id]) out.textContent=FORMATS[el.id](v);
  }
  document.querySelectorAll<HTMLInputElement>('input[type="range"]').forEach(function(el){
    paintSlider(el);
    el.addEventListener("input",function(){
      paintSlider(el);
      if(EFFECT_IDS.indexOf(el.id)>-1) $("presetSelect").value="";
      requestRender();
    });
  });

  ["textInput","keepColour","invertArt"].forEach(function(id){
    $(id).addEventListener("input",requestRender);
  });
  $("weightSelect").addEventListener("input",function(){ ensureFont().then(requestRender); requestRender(); });
  $("dirSelect").addEventListener("input",function(this: HTMLSelectElement){ state.dirMode=this.value as DirMode; requestRender(); });
  $("canvasSelect").addEventListener("input",function(this: HTMLSelectElement){
    $("customSize").hidden=this.value!=="custom";
    requestRender();
  });
  ["customW","customH","exportScale"].forEach(function(id){
    $(id).addEventListener("input",requestRender);
  });

  function setSeg(attr: string, value: string): void{
    document.querySelectorAll<HTMLElement>("[data-"+attr+"]").forEach(function(b){
      b.setAttribute("aria-pressed", b.getAttribute("data-"+attr)===value ? "true":"false");
    });
  }
  function segWire(attr: string, apply: (value: string) => void): void{
    document.querySelectorAll<HTMLElement>("[data-"+attr+"]").forEach(function(btn){
      btn.addEventListener("click",function(){
        setSeg(attr,btn.getAttribute("data-"+attr)!);
        apply(btn.getAttribute("data-"+attr)!);
        requestRender();
        pushHistory();
      });
    });
  }
  segWire("layout",function(v){
    state.layout=v as Layout;
    session=noteLayoutChange(session,$("textInput").value,state.layout);
    saveSession();
  });
  segWire("align",function(v){ state.align=v as Align; });
  segWire("bgmode",function(v){ state.bgMode=v as BgMode; });
  segWire("format",function(v){ state.exportFormat=v as ExportFormat; });

  document.querySelectorAll<HTMLElement>("[data-example]").forEach(function(btn){
    btn.addEventListener("click",function(){
      var key=btn.getAttribute("data-example")!;
      var result=toggleExample(session,key,$("textInput").value,state.layout,EXAMPLES);
      if(!result) return;
      pushHistory();
      session=result.session;
      $("textInput").value=result.text;
      state.layout=result.layout; setSeg("layout",result.layout);
      setMode("text");
      saveSession();
      paintExampleButtons();
      $("status").textContent=result.restored
        ? "Your text is back, exactly as you left it."
        : "Example preview — your text is kept. Click the same example again to get it back.";
      requestRender();
      pushHistory();
    });
  });

  function setMode(mode: Mode): void{
    state.mode=mode;
    $("modeText").setAttribute("aria-pressed",mode==="text"?"true":"false");
    $("modeArt").setAttribute("aria-pressed",mode==="art"?"true":"false");
    $("textControls").hidden = mode!=="text";
    $("artControls").hidden = mode!=="art";
    requestRender();
  }
  $("modeText").addEventListener("click",function(){ setMode("text"); pushHistory(); });
  $("modeArt").addEventListener("click",function(){ setMode("art"); pushHistory(); });

  /* ---------------- font picker ---------------- */
  function allFonts(): FontDef[]{
    return state.customFont ? [state.customFont].concat(FONTS) : FONTS;
  }
  function renderFontList(): void{
    var q=($("fontSearch").value||"").trim().toLowerCase();
    var list=$("fontList"); list.innerHTML="";
    var shown=allFonts().filter(function(f){
      return !q || f.name.toLowerCase().indexOf(q)>-1 || f.cat.toLowerCase().indexOf(q)>-1;
    });
    if(!shown.length){
      var none=document.createElement("div"); none.className="none";
      none.textContent="No font matches — try “serif”, “mono”, “display”…";
      list.appendChild(none); return;
    }
    shown.forEach(function(f){
      var b=document.createElement("button");
      b.type="button"; b.setAttribute("role","option");
      b.setAttribute("aria-pressed", state.fontName===f.name ? "true":"false");
      var name=document.createElement("span"); name.textContent=f.name;
      name.style.fontFamily=f.family;
      var cat=document.createElement("span"); cat.className="cat"; cat.textContent=f.cat;
      b.appendChild(name); b.appendChild(cat);
      b.addEventListener("click",function(){ selectFont(f); });
      list.appendChild(b);
    });
  }
  function selectFont(f: FontDef): void{
    state.fontFamily=f.family; state.fontName=f.name;
    renderFontList();
    ensureFont().then(requestRender);
    requestRender();
    pushHistory();
  }
  $("fontSearch").addEventListener("input",renderFontList);

  function loadFontFile(file: File | undefined): Promise<boolean>{
    if(!file) return Promise.resolve(false);
    return file.arrayBuffer().then(function(buf){
      var base=file!.name.replace(/\.[^.]+$/,"").replace(/[^a-zA-Z0-9 _-]/g,"").trim()||"Custom";
      var familyName="Custom-"+base.replace(/\s+/g,"-");
      var face=new FontFace(familyName,buf);
      return face.load().then(function(loaded){
        document.fonts.add(loaded);
        state.customFont={ name:base+" (yours)", family:"'"+familyName+"', sans-serif", cat:"Uploaded" };
        $("fontDropLabel").innerHTML='<span class="fname"></span><br />Click to replace';
        $("fontDropLabel").querySelector(".fname")!.textContent=file!.name;
        $("fontClear").hidden=false;
        selectFont(state.customFont!);
        $("status").innerHTML="Font <b></b> loaded — it prints in your typeface now.";
        $("status").querySelector("b")!.textContent=base;
        return true;
      });
    }).catch(function(){
      $("status").textContent="That font file could not be read. Try WOFF2, TTF or OTF.";
      return false;
    });
  }
  $("fontInput").addEventListener("change",function(this: HTMLInputElement){
    loadFontFile(this.files![0]); this.value="";
  });
  $("fontClear").addEventListener("click",function(this: HTMLButtonElement){
    var wasCustom=state.customFont && state.fontName===state.customFont.name;
    state.customFont=null;
    $("fontDropLabel").innerHTML="Upload font · WOFF2/TTF/OTF";
    this.hidden=true;
    if(wasCustom) selectFont(FONTS[0]); else renderFontList();
  });

  /* colours + swatches */
  function wireColour(kind: string): void{
    var picker=$(kind+"Color"), hex=$(kind+"Hex");
    var box=document.querySelector('[data-swatches="'+kind+'"]');
    SWATCHES[kind].forEach(function(c){
      var b=document.createElement("button");
      b.type="button"; b.className="sw"; b.style.background=c;
      b.setAttribute("aria-label",kind+" "+c);
      b.setAttribute("aria-pressed", picker.value.toLowerCase()===c ? "true":"false");
      b.addEventListener("click",function(){ setColour(kind,c); });
      box!.appendChild(b);
    });
    picker.addEventListener("input",function(){ setColour(kind,picker.value,true); });
    hex.addEventListener("change",function(){
      var v=hex.value.trim(); if(v[0]!=="#") v="#"+v;
      if(/^#[0-9a-fA-F]{6}$/.test(v)||/^#[0-9a-fA-F]{3}$/.test(v)) setColour(kind,v);
      else hex.value=picker.value.toUpperCase();
    });
  }
  function setColour(kind: string, value: string, fromPicker?: boolean): void{
    var picker=$(kind+"Color"), hex=$(kind+"Hex");
    if(!fromPicker) picker.value=value;
    hex.value=picker.value.toUpperCase();
    document.querySelectorAll<HTMLElement>('[data-swatches="'+kind+'"] .sw').forEach(function(b){
      b.setAttribute("aria-pressed", rgbStringToHex(b.style.background)===picker.value.toLowerCase() ? "true":"false");
    });
    requestRender();
    if(!fromPicker) pushHistory();
  }
  function rgbStringToHex(s: string): string{
    var m=s.match(/\d+/g); if(!m) return s;
    return "#"+m.slice(0,3).map(function(n){ return (+n).toString(16).padStart(2,"0"); }).join("");
  }
  wireColour("ink"); wireColour("bg");

  /* presets / seed / reset */
  function applyEffect(vals: EffectValues): void{
    Object.keys(vals).forEach(function(k){
      var el=$(k); if(!el) return; el.value=String(vals[k]); paintSlider(el);
    });
    requestRender();
  }
  $("presetSelect").addEventListener("change",function(this: HTMLSelectElement){
    var p=PRESETS[this.value]; if(p) applyEffect(p);
  });
  function newSeed(): void{
    state.seed=Math.floor(Math.random()*9000)+1000;
    noiseCache.key=""; dispCache.key=""; grainCache.key="";
    requestRender();
    pushHistory();
  }
  $("newSeedBtn2").addEventListener("click",newSeed);
  function resetEffect(): void{
    $("presetSelect").value="classic";
    applyEffect(DEFAULTS);
  }
  $("resetBtn2").addEventListener("click",function(){ resetEffect(); pushHistory(); });

  function resetAll(): void{
    state.seed=4173; noiseCache.key=""; dispCache.key=""; grainCache.key=""; clearTextureCache();
    state.layout="centered"; setSeg("layout","centered");
    state.align="auto"; setSeg("align","auto");
    state.dirMode="auto"; $("dirSelect").value="auto";
    state.bgMode="paper"; setSeg("bgmode","paper");
    state.exportFormat="png"; setSeg("format","png");
    $("textInput").value=DEFAULT_TEXT;
    session={ ...session, activeExample:"poster" };
    saveSession();
    paintExampleButtons();
    $("fontSearch").value="";
    state.fontFamily=FONTS[0].family; state.fontName=FONTS[0].name;
    $("weightSelect").value="700";
    ([["size",72],["leading",1.3],["artScale",82],["textPad",9],["letterSpacing",0],
     ["paperOpacity",100],["paperScale",100],["grungeOpacity",100],["grungeScale",100]] as [string, number][]).forEach(function(pair){
      var el=$(pair[0]); el.value=String(pair[1]); paintSlider(el);
    });
    $("canvasSelect").value="post"; $("customSize").hidden=true;
    $("customW").value="1080"; $("customH").value="1350";
    $("exportScale").value="1";
    $("keepColour").checked=false; $("invertArt").checked=false;
    clearTexture("paper"); clearTexture("grunge");
    state.artwork=null; state.artworkName="";
    $("dropLabel").innerHTML="Click or drag a logo / image<br />PNG · SVG · JPG · WebP";
    setColour("ink","#1d3fae"); setColour("bg","#e9e8e3");
    $("presetSelect").value="classic";
    applyEffect(DEFAULTS);
    renderFontList();
    setMode("text");
    $("status").textContent="Reset to defaults — fresh sheet, classic bleed.";
    requestRender();
  }
  $("resetAllBtn").addEventListener("click",function(){ resetAll(); pushHistory(); });

  /* hold to compare */
  const cmpBtns=document.querySelectorAll<HTMLElement>(".compareBtn");
  function setCompare(on: boolean): void{
    if(state.comparing===on) return;
    state.comparing=on;
    cmpBtns.forEach(function(b){
      b.classList.toggle("held",on);
      b.setAttribute("aria-pressed",on?"true":"false");
    });
    requestRender();
  }
  cmpBtns.forEach(function(cmp){
    cmp.addEventListener("pointerdown",function(e){ e.preventDefault(); setCompare(true); });
    ["pointerup","pointerleave","pointercancel"].forEach(function(ev){
      cmp.addEventListener(ev,function(){ setCompare(false); });
    });
    cmp.addEventListener("keydown",function(e){ if(e.key===" "||e.key==="Enter") setCompare(true); });
    cmp.addEventListener("keyup",function(){ setCompare(false); });
  });

  $("themeBtn").addEventListener("click",function(this: HTMLButtonElement){
    var dark=document.body.classList.toggle("dark");
    const themeIcon = createElement(dark ? Sun : Moon, { class: "ic", "aria-hidden": "true" });
    const themeLabel = document.createElement("span");
    themeLabel.textContent = dark ? "Light" : "Dark";
    this.replaceChildren(themeIcon, themeLabel);
    this.title=dark?"Light theme":"Dark theme";
    this.setAttribute("data-tip",this.title);
    this.setAttribute("aria-label",dark?"Switch to light theme":"Switch to dark theme");
    this.setAttribute("aria-pressed",dark?"true":"false");
    document.documentElement.style.colorScheme=dark?"dark":"light";
  });

  /* ---------------- uploads: artwork + textures ---------------- */
  let texSeq=0;
  function loadImageFile(file: File | undefined): Promise<TexImage | null>{
    return new Promise(function(resolve){
      if(!file){ resolve(null); return; }
      var url=URL.createObjectURL(file);
      var img=new Image() as TexImage;
      img.onload=function(){
        if(!img.naturalWidth){ img.width=1024; img.height=1024; }
        img._texId="t"+(++texSeq);
        resolve(img);
      };
      img.onerror=function(){ resolve(null); };
      img.src=url;
    });
  }
  function loadArtworkFile(file: File | undefined): Promise<boolean>{
    return loadImageFile(file).then(function(img){
      if(!img){
        $("status").textContent="That file could not be read as an image. Try PNG, SVG, JPG or WebP.";
        return false;
      }
      state.artwork=img; state.artworkName=file!.name||"artwork";
      $("dropLabel").innerHTML='<span class="fname"></span><br />Click or drop to replace';
      $("dropLabel").querySelector(".fname")!.textContent=state.artworkName;
      setMode("art");
      $("status").innerHTML="Printing <b></b> — tune the bleed, then export.";
      $("status").querySelector("b")!.textContent=state.artworkName;
      return true;
    });
  }
  $("fileInput").addEventListener("change",function(this: HTMLInputElement){
    loadArtworkFile(this.files![0]); this.value="";
  });

  function loadTextureFile(file: File | undefined, kind: string): Promise<boolean>{
    return loadImageFile(file).then(function(img){
      if(!img){
        $("status").textContent="That texture could not be read. Try PNG, JPG or WebP.";
        return false;
      }
      if(kind==="paper"){ state.paperTex=img; state.paperTexName=file!.name||"paper texture"; }
      else { state.grungeTex=img; state.grungeTexName=file!.name||"grunge texture"; }
      clearTextureCache();
      var label=$(kind+"DropLabel");
      label.innerHTML='<span class="fname"></span><br />Click to replace';
      label.querySelector(".fname")!.textContent=file!.name||kind+" texture";
      $(kind+"Clear").hidden=false;
      $(kind+"TexControls").hidden=false;
      if(kind==="paper" && state.bgMode!=="paper"){
        state.bgMode="paper"; setSeg("bgmode","paper");
      }
      $("status").innerHTML="Texture <b></b> applied to the sheet.";
      $("status").querySelector("b")!.textContent=file!.name||kind;
      requestRender();
      return true;
    });
  }
  function clearTexture(kind: string): void{
    if(kind==="paper"){ state.paperTex=null; state.paperTexName=""; }
    else { state.grungeTex=null; state.grungeTexName=""; }
    clearTextureCache();
    $(kind+"DropLabel").innerHTML = kind==="paper"
      ? "Paper texture"
      : "Grunge texture";
    $(kind+"Clear").hidden=true;
    $(kind+"TexControls").hidden=true;
  }
  ["paper","grunge"].forEach(function(kind){
    $(kind+"Input").addEventListener("change",function(this: HTMLInputElement){
      loadTextureFile(this.files![0],kind); this.value="";
    });
    $(kind+"Clear").addEventListener("click",function(){
      clearTexture(kind); requestRender();
    });
    var dropEl=$(kind+"Drop");
    dropEl.addEventListener("keydown",function(e){
      if(e.key==="Enter"||e.key===" "){ e.preventDefault(); $(kind+"Input").click(); }
    });
  });
  $("fontDrop").addEventListener("keydown",function(e){
    if(e.key==="Enter"||e.key===" "){ e.preventDefault(); $("fontInput").click(); }
  });

  const stage=$("stage"), drop=$("dropZone");
  ["dragenter","dragover"].forEach(function(ev){
    document.addEventListener(ev,function(e: Event){
      e.preventDefault();
      stage.classList.add("dragging"); drop.classList.add("dragging");
    });
  });
  ["dragleave","drop"].forEach(function(ev){
    document.addEventListener(ev,function(e: Event){
      e.preventDefault();
      stage.classList.remove("dragging"); drop.classList.remove("dragging");
    });
  });
  document.addEventListener("drop",function(e){
    var f=e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if(f) loadArtworkFile(f);
  });
  drop.addEventListener("keydown",function(e){
    if(e.key==="Enter"||e.key===" "){ e.preventDefault(); $("fileInput").click(); }
  });


  function exportImage(): void{
    var fmt=state.exportFormat, ed=exportDims();
    $("status").textContent=(fmt==="svg"?"Tracing vector paths at ":"Printing ")+
      ed.w+" × "+ed.h+" "+fmt.toUpperCase()+"…";
    setTimeout(function(){
      generateExport(fmt).then(function(res){
        if(!res.blob){ $("status").textContent="Export failed in this browser — try a smaller scale."; return; }
        var a=document.createElement("a");
        a.href=URL.createObjectURL(res.blob);
        a.download="ink-bleed-"+res.width+"x"+res.height+"."+fmt;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function(){ URL.revokeObjectURL(a.href); },4000);
        if(fmt==="svg"){
          $("status").innerHTML="Exported <b>"+res.width+" × "+res.height+"</b> SVG — "+
            res.pathCount+" vector path"+(res.pathCount===1?"":"s")+" ("+
            res.contourCount+" contours), "+formatBytes(res.fileSize!)+
            ", no embedded image."+(res.note?" "+res.note:"");
        } else {
          $("status").innerHTML="Exported <b>"+res.width+" × "+res.height+"</b> "+
            fmt.toUpperCase()+
            (fmt==="jpg"&&state.bgMode==="transparent"
              ?" (flattened on background colour).":".");
        }
      });
    },30);
  }
  $("downloadBtn").addEventListener("click",exportImage);

  /* Export panel starts collapsed; the header button reveals / hides it
     (same flow as the ASCII Lab), scrolling it into view on mobile where
     it sits below the controls. Download + Copy live inside the panel. */
  function syncExportToggle(): boolean{
    var open=!$("exportPanel").classList.contains("collapsed");
    $("exportBtn").setAttribute("aria-expanded",open?"true":"false");
    var head=$("exportPanel").querySelector("h2");
    if(head) head.setAttribute("aria-expanded",open?"true":"false");
    return open;
  }
  function toggleExportPanel(): void{
    var panel=$("exportPanel");
    panel.classList.toggle("collapsed");
    var open=syncExportToggle();
    if(open){
      var rect=panel.getBoundingClientRect();
      if(rect.top<60 || rect.bottom>window.innerHeight){
        panel.scrollIntoView({ behavior:"auto", block:"start" });
      }
    }
  }
  $("exportBtn").addEventListener("click",toggleExportPanel);
  syncExportToggle();


  /* ---------------- section collapse ---------------- */
  document.querySelectorAll<HTMLElement>(".panel").forEach(function(panel){
    var head=panel.querySelector("h2");
    if(!head) return;
    var body=document.createElement("div");
    body.className="panel-body";
    while(head.nextSibling) body.appendChild(head.nextSibling);
    panel.appendChild(body);
    head.setAttribute("role","button");
    head.setAttribute("tabindex","0");
    head.setAttribute("aria-expanded",
      panel.classList.contains("collapsed")?"false":"true");
    function toggle(): void {
      var collapsed=panel.classList.toggle("collapsed");
      head!.setAttribute("aria-expanded",collapsed?"false":"true");
      if(panel.id==="exportPanel") syncExportToggle();
    }
    head.addEventListener("click",toggle);
    head.addEventListener("keydown",function(e){
      if(e.key==="Enter"||e.key===" "){ e.preventDefault(); toggle(); }
    });
  });

  /* ---------------- preview zoom + pan ---------------- */
  function applyZoom(): void{
    var scroller=$("stageScroll");
    document.querySelectorAll<HTMLElement>("[data-zoom]").forEach(function(b){
      b.setAttribute("aria-pressed", b.getAttribute("data-zoom")===String(state.zoom) ? "true":"false");
    });
    if(state.zoom==="fit"){
      scroller.classList.remove("zoomed");
      preview.style.width=""; preview.style.height="";
    } else {
      scroller.classList.add("zoomed");
      preview.style.width=Math.round(preview.width*parseFloat(state.zoom))+"px";
      preview.style.height="auto";
    }
  }
  document.querySelectorAll<HTMLElement>("[data-zoom]").forEach(function(btn){
    btn.addEventListener("click",function(){
      state.zoom=btn.getAttribute("data-zoom")!;
      applyZoom();
      if(state.zoom!=="fit"){
        var scroller=$("stageScroll");
        scroller.scrollLeft=(scroller.scrollWidth-scroller.clientWidth)/2;
        scroller.scrollTop=(scroller.scrollHeight-scroller.clientHeight)/2;
      }
    });
  });
  (function(){
    var scroller=$("stageScroll"), panning: { x: number; y: number; sl: number; st: number } | null = null;
    scroller.addEventListener("pointerdown",function(e){
      if(state.zoom==="fit") return;
      panning={ x:e.clientX, y:e.clientY, sl:scroller.scrollLeft, st:scroller.scrollTop };
      scroller.classList.add("panning");
      scroller.setPointerCapture(e.pointerId);
    });
    scroller.addEventListener("pointermove",function(e){
      if(!panning) return;
      scroller.scrollLeft=panning.sl-(e.clientX-panning.x);
      scroller.scrollTop=panning.st-(e.clientY-panning.y);
    });
    ["pointerup","pointercancel"].forEach(function(ev){
      scroller.addEventListener(ev,function(){
        panning=null; scroller.classList.remove("panning");
      });
    });
  })();

  /* ---------------- copy PNG ---------------- */
  $("copyBtn").addEventListener("click",function(){
    var ed=exportDims();
    $("status").textContent="Printing "+ed.w+" × "+ed.h+" PNG for the clipboard…";
    generateExport("png").then(function(res){
      if(!res.blob || !navigator.clipboard || !window.ClipboardItem){
        $("status").textContent="Clipboard copy is not available here — Download PNG instead.";
        return;
      }
      return navigator.clipboard.write([new ClipboardItem({ "image/png":res.blob })]).then(function(){
        $("status").innerHTML="Copied <b>"+res.width+" × "+res.height+"</b> PNG — paste it anywhere.";
      });
    }).catch(function(){
      $("status").textContent="Clipboard copy was blocked — Download PNG instead.";
    });
  });

  /* ---------------- undo / redo ----------------
     Snapshots cover controls and state (not uploaded files). */
  const HISTORY_IDS: string[] = ["textInput","size","leading","textPad","letterSpacing","weightSelect",
    "dirSelect","artScale","keepColour","invertArt","canvasSelect","customW","customH",
    "paperOpacity","paperScale","grungeOpacity","grungeScale","inkColor","bgColor",
    "exportScale","presetSelect"].concat(EFFECT_IDS);
  let history: string[] = [], historyIndex=-1, restoring=false;
  function snapshot(): string{
    var values: Record<string, string | boolean> = {};
    HISTORY_IDS.forEach(function(id){
      var el=$(id);
      values[id]=el.type==="checkbox" ? el.checked : el.value;
    });
    return JSON.stringify({ values:values, state:{
      mode:state.mode, layout:state.layout, dirMode:state.dirMode, bgMode:state.bgMode,
      exportFormat:state.exportFormat, seed:state.seed, align:state.align,
      fontName:state.fontName, fontFamily:state.fontFamily
    }});
  }
  function updateUndoButtons(): void{
    $<HTMLButtonElement>("undoBtn").disabled=historyIndex<=0;
    $<HTMLButtonElement>("redoBtn").disabled=historyIndex>=history.length-1;
  }
  function pushHistory(): void{
    if(restoring) return;
    var snap=snapshot();
    if(history[historyIndex]===snap){ updateUndoButtons(); return; }
    history=history.slice(0,historyIndex+1);
    history.push(snap);
    if(history.length>60) history.shift();
    historyIndex=history.length-1;
    updateUndoButtons();
  }
  function restoreHistory(snap: string): void{
    var data=JSON.parse(snap);
    restoring=true;
    HISTORY_IDS.forEach(function(id){
      var el=$(id);
      if(el.type==="checkbox") el.checked=!!data.values[id];
      else el.value=data.values[id] as string;
      if(el.type==="range") paintSlider(el);
    });
    Object.keys(data.state).forEach(function(k){ (state as unknown as Record<string, unknown>)[k]=data.state[k]; });
    noiseCache.key=""; dispCache.key=""; grainCache.key="";
    setSeg("layout",state.layout); setSeg("align",state.align);
    setSeg("bgmode",state.bgMode); setSeg("format",state.exportFormat);
    $("customSize").hidden=$("canvasSelect").value!=="custom";
    $("inkHex").value=$("inkColor").value.toUpperCase();
    $("bgHex").value=$("bgColor").value.toUpperCase();
    $("modeText").setAttribute("aria-pressed",state.mode==="text"?"true":"false");
    $("modeArt").setAttribute("aria-pressed",state.mode==="art"?"true":"false");
    $("textControls").hidden=state.mode!=="text";
    $("artControls").hidden=state.mode!=="art";
    renderFontList();
    ensureFont().then(requestRender);
    requestRender();
    restoring=false;
    session=noteUserEdit(session,$("textInput").value,state.layout,EXAMPLES);
    saveSession();
    paintExampleButtons();
    updateUndoButtons();
  }
  function undo(): void{
    if(historyIndex<=0) return;
    historyIndex--;
    restoreHistory(history[historyIndex]);
    $("status").textContent="Undone.";
  }
  function redo(): void{
    if(historyIndex>=history.length-1) return;
    historyIndex++;
    restoreHistory(history[historyIndex]);
    $("status").textContent="Redone.";
  }
  $("undoBtn").addEventListener("click",undo);
  $("redoBtn").addEventListener("click",redo);
  document.addEventListener("keydown",function(e){
    if(!(e.metaKey||e.ctrlKey) || e.key.toLowerCase()!=="z") return;
    var t=e.target as HTMLElement | null;
    if(t && (t.tagName==="TEXTAREA" || (t.tagName==="INPUT" && /text|search|number/.test((t as HTMLInputElement).type)))) return;
    e.preventDefault();
    if(e.shiftKey) redo(); else undo();
  });
  document.addEventListener("change",function(e){
    var target=e.target as HTMLElement | null;
      if(target && target.id!=="presetName" && target.id!=="fontSearch") pushHistory();
  });

  /* ---------------- custom presets (this browser) ---------------- */
  const PRESET_STORE="inklab-custom-presets";
  function loadCustomPresets(): Record<string, EffectValues>{
    try{ return JSON.parse(localStorage.getItem(PRESET_STORE)||"{}"); }
    catch(e){ return {}; }
  }
  function refreshCustomPresetOptions(): void{
    var select=$("presetSelect"), current=select.value;
    select.querySelectorAll("option[data-custom]").forEach(function(o){ o.remove(); });
    Object.keys(loadCustomPresets()).forEach(function(name){
      var o=document.createElement("option");
      o.value="custom:"+name; o.textContent=name+" (yours)";
      o.setAttribute("data-custom","1");
      select.appendChild(o);
    });
    select.value=current;
    $("deletePresetBtn").hidden=current.indexOf("custom:")!==0;
  }
  $("presetSelect").addEventListener("change",function(this: HTMLSelectElement){
    var isCustom=this.value.indexOf("custom:")===0;
    $("deletePresetBtn").hidden=!isCustom;
    if(isCustom){
      var vals=loadCustomPresets()[this.value.slice(7)];
      if(vals) applyEffect(vals);
    }
  });
  $("savePresetBtn").addEventListener("click",function(){
    var presets=loadCustomPresets();
    var name=($("presetName").value||"").trim()||("My preset "+(Object.keys(presets).length+1));
    var vals: EffectValues = {};
    EFFECT_IDS.forEach(function(id){ vals[id]=num(id); });
    presets[name]=vals;
    try{ localStorage.setItem(PRESET_STORE,JSON.stringify(presets)); }catch(e){}
    refreshCustomPresetOptions();
    $("presetSelect").value="custom:"+name;
    $("deletePresetBtn").hidden=false;
    $("presetName").value="";
    $("status").innerHTML="Preset <b></b> saved in this browser.";
    $("status").querySelector("b")!.textContent=name;
    pushHistory();
  });
  $("deletePresetBtn").addEventListener("click",function(){
    var value=$("presetSelect").value;
    if(value.indexOf("custom:")!==0) return;
    var presets=loadCustomPresets();
    delete presets[value.slice(7)];
    try{ localStorage.setItem(PRESET_STORE,JSON.stringify(presets)); }catch(e){}
    $("presetSelect").value="";
    refreshCustomPresetOptions();
    $("status").textContent="Custom preset deleted.";
  });
  refreshCustomPresetOptions();

  /* ---------------- fonts + boot ---------------- */
  function ensureFont(): Promise<void>{
    if(document.fonts && document.fonts.load){
      var fam=state.fontFamily, sample=$("textInput").value||"Ink";
      return Promise.all([
        document.fonts.load("400 100px "+fam,sample),
        document.fonts.load("700 100px "+fam,sample),
        document.fonts.load("italic 700 100px "+fam,sample)
      ]).then(function(){ state._fontEpoch=(state._fontEpoch||0)+1; })
        .catch(function(){});
    }
    return Promise.resolve();
  }
  restoreSession();
  renderFontList();
  if(document.fonts && document.fonts.ready) document.fonts.ready.then(function(){ state._fontEpoch=(state._fontEpoch||0)+1; requestRender(); });
  ensureFont().then(requestRender);
  requestRender();
  pushHistory();

  /* small handle for verification */
  window.__inkLab={
    render:function(w?: number, h?: number){ var d=canvasDims(); return render(w||760,h||Math.round(760*d.h/d.w),false); },
    loadArtworkFile:loadArtworkFile,
    loadTextureFile:loadTextureFile,
    loadFontFile:loadFontFile,
    generateExport:generateExport,
    parseMarkdown:parseMarkdown,
    canvasDims:canvasDims,
    exportDims:exportDims,
    resetAll:resetAll,
    undo:undo, redo:redo, pushHistory:pushHistory,
    historyState:function(): { length: number; index: number }{ return { length:history.length, index:historyIndex }; },
    state:state
  };
}
