// WebGL liquid glass, ported from the tuned demo （液态玻璃丝滑演示）.
//
// The same rendering model draws every glass surface in this app on the
// GPU: a signed-distance field of rounded-box glass shapes over a
// background artwork texture, with rim refraction (the background bends
// at the edge), slight per-channel split (chromatic aberration), one
// white veil at the minimum shared by every element (clear, never
// milky), no border on any surface — the pill's thin hairline shows
// only while it is pressed or moving, never at rest — and no glow.
// DOM keeps the text,
// icons and accessibility; the canvas underneath paints the glass.
//
// Three surfaces share the model:
//  - GlassBackdrop: one fixed full-viewport canvas that finds every
//    .glass / .glass-strong / .glass-chip / [data-glass] element on the
//    page and renders it as a glass shape (nested chips/icon tiles are
//    deeper layers, shaded over their card).
//  - GlassSheetCanvas: the same shapes inside the detail sheet, alpha
//    outside the sheet outline, so the sheet and its inner cards are
//    GPU glass too without the list showing through.
//  - SegmentedControl: the demo's draggable pill — press and it
//    inflates, slide fast and it stretches long and thin, release and
//    it wobbles to rest; no reflection at rest, highlight only while
//    pressed; the pill fill is opaque where it overlaps the bar and
//    completely transparent beyond it, except its edge rim, which
//    refracts optically, and its thin hairline, which shows only
//    while pressed/moving and fades out completely at rest; at rest
//    the pill is DARK FROSTED glass so it stands out against the
//    pale bar — a translucent deep veil (never opaque) over the
//    blurred content below it, which shows through frosted, selected label
//    in white — and the dark veil + frost fade out the moment it is
//    pressed or moves, handing back to clear glass; the bar may glow but
//    has no border — a soft neutral glow washed through its body
//    (never blue); the bar body is semi-transparent so the ranking
//    content passing under it shows through, frosted by a backdrop
//    layer, while its own labels stay crisp and unbent;
//    the overlap darkens slightly; and the pill refracts the WHOLE
//    bar — body, background, labels — minified inside it, the
//    way light through curved glass shrinks it. The bar itself gives
//    a restrained wobble (the demo's tuned coefficients); the pill's
//    deformation is unchanged from the demo.
//
// If WebGL is unavailable every surface falls back to the CSS glass in
// theme.css, with the same pill physics driving the DOM pill.

import {
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";

export const HEAD_FONT =
  "'Hiragino Maru Gothic ProN','PingFang SC','Microsoft YaHei',sans-serif";

function clamp(v: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, v));
}

// The background is white, never black: the page stays light even
// when the system is in dark mode (user, 2026-12-24: 把背景变白，
// 不要黑色）. Every surface therefore renders its light palette.
function useDark(): boolean {
  return false;
}

// Background artwork the glass refracts: white, never black —
// white through most of the viewport with a barely-there wash at
// the very bottom, a faint vignette, and a very faint 26px dot
// matrix as the only texture (gives glass rims something precise
// to refract so the glass still reads on white). Fixed to the
// viewport, like content under iOS glass; scrolling cards bend it
// as they pass.
function drawArtwork(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  dark: boolean,
): void {
  void dark; // always the white palette — see useDark
  const pal = {
    top: "#ffffff",
    mid: "#ffffff",
    bottom: "#f5f8fc",
    light: "rgba(255,255,255,0.75)",
    depth: "rgba(140,175,220,0.10)",
    dot: "rgba(74,116,170,0.07)",
    vignette: "rgba(70,95,130,0.05)",
  };
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, pal.top);
  g.addColorStop(0.48, pal.mid);
  g.addColorStop(1, pal.bottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const wash = (cx: number, cy: number, r: number, color: string): void => {
    const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    rg.addColorStop(0, color);
    rg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, w, h);
  };
  wash(w * 0.5, -h * 0.22, Math.max(w, h) * 0.85, pal.light);
  wash(w * 0.85, h * 1.08, Math.max(w, h) * 0.8, pal.depth);
  // Faint dot matrix, 26px pitch — the only texture.
  ctx.fillStyle = pal.dot;
  ctx.beginPath();
  for (let y = 13; y < h; y += 26) {
    for (let x = 13; x < w; x += 26) {
      ctx.moveTo(x + 1, y);
      ctx.arc(x, y, 1, 0, Math.PI * 2);
    }
  }
  ctx.fill();
  // Barely-there vignette so the edges sit back, iOS-wallpaper style.
  const vg = ctx.createRadialGradient(
    w / 2,
    h * 0.42,
    Math.min(w, h) * 0.45,
    w / 2,
    h * 0.5,
    Math.max(w, h) * 0.85,
  );
  vg.addColorStop(0, "rgba(0,0,0,0)");
  vg.addColorStop(1, pal.vignette);
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, w, h);
}

// ---------- shared shader chunks (the demo's glass shading) ----------

const VERT = [
  "attribute vec2 aPos;",
  "void main(){ gl_Position=vec4(aPos,0.0,1.0); }",
].join("\n");

// sampleBg reads the viewport artwork texture; uBgOffset is where this
// canvas sits in the viewport, so every canvas refracts the same
// background the page shows.
const SAMPLE_BG = [
  "vec3 sampleBg(vec2 p){",
  "  vec2 uv=(p+uBgOffset)/uBgSize;",
  "  return texture2D(uTex,clamp(uv,0.001,0.999)).rgb;",
  "}",
  "float sdRoundBox(vec2 p,vec2 halfSize,float r){",
  "  vec2 q=abs(p)-(halfSize-r);",
  "  return length(max(q,vec2(0.0)))+min(max(q.x,q.y),0.0)-r;",
  "}",
].join("\n");

// One glass layer over `base`: deep interior shows what is underneath
// under the shared minimum veil; toward the rim the sample bends
// inward with a slight per-channel split. No border is drawn on these
// surfaces — the pill's hairline lives in SEG_FRAG and shows only
// while the pill is pressed/moving. Specular edge light
// is scaled by `spec` (pills pass 0 at rest, like iOS).
const SHADE_LAYER = [
  "vec3 shadeLayer(vec3 base,vec2 p,float d,float bevel,vec2 grad,float spec,float strength){",
  "  if(d>2.0) return base;",
  "  float veil=0.015;",
  "  vec3 src=sampleBg(p);",
  "  if(d<-bevel){",
  "    float li=dot(src,vec3(0.299,0.587,0.114));",
  "    return mix(mix(vec3(li),src,1.06),vec3(1.0),veil);",
  "  }",
  "  float edgeT=clamp(-d/bevel,0.0,1.0);",
  "  float bend=pow(1.0-edgeT,2.1);",
  "  vec2 offset=grad*bend*strength;",
  "  vec3 refr;",
  "  refr.r=sampleBg(p-offset*1.09).r;",
  "  refr.g=sampleBg(p-offset).g;",
  "  refr.b=sampleBg(p-offset*0.92).b;",
  "  float l=dot(refr,vec3(0.299,0.587,0.114));",
  "  refr=mix(vec3(l),refr,1.06);",
  "  refr=mix(refr,vec3(1.0),veil+veil*0.5*bend);",
  "  float lb=dot(src,vec3(0.299,0.587,0.114));",
  "  vec3 inner=mix(mix(vec3(lb),src,1.06),vec3(1.0),veil);",
  "  refr=mix(inner,refr,smoothstep(0.0,0.45,bend));",
  "  float specAmt=pow(clamp(dot(grad,normalize(vec2(-0.55,-0.83))),0.0,1.0),6.0);",
  "  float bounce=pow(clamp(dot(grad,normalize(vec2(0.25,0.97))),0.0,1.0),4.0);",
  "  refr+=(specAmt*0.05+bounce*0.015)*spec*pow(1.0-edgeT,4.2);",
  "  float aa=smoothstep(0.9,-0.9,d);",
  "  return mix(base,refr,aa);",
  "}",
].join("\n");

// Many-shape fragment shader for the page backdrop and the sheet.
// Shapes carry a layer (0 card, 1 nested chip/icon, 2 deeper); each
// layer shades over the previous, so nested glass reads as glass on
// glass with the same transparency.
const MAX_SHAPES = 72;
const SHAPES_FRAG = [
  "precision highp float;",
  "uniform vec2 uSize;",
  "uniform float uDpr;",
  "uniform sampler2D uTex;",
  "uniform vec2 uBgOffset;",
  "uniform vec2 uBgSize;",
  "uniform float uCount;",
  `uniform vec4 uShape[${MAX_SHAPES}];`,
  `uniform vec4 uShape2[${MAX_SHAPES}];`,
  "uniform float uAlphaMode;",
  SAMPLE_BG,
  SHADE_LAYER,
  "void main(){",
  "  vec2 p=vec2(gl_FragCoord.x/uDpr,uSize.y-gl_FragCoord.y/uDpr);",
  "  vec3 dmin=vec3(100000.0);",
  "  vec3 bev=vec3(40.0);",
  "  vec3 spc=vec3(1.0);",
  "  vec3 strg=vec3(28.0);",
  "  vec2 n0=vec2(0.0,-1.0); vec2 n1=vec2(0.0,-1.0); vec2 n2=vec2(0.0,-1.0);",
  `  for(int i=0;i<${MAX_SHAPES};i++){`,
  "    if(float(i)>=uCount) break;",
  "    vec4 s=uShape[i]; vec4 s2=uShape2[i];",
  "    vec2 q=p-s.xy;",
  // Cheap AABB reject before the SDF: most shapes are far from most
  // pixels, and this loop runs per pixel over the whole viewport.
  "    if(abs(q.x)>s.z+48.0||abs(q.y)>s.w+48.0) continue;",
  "    float di=sdRoundBox(q,s.zw,s2.x);",
  "    if(di>48.0) continue;",
  "    vec2 inner=max(abs(q)-(s.zw-s2.x),vec2(0.0));",
  "    float il=length(inner);",
  "    vec2 nn;",
  "    if(il>0.001){ nn=sign(q)*inner/il; }",
  "    else if(abs(q.x)/(s.z+0.001)>abs(q.y)/(s.w+0.001)){ nn=vec2(sign(q.x),0.0); }",
  "    else { nn=vec2(0.0,sign(q.y)); }",
  "    float bi=clamp(min(s.z,s.w)*0.68,13.0,40.0);",
  "    if(s2.y<0.5){ if(di<dmin.x){ dmin.x=di; bev.x=bi; spc.x=s2.z; strg.x=s2.w; n0=nn; } }",
  "    else if(s2.y<1.5){ if(di<dmin.y){ dmin.y=di; bev.y=bi; spc.y=s2.z; strg.y=s2.w; n1=nn; } }",
  "    else { if(di<dmin.z){ dmin.z=di; bev.z=bi; spc.z=s2.z; strg.z=s2.w; n2=nn; } }",
  "  }",
  "  vec3 col=sampleBg(p);",
  "  float shadow=smoothstep(28.0,-4.0,dmin.x+8.0);",
  "  col*=1.0-shadow*0.12*smoothstep(-2.0,10.0,dmin.x);",
  "  col=shadeLayer(col,p,dmin.x,bev.x,n0,spc.x,strg.x);",
  "  col=shadeLayer(col,p,dmin.y,bev.y,n1,spc.y,strg.y);",
  "  col=shadeLayer(col,p,dmin.z,bev.z,n2,spc.z,strg.z);",
  "  float alpha=1.0;",
  "  if(uAlphaMode>0.5){",
  "    float glassAA=smoothstep(1.0,-1.0,dmin.x);",
  "    float shadowA=smoothstep(16.0,-2.0,dmin.x)*0.16;",
  "    alpha=max(glassAA,shadowA);",
  "  }",
  "  gl_FragColor=vec4(col*alpha,alpha);",
  "}",
].join("\n");

// Bar + pill fragment shader: the demo's dock, verbatim in its tuned
// constants. sceneUnder is the WHOLE bar (background, borderless bar
// glass body, labels from the content texture) as one image under the
// pill; the pill displays it minified, clipped to the bar, darkened
// where they overlap, with a refracting rim beyond it. The bar body
// is semi-transparent: the ranking content under the bar shows
// through it (refracted by the clone layer under the canvas),
// under a soft glow and no border; its own labels stay crisp. The pill's
// thin hairline is scaled by uPillHair (1 while pressed/moving,
// fading to 0 at rest — a static pill has no border). uPillRest is
// the resting pill: xyz = deep slate veil colour, w = amount that
// is 1 at rest and fades to 0 while pressed/moving, mirroring
// uPillHair. At rest the pill reads DARK against the pale bar
// (user, 2026-12-24): a translucent deep veil (alpha ~0.30, NOT
// opaque) over the pill-shaped backdrop-blur layer beneath the
// canvas, so the ranking content passing under the pill clearly
// shows through, frosted and darkened,
// while the selected label is recoloured white and stays crisp.
// Pressing/sliding fades veil + frost out together, handing back
// to clear refracting glass with the dark label.
const SEG_FRAG = [
  "precision highp float;",
  "uniform vec2 uSize;",
  "uniform float uDpr;",
  "uniform sampler2D uTex;",
  "uniform sampler2D uContentTex;",
  "uniform vec2 uBgOffset;",
  "uniform vec2 uBgSize;",
  "uniform vec4 uBar;",
  "uniform float uBarStretch;",
  "uniform vec4 uPill;",
  "uniform float uPillSpec;",
  "uniform float uPillHair;",
  "uniform vec4 uPillRest;",
  SAMPLE_BG,
  "vec3 sdfLayer(vec2 p,float layer){",
  "  vec4 s=layer<0.5?uBar:uPill;",
  "  vec2 q=p-s.xy;",
  "  if(layer<0.5){ q.x/=1.0+uBarStretch; q.y/=1.0-uBarStretch*0.7; }",
  "  float d=sdRoundBox(q,s.zw,s.w);",
  "  float bevel=clamp(min(s.z,s.w)*0.68,13.0,40.0);",
  "  float specAmt=layer<0.5?1.0:uPillSpec;",
  "  return vec3(d,bevel,specAmt);",
  "}",
  // glassShade from the demo: base = true scene under the pixel,
  // src = what the glass shows of it (for the pill, the minified bar).
  "vec3 glassShade(vec2 p,vec3 db,vec3 base,vec3 src,float strength,float blendAmt,float layer){",
  "  float d=db.x;",
  "  float bevel=db.y;",
  "  if(d>2.0) return base;",
  // The bar (layer 0) is transparent but never wholly so, and it may
  // glow — but it has NO border: no rim ring, no edge line. Its
  // presence is a slightly stronger veil plus a soft neutral glow
  // washed through the body (brighter toward the top, fading out
  // with the shape's own AA). The bar body is semi-transparent
  // (sceneUnder alpha), so the ranking content passing UNDER the
  // bar shows through it, frosted by the backdrop layer beneath
  // the canvas; the bar's own labels stay crisp on top, unbent.
  // Saturation
  // stays pulled toward neutral so the glow never reads blue. The
  // pill keeps the tuned clear-glass saturation and minimum veil.
  "  float veil=layer<0.5?0.06:0.015;",
  "  float sat=layer<0.5?0.7:1.06;",
  "  float topness=clamp(0.5-(p.y-uBar.y)/(2.0*uBar.w),0.0,1.0);",
  "  vec3 glow=layer<0.5?vec3(1.0,0.995,0.98)*(0.035+0.055*topness):vec3(0.0);",
  "  if(d<-bevel){ float li=dot(src,vec3(0.299,0.587,0.114));",
  "    return mix(base,mix(mix(vec3(li),src,sat),vec3(1.0),veil)+glow,blendAmt); }",
  "  float edgeT=clamp(-d/bevel,0.0,1.0);",
  "  float bend=pow(1.0-edgeT,2.1);",
  "  float eps=1.6;",
  "  vec2 grad=vec2(",
  "    sdfLayer(p+vec2(eps,0.0),layer).x-d,",
  "    sdfLayer(p+vec2(0.0,eps),layer).x-d);",
  "  float gl=length(grad);",
  "  grad=gl>0.0001?grad/gl:vec2(0.0,-1.0);",
  "  vec2 offset=grad*bend*strength;",
  "  vec3 refr;",
  "  if(layer>0.5){",
  "    refr=src;",
  "  }else{",
  "    refr.r=sampleBg(p-offset*1.09).r;",
  "    refr.g=sampleBg(p-offset).g;",
  "    refr.b=sampleBg(p-offset*0.92).b;",
  "  }",
  "  float l=dot(refr,vec3(0.299,0.587,0.114));",
  "  refr=mix(vec3(l),refr,sat);",
  "  refr=mix(refr,vec3(1.0),veil+veil*0.5*bend);",
  "  float lb=dot(src,vec3(0.299,0.587,0.114));",
  "  vec3 inner=mix(mix(vec3(lb),src,sat),vec3(1.0),veil);",
  "  refr=mix(inner,refr,smoothstep(0.0,0.45,bend));",
  "  float spec=pow(clamp(dot(grad,normalize(vec2(-0.55,-0.83))),0.0,1.0),6.0);",
  "  float bounce=pow(clamp(dot(grad,normalize(vec2(0.25,0.97))),0.0,1.0),4.0);",
  // Pill keeps its specular edge catch; the bar gets NO border or
  // edge line — only the soft body glow, same formula as the
  // interior so there is no seam where the branches meet.
  "  if(layer>0.5){",
  "    refr+=(spec*0.05+bounce*0.015)*db.z*pow(1.0-edgeT,4.2);",
  "  }else{",
  "    refr+=glow;",
  "  }",
  // Only the pill (layer 1) can show a thin hairline, and only while
  // pressed/moving (uPillHair); at rest it is borderless like the bar.
  "  float hair=layer>0.5?smoothstep(1.05,0.0,abs(d+0.55))*uPillHair:0.0;",
  "  vec3 edgeCol=mix(vec3(0.92,0.96,1.0),vec3(0.07,0.13,0.21),smoothstep(0.30,0.62,lb));",
  "  refr=mix(refr,edgeCol,hair*mix(0.20,0.34,smoothstep(0.30,0.62,lb)));",
  "  float aa=smoothstep(0.9,-0.9,d);",
  "  return mix(base,refr,aa*blendAmt);",
  "}",
  // rgb = bar glass + crisp labels on top; a = how opaque the
  // canvas is here. The bar BODY is semi-transparent (0.20) so the
  // ranking content passing under the bar shows through it clear
  // (the refraction layer under the canvas shows that content
  // minified/bent — transparent optical refraction, no frost);
  // label glyphs and the
  // pill overlap stay opaque. The bar never bends its own labels.
  "vec4 sceneUnder(vec2 q){",
  "  vec3 c=sampleBg(q);",
  "  vec3 db0=sdfLayer(q,0.0);",
  "  float shadow=smoothstep(28.0,-4.0,db0.x+8.0);",
  "  c*=1.0-shadow*0.12*smoothstep(-2.0,10.0,db0.x);",
  "  c=glassShade(q,db0,c,c,34.0,1.0,0.0);",
  "  vec4 ct=texture2D(uContentTex,clamp(vec2(q.x/uSize.x,q.y/uSize.y),0.001,0.999));",
  "  c=mix(c,ct.rgb,ct.a);",
  "  float barAA=smoothstep(1.0,-1.0,db0.x);",
  "  float a=max(barAA*0.20,ct.a*barAA);",
  "  return vec4(c,a);",
  "}",
  "void main(){",
  "  vec2 p=vec2(gl_FragCoord.x/uDpr,uSize.y-gl_FragCoord.y/uDpr);",
  "  vec3 db0=sdfLayer(p,0.0);",
  "  vec3 db1=sdfLayer(p,1.0);",
  "  if(db0.x>30.0&&db1.x>30.0){ gl_FragColor=vec4(0.0); return; }",
  "  vec4 col4=sceneUnder(p);",
  "  vec3 col=col4.rgb;",
  "  float pillHairAlpha=0.0;",
  "  float pillRimAlpha=0.0;",
  // clip = the bar itself: pill fill opaque where it overlaps the
  // bar, deep interior transparent beyond it, edge rim refracting.
  "  float clipD=sdRoundBox(p-uBar.xy,vec2(uBar.z*(1.0+uBarStretch),uBar.w),uBar.w);",
  "  float clipAmt=smoothstep(0.9,-0.9,clipD);",
  "  vec3 pillBase=col;",
  "  vec3 pillSrc=col;",
  "  float rimAmt=0.0;",
  "  if(db1.x<2.0){",
  "    float pEdgeT=clamp(-db1.x/db1.y,0.0,1.0);",
  "    float pBend=pow(1.0-pEdgeT,2.1);",
  "    float pEps=1.6;",
  "    vec2 pGrad=vec2(",
  "      sdfLayer(p+vec2(pEps,0.0),1.0).x-db1.x,",
  "      sdfLayer(p+vec2(0.0,pEps),1.0).x-db1.x);",
  "    float pgl=length(pGrad);",
  "    pGrad=pgl>0.0001?pGrad/pgl:vec2(0.0,-1.0);",
  // refraction minifies the whole bar inside the pill
  "    vec2 q=uPill.xy+(p-uPill.xy)*vec2(1.13,1.20)-pGrad*pBend*6.0;",
  "    pillSrc=sceneUnder(q).rgb;",
  "    if(pBend>0.08){",
  "      vec2 qRim=q-pGrad*pBend*db1.y*0.55;",
  "      vec2 qR=qRim-pGrad*pBend*1.8;",
  "      vec2 qB=qRim+pGrad*pBend*1.5;",
  "      vec3 rimSrc;",
  "      rimSrc.r=sceneUnder(qR).rgb.r;",
  "      rimSrc.g=sceneUnder(qRim).rgb.g;",
  "      rimSrc.b=sceneUnder(qB).rgb.b;",
  "      pillSrc=mix(pillSrc,rimSrc,pow(pBend,1.35)*0.88);",
  "    }",
  "    rimAmt=pow(clamp(1.0+db1.x/(db1.y*0.62),0.0,1.0),1.35);",
  "  }",
  "  float pillBlend=max(clipAmt,rimAmt);",
  // alpha canvas: undisplayed artwork outside the bar must not leak
  // into the refracting rim
  "  vec3 shadeBase=mix(col,pillSrc,(1.0-clipAmt)*smoothstep(0.0,0.35,rimAmt));",
  "  col=glassShade(p,db1,shadeBase,pillSrc,34.0,pillBlend,1.0);",
  // where pill and bar overlap, the display darkens a little (~9%)
  "  float overlapAmt=clipAmt*smoothstep(0.9,-0.9,db1.x);",
  "  col*=1.0-0.09*overlapAmt;",
  // At rest the pill is DARK FROSTED glass against the pale bar:
  // a translucent deep veil over the pill-shaped backdrop-blur
  // layer under the canvas (ranking content below shows through
  // clearly, frosted — never a solid opaque fill), with
  // the selected label recoloured white from its glyph coverage.
  // The amount fades with the same motion that fades the hairline
  // in, so pressing/sliding hands straight back to clear
  // refracting glass (dark label, blur layer faded out).
  "  float pillAA=smoothstep(0.9,-0.9,db1.x);",
  "  float restAmt=uPillRest.w*pillAA*clipAmt;",
  "  vec4 ctP=texture2D(uContentTex,clamp(vec2(p.x/uSize.x,p.y/uSize.y),0.001,0.999));",
  "  float veilA=0.30;",
  "  float restA=ctP.a+veilA*(1.0-ctP.a);",
  "  vec3 restCol=(vec3(1.0)*ctP.a+uPillRest.xyz*veilA*(1.0-ctP.a))/max(restA,0.001);",
  "  col=mix(col,restCol,restAmt);",
  "  float pillRestAlpha=overlapAmt*mix(1.0,restA,uPillRest.w);",
  "  pillRimAlpha=rimAmt*smoothstep(0.9,-0.9,db1.x)*(1.0-clipAmt);",
  "  float pillHair=smoothstep(1.05,0.0,abs(db1.x+0.55))*(1.0-pillBlend)*uPillHair;",
  "  if(pillHair>0.001){",
  "    float plb=dot(pillBase,vec3(0.299,0.587,0.114));",
  "    float pLight=smoothstep(0.30,0.62,plb);",
  "    vec3 pillEdge=mix(vec3(0.92,0.96,1.0),vec3(0.07,0.13,0.21),pLight);",
  "    float hairAmt=pillHair*mix(0.20,0.34,pLight);",
  "    col=mix(col,pillEdge,pillHair);",
  "    pillHairAlpha=max(pillHairAlpha,hairAmt);",
  "  }",
  "  float glassAA=smoothstep(1.0,-1.0,db0.x);",
  "  float shadowA=smoothstep(16.0,-2.0,db0.x)*0.16;",
  // Bar body alpha comes from sceneUnder (semi-transparent, ranking
  // content shows through). Pill overlap is opaque while moving;
  // at rest it drops to the dark veil alpha (~0.30) so the blurred
  // content under the pill shows through frosted (glyphs stay 1).
  "  float alpha=max(max(col4.a,shadowA),max(max(pillHairAlpha,pillRimAlpha),pillRestAlpha));",
  // Neutral shadow tint (was blue — the bar must not glow blue).
  "  col=mix(vec3(0.23,0.25,0.28),col,max(glassAA,clamp(max(pillHairAlpha,pillRimAlpha)*3.0,0.0,1.0)));",
  "  gl_FragColor=vec4(col*alpha,alpha);",
  "}",
].join("\n");

// ---------- WebGL plumbing ----------

type GLHandle = {
  gl: WebGLRenderingContext;
  uni: Record<string, WebGLUniformLocation | null>;
  tex: WebGLTexture;
  contentTex: WebGLTexture;
};

function initGL(
  canvas: HTMLCanvasElement,
  fragSrc: string,
  alpha: boolean,
  uniformNames: string[],
  arrayUniformNames: string[],
): GLHandle | null {
  let gl: WebGLRenderingContext | null = null;
  try {
    gl =
      (canvas.getContext("webgl", {
        alpha,
        antialias: false,
        powerPreference: "high-performance",
        premultipliedAlpha: true,
      }) as WebGLRenderingContext | null) ??
      (canvas.getContext("experimental-webgl", {
        alpha,
      }) as WebGLRenderingContext | null);
  } catch {
    gl = null;
  }
  if (!gl) return null;
  const compile = (type: number, src: string): WebGLShader | null => {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      if (window.console) console.warn(gl.getShaderInfoLog(sh));
      return null;
    }
    return sh;
  };
  const vs = compile(gl.VERTEX_SHADER, VERT);
  const fs = compile(gl.FRAGMENT_SHADER, fragSrc);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW,
  );
  const aPos = gl.getAttribLocation(prog, "aPos");
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
  const uni: Record<string, WebGLUniformLocation | null> = {};
  for (const name of uniformNames) uni[name] = gl.getUniformLocation(prog, name);
  for (const name of arrayUniformNames) {
    uni[name] = gl.getUniformLocation(prog, `${name}[0]`);
  }
  const makeTex = (unit: number): WebGLTexture | null => {
    const tex = gl.createTexture();
    if (!tex) return null;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    return tex;
  };
  const tex = makeTex(0);
  const contentTex = makeTex(1);
  if (!tex || !contentTex) return null;
  gl.texImage2D(
    gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE,
    new Uint8Array([0, 0, 0, 0]),
  );
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.clearColor(0, 0, 0, 0);
  return { gl, uni, tex, contentTex };
}

// Upload the viewport artwork into texture unit 0.
function uploadArtwork(
  handle: GLHandle,
  artCanvas: HTMLCanvasElement,
  vw: number,
  vh: number,
  dpr: number,
  dark: boolean,
): void {
  const { gl, tex } = handle;
  artCanvas.width = Math.max(2, Math.round(vw * dpr));
  artCanvas.height = Math.max(2, Math.round(vh * dpr));
  const ctx = artCanvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawArtwork(ctx, vw, vh, dark);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, artCanvas);
}

// ---------- glass shape collection ----------

type GlassShape = {
  cx: number;
  cy: number;
  hw: number;
  hh: number;
  r: number;
  layer: number;
  area: number;
};

const GLASS_SELECTOR = ".glass,.glass-strong,.glass-chip,[data-glass]";

type ShapeMeta = { radius: number; depth: number };

const GLASS_EXCLUDE_SELECTOR =
  "[data-glass-seg],[data-refraction-host],[data-glass-sheet]";

// The glass elements worth scanning, pre-filtered: segmented bars draw
// themselves, refraction clones are pictures of the page (their copies
// of every glass element must never be collected), and the page
// backdrop leaves the sheet to its own canvas. Callers cache this list
// and rebuild it only when the page structure changes — rescanning the
// whole DOM (clones included) every frame was pure waste.
function glassElements(root: ParentNode, excludeSheet: boolean): Element[] {
  return Array.from(root.querySelectorAll(GLASS_SELECTOR)).filter((el) => {
    const host = el.closest(GLASS_EXCLUDE_SELECTOR);
    if (!host) return true;
    if (host.hasAttribute("data-glass-sheet")) return !excludeSheet;
    return false;
  });
}

// Does this mutation change page content the glass must react to?
// Mutations inside a bar, the detail sheet, or a refraction clone do
// not (each draws itself / is a picture), and neither does adding or
// removing the sheet itself.
function isPageMutation(record: MutationRecord): boolean {
  const el =
    record.target.nodeType === 1
      ? (record.target as Element)
      : record.target.parentElement;
  if (el?.closest(GLASS_EXCLUDE_SELECTOR)) return false;
  if (record.type === "childList") {
    const nodes = [
      ...Array.from(record.addedNodes),
      ...Array.from(record.removedNodes),
    ];
    if (
      nodes.length > 0 &&
      nodes.every(
        (node) =>
          node.nodeType === 1 &&
          ((node as Element).matches("[data-glass-sheet],[data-glass-seg]") ||
            (node as Element).closest("[data-glass-sheet],[data-glass-seg]") !==
              null),
      )
    ) {
      return false;
    }
  }
  return true;
}

function collectShapes(
  root: ParentNode,
  origin: { left: number; top: number; width: number; height: number },
  opts: {
    excludeSheet: boolean;
    baseLayer: number;
    metaCache: WeakMap<Element, ShapeMeta>;
    els?: Element[];
  },
): GlassShape[] {
  const shapes: GlassShape[] = [];
  const els = opts.els ?? glassElements(root, opts.excludeSheet);
  els.forEach((el) => {
    const rect = el.getBoundingClientRect();
    if (rect.width < 3 || rect.height < 3) return;
    if (
      rect.right < origin.left - 48 ||
      rect.left > origin.left + origin.width + 48 ||
      rect.bottom < origin.top - 48 ||
      rect.top > origin.top + origin.height + 48
    ) {
      return;
    }
    // Radius + nesting depth are layout-stable: cache both so the
    // per-frame scan is rect reads only, no style/ancestor walks.
    let meta = opts.metaCache.get(el);
    if (!meta) {
      let depth = 0;
      let node = el.parentElement;
      while (node && depth < 2) {
        if (node.matches(GLASS_SELECTOR)) depth += 1;
        if (node === (root as Element)) break;
        node = node.parentElement;
      }
      const raw = parseFloat(
        window.getComputedStyle(el).borderTopLeftRadius,
      );
      meta = { radius: Number.isFinite(raw) ? raw : 16, depth };
      opts.metaCache.set(el, meta);
    }
    const { radius, depth } = meta;
    const hw = rect.width / 2;
    const hh = rect.height / 2;
    shapes.push({
      cx: rect.left - origin.left + hw,
      cy: rect.top - origin.top + hh,
      hw,
      hh,
      r: clamp(radius, 0, Math.min(hw, hh)),
      layer: Math.min(2, opts.baseLayer + depth),
      area: rect.width * rect.height,
    });
  });
  if (shapes.length > MAX_SHAPES) {
    shapes.sort((a, b) => b.area - a.area);
    shapes.length = MAX_SHAPES;
  }
  return shapes;
}

const shapeArr = new Float32Array(MAX_SHAPES * 4);
const shape2Arr = new Float32Array(MAX_SHAPES * 4);

// Cheap numeric signature of a shape set for heartbeat compares —
// no per-check string building over every shape.
function shapesSig(shapes: GlassShape[], w: number, h: number): number {
  let sig = shapes.length * 31 + Math.round(w) * 7 + Math.round(h) * 13;
  for (const sh of shapes) {
    sig =
      (sig * 31 +
        Math.round(sh.cx) +
        Math.round(sh.cy) * 3 +
        Math.round(sh.hw) * 5 +
        Math.round(sh.hh) * 11) >>>
      0;
  }
  return sig;
}

function drawShapes(
  handle: GLHandle,
  shapes: GlassShape[],
  size: { width: number; height: number },
  dpr: number,
  bgOffset: { x: number; y: number },
  alphaMode: boolean,
): void {
  const { gl, uni, tex } = handle;
  const sArr = shapeArr;
  const s2Arr = shape2Arr;
  // No clearing needed: the shader loop breaks at uCount, so stale
  // values past the last shape are never read.
  shapes.forEach((s, i) => {
    const o = i * 4;
    sArr[o] = s.cx;
    sArr[o + 1] = s.cy;
    sArr[o + 2] = s.hw;
    sArr[o + 3] = s.hh;
    s2Arr[o] = s.r;
    s2Arr[o + 1] = s.layer;
    s2Arr[o + 2] = 1;
    s2Arr[o + 3] = 28 * clamp(Math.min(s.hw, s.hh) / 26, 0.35, 1);
  });
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.uniform2f(uni.uSize ?? null, size.width, size.height);
  gl.uniform1f(uni.uDpr ?? null, dpr);
  gl.uniform1i(uni.uTex ?? null, 0);
  gl.uniform2f(uni.uBgOffset ?? null, bgOffset.x, bgOffset.y);
  gl.uniform2f(uni.uBgSize ?? null, window.innerWidth, window.innerHeight);
  gl.uniform1f(uni.uCount ?? null, shapes.length);
  gl.uniform4fv(uni.uShape ?? null, sArr);
  gl.uniform4fv(uni.uShape2 ?? null, s2Arr);
  gl.uniform1f(uni.uAlphaMode ?? null, alphaMode ? 1 : 0);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

const SHAPE_UNIFORMS = [
  "uSize", "uDpr", "uTex", "uBgOffset", "uBgSize", "uCount", "uAlphaMode",
];

// ---------- page backdrop: every glass surface on the page ----------

export function GlassBackdrop(): ReactNode {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dark = useDark();
  const darkRef = useRef(dark);
  darkRef.current = dark;
  const wakeRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    wakeRef.current?.();
  }, [dark]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const handle = initGL(canvas, SHAPES_FRAG, false, SHAPE_UNIFORMS, [
      "uShape",
      "uShape2",
    ]);
    if (!handle) return;
    const { gl } = handle;
    const artCanvas = document.createElement("canvas");
    let metaCache = new WeakMap<Element, ShapeMeta>();
    // Full-viewport soft glass: 1.5x is plenty and ~44% fewer
    // pixels than 2x on a 3x phone — the single biggest GPU saving.
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    let artSig = "";
    let dirtyUntil = performance.now() + 1400;
    let raf = 0;
    let timer = 0;
    let lastDraw = 0;
    let slowFrames = 0;
    let alive = true;
    let shown = false;
    let lastShapeSig = -1;
    let lastCheck = 0;
    // Cached glass element list; rebuilt only on page-structure change.
    let cachedEls: Element[] | null = null;
    const els = (): Element[] =>
      (cachedEls ??= glassElements(document.body, true));

    // While busy (entrance/scroll/dirty window) draw on rAF exactly as
    // before; once idle, drop to a 700ms heartbeat timer instead of
    // spinning rAF forever — same geometry checks, near-zero idle CPU.
    const loop = (now: number): void => {
      raf = 0;
      draw(now);
      scheduleNext();
    };
    const scheduleNext = (): void => {
      if (!alive || raf || timer) return;
      const busy = !shown || performance.now() < dirtyUntil;
      if (busy && !document.hidden) {
        raf = requestAnimationFrame(loop);
      } else {
        timer = window.setTimeout(
          () => {
            timer = 0;
            loop(performance.now());
          },
          document.hidden ? 1000 : 700,
        );
      }
    };
    const wake = (ms = 500): void => {
      dirtyUntil = Math.max(dirtyUntil, performance.now() + ms);
      if (timer) {
        window.clearTimeout(timer);
        timer = 0;
      }
      if (alive && !raf) raf = requestAnimationFrame(loop);
    };
    wakeRef.current = () => wake(700);

    const draw = (now: number): void => {
      if (!alive || document.hidden) return;
      // Heartbeat: entrance animations and slow GPUs can outlast the
      // dirty window, leaving glass shapes frozen mid-animation while
      // the DOM settles. Re-measure a few times a second and redraw
      // whenever the resting geometry differs from the last frame.
      let heartbeatShapes: GlassShape[] | null = null;
      if (now > dirtyUntil && shown) {
        if (now - lastCheck < 700) return;
        lastCheck = now;
        heartbeatShapes = collectShapes(
          document.body,
          { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight },
          { excludeSheet: true, baseLayer: 0, metaCache, els: els() },
        );
        if (
          shapesSig(heartbeatShapes, window.innerWidth, window.innerHeight) ===
          lastShapeSig
        ) {
          return;
        }
      }
      // Adaptive resolution: if consecutive drawn frames run slow
      // (weak GPU), drop the render scale so scrolling stays
      // smooth. Gaps over 250ms are idle time, not slow frames.
      const gap = lastDraw ? now - lastDraw : 0;
      if (gap > 34 && gap < 250 && dpr > 1.01) {
        slowFrames += 1;
        if (slowFrames > 10) {
          dpr = Math.max(1, dpr - 0.25);
          slowFrames = 0;
          artSig = "";
        }
      } else if (gap > 0 && gap <= 20) {
        slowFrames = 0;
      }
      lastDraw = now;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const cw = Math.round(vw * dpr);
      const ch = Math.round(vh * dpr);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
        gl.viewport(0, 0, cw, ch);
        artSig = "";
      }
      const sig = `${vw}x${vh}@${dpr}:${darkRef.current ? "night" : "blue"}`;
      if (sig !== artSig) {
        artSig = sig;
        uploadArtwork(handle, artCanvas, vw, vh, dpr, darkRef.current);
      }
      const shapes =
        heartbeatShapes ??
        collectShapes(
          document.body,
          { left: 0, top: 0, width: vw, height: vh },
          { excludeSheet: true, baseLayer: 0, metaCache, els: els() },
        );
      lastShapeSig = shapesSig(shapes, vw, vh);
      drawShapes(handle, shapes, { width: vw, height: vh }, dpr, { x: 0, y: 0 }, false);
      if (!shown) {
        shown = true;
        canvas.style.opacity = "1";
        document.documentElement.classList.add("gl-glass");
        wake(1200);
      }
    };
    raf = requestAnimationFrame(loop);

    const onScroll = (): void => wake(160);
    const onResize = (): void => {
      metaCache = new WeakMap();
      wake(700);
    };
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    // Clone rebuilds, bar internals and the detail sheet mutate the
    // DOM constantly; none of them move page glass — never wake (or
    // rebuild the element cache) for them. The expandable note's
    // data-open flip does move glass below it, so watch that too.
    const observer = new MutationObserver((records) => {
      if (records.some(isPageMutation)) {
        cachedEls = null;
        wake(700);
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["data-open"],
    });
    const onVisible = (): void => {
      if (!document.hidden) wake(500);
    };
    document.addEventListener("visibilitychange", onVisible);
    const onLost = (e: Event): void => {
      e.preventDefault();
      alive = false;
      canvas.style.opacity = "0";
      document.documentElement.classList.remove("gl-glass");
    };
    canvas.addEventListener("webglcontextlost", onLost);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      window.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisible);
      canvas.removeEventListener("webglcontextlost", onLost);
      document.documentElement.classList.remove("gl-glass");
      wakeRef.current = null;
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 h-full w-full"
      style={{ zIndex: 0, opacity: 0 }}
    />
  );
}

// ---------- detail sheet glass ----------

// Rendered inside the sheet's outer element (marked data-glass-sheet).
// Paints the sheet outline plus its inner glass cards/chips/buttons as
// GPU shapes, alpha outside the sheet, so the sheet is the same liquid
// glass as everything else and the list never shows through its text.
export function GlassSheetCanvas({ closing }: { closing: boolean }): ReactNode {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dark = useDark();
  const darkRef = useRef(dark);
  darkRef.current = dark;
  const wakeRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    wakeRef.current?.();
  }, [dark, closing]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const root = canvas?.parentElement;
    if (!canvas || !root) return;
    const handle = initGL(canvas, SHAPES_FRAG, true, SHAPE_UNIFORMS, [
      "uShape",
      "uShape2",
    ]);
    if (!handle) return;
    const { gl } = handle;
    const artCanvas = document.createElement("canvas");
    const metaCache = new WeakMap<Element, ShapeMeta>();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    let artSig = "";
    let dirtyUntil = performance.now() + 1200;
    let raf = 0;
    let timer = 0;
    let alive = true;
    let shown = false;
    let lastShapeSig = -1;
    let lastCheck = 0;
    // Sheet content is static once mounted; scan its glass elements once.
    let cachedEls: Element[] | null = null;
    const loop = (now: number): void => {
      raf = 0;
      draw(now);
      scheduleNext();
    };
    const scheduleNext = (): void => {
      if (!alive || raf || timer) return;
      const busy = !shown || performance.now() < dirtyUntil;
      if (busy && !document.hidden) {
        raf = requestAnimationFrame(loop);
      } else {
        timer = window.setTimeout(
          () => {
            timer = 0;
            loop(performance.now());
          },
          document.hidden ? 1000 : 700,
        );
      }
    };
    const wake = (ms = 400): void => {
      dirtyUntil = Math.max(dirtyUntil, performance.now() + ms);
      if (timer) {
        window.clearTimeout(timer);
        timer = 0;
      }
      if (alive && !raf) raf = requestAnimationFrame(loop);
    };
    wakeRef.current = () => wake(600);

    const draw = (now: number): void => {
      if (!alive || document.hidden) return;
      const idle = now > dirtyUntil && shown;
      if (idle && now - lastCheck < 700) return;
      if (idle) lastCheck = now;
      const rect = root.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4) return;
      const cw = Math.round(rect.width * dpr);
      const ch = Math.round(rect.height * dpr);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
        gl.viewport(0, 0, cw, ch);
      }
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const sig = `${vw}x${vh}@${dpr}:${darkRef.current ? "night" : "blue"}`;
      if (sig !== artSig) {
        artSig = sig;
        uploadArtwork(handle, artCanvas, vw, vh, dpr, darkRef.current);
      }
      const shapes = collectShapes(
        root,
        { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
        {
          excludeSheet: false,
          baseLayer: 1,
          metaCache,
          els: (cachedEls ??= glassElements(root, false)),
        },
      );
      // The sheet itself is the base glass shape.
      shapes.unshift({
        cx: rect.width / 2,
        cy: rect.height / 2,
        hw: rect.width / 2,
        hh: rect.height / 2,
        r: 28,
        layer: 0,
        area: rect.width * rect.height,
      });
      const shapeSig =
        shapesSig(shapes, rect.width, rect.height) +
        Math.round(rect.left) * 3 +
        Math.round(rect.top) * 5;
      if (idle && shapeSig === lastShapeSig) return;
      lastShapeSig = shapeSig;
      drawShapes(
        handle,
        shapes.slice(0, MAX_SHAPES),
        { width: rect.width, height: rect.height },
        dpr,
        { x: rect.left, y: rect.top },
        true,
      );
      if (!shown) {
        shown = true;
        canvas.style.opacity = "1";
        root.dataset.glSheet = "1";
        wake(900);
      }
    };
    raf = requestAnimationFrame(loop);

    const scroller = root.querySelector("[data-sheet-scroll]");
    const onScroll = (): void => wake(180);
    scroller?.addEventListener("scroll", onScroll, { passive: true });
    const ro = new ResizeObserver(() => wake(500));
    ro.observe(root);
    const onLost = (e: Event): void => {
      e.preventDefault();
      alive = false;
      canvas.style.opacity = "0";
      delete root.dataset.glSheet;
    };
    canvas.addEventListener("webglcontextlost", onLost);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      scroller?.removeEventListener("scroll", onScroll);
      ro.disconnect();
      canvas.removeEventListener("webglcontextlost", onLost);
      delete root.dataset.glSheet;
      wakeRef.current = null;
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
      style={{ zIndex: 0, opacity: 0 }}
    />
  );
}

// ---------- draggable liquid-glass pill (segmented control / dock) ----------

// Springs only for release bounce and snapping; while a finger is down
// the pill centre is written straight from the touch sample, like the
// demo — a spring in the tracking path is what feels like lag.
class Spring {
  x: number;
  v = 0;
  target: number;
  private k: number;
  private c: number;
  constructor(x: number, k: number, c: number) {
    this.x = x;
    this.target = x;
    this.k = k;
    this.c = c;
  }
  step(dt: number): void {
    const h = dt / 3;
    for (let i = 0; i < 3; i += 1) {
      this.v += (-this.k * (this.x - this.target) - this.c * this.v) * h;
      this.x += this.v * h;
    }
    if (Math.abs(this.v) < 0.01 && Math.abs(this.x - this.target) < 0.01) {
      this.x = this.target;
      this.v = 0;
    }
  }
  get settled(): boolean {
    return this.v === 0 && this.x === this.target;
  }
}

type PillState = {
  cx: Spring;
  pw: Spring;
  grow: Spring;
  yOff: Spring;
  wobble: Spring;
  init: boolean;
  drag: {
    pointerId: number;
    startX: number;
    startY: number;
    moved: boolean;
  } | null;
  velX: number;
  velY: number;
  lastX: number;
  lastY: number;
  lastT: number;
  lastMoveAt: number;
  trail: Array<{ x: number; init: boolean }>;
};

const SEG_PAD_X = 14;
const SEG_PAD_Y = 26;
// Pill hugs the bar: at rest the gap to the bar is the same on all
// four sides. Top/bottom gap is PILL_INSET_Y; at either end segment
// the left/right gap is SEG_TRACK_PAD_X - PILL_W_EXTRA / 2, so the
// extra pill width is derived to make them equal. Inset 4 (was 2.5)
// makes the pill slightly smaller, gaps still equal on all sides.
const PILL_INSET_Y = 4;
const SEG_TRACK_PAD_X = 3;
const PILL_W_EXTRA = 2 * (SEG_TRACK_PAD_X - PILL_INSET_Y);

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  role,
  fontSize = 15,
  minHeight = 38,
}: {
  options: Array<{ key: T; label: string }>;
  value: T;
  onChange: (key: T) => void;
  ariaLabel: string;
  role?: "tablist" | "group";
  fontSize?: number;
  minHeight?: number;
}): ReactNode {
  const index = Math.max(
    0,
    options.findIndex((option) => option.key === value),
  );
  const trackRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pillRef = useRef<HTMLDivElement | null>(null);
  const frostRef = useRef<HTMLDivElement | null>(null);
  const pillFrostRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const cloneHostRef = useRef<HTMLDivElement | null>(null);
  const redHostRef = useRef<HTMLDivElement | null>(null);
  const blueHostRef = useRef<HTMLDivElement | null>(null);
  const channelId = useId().replace(/[^a-zA-Z0-9]/g, "");
  const outlineRef = useRef<HTMLDivElement | null>(null);
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [glActive, setGlActive] = useState(false);
  const [visualIndex, setVisualIndex] = useState(index);
  const visualIndexRef = useRef(index);
  const indexRef = useRef(index);
  indexRef.current = index;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const dark = useDark();
  const darkRef = useRef(dark);
  darkRef.current = dark;
  const wakeRef = useRef<(() => void) | null>(null);
  const stateRef = useRef<PillState | null>(null);
  if (!stateRef.current) {
    stateRef.current = {
      cx: new Spring(0, 320, 23),
      pw: new Spring(0, 320, 23),
      grow: new Spring(1, 300, 13),
      yOff: new Spring(0, 460, 26),
      wobble: new Spring(0, 200, 8),
      init: false,
      drag: null,
      velX: 0,
      velY: 0,
      lastX: 0,
      lastY: 0,
      lastT: 0,
      lastMoveAt: 0,
      trail: [
        { x: 0, init: false },
        { x: 0, init: false },
      ],
    };
  }

  const centers = (): number[] =>
    buttonRefs.current
      .slice(0, optionsRef.current.length)
      .map((btn) => (btn ? btn.offsetLeft + btn.offsetWidth / 2 : 0));
  const widths = (): number[] =>
    buttonRefs.current
      .slice(0, optionsRef.current.length)
      .map((btn) => (btn ? btn.offsetWidth : 0));

  const setVisual = (i: number): void => {
    if (visualIndexRef.current !== i) {
      visualIndexRef.current = i;
      setVisualIndex(i);
    }
  };

  // External value change (tap commit, keyboard, programmatic): spring
  // the pill onto the selected segment.
  useEffect(() => {
    const st = stateRef.current;
    if (!st || st.drag) return;
    setVisual(index);
    const c = centers();
    const w = widths();
    const targetC = c[index];
    const targetW = w[index];
    if (targetC !== undefined && targetW) {
      st.cx.target = targetC;
      st.pw.target = targetW + PILL_W_EXTRA;
      if (!st.init) {
        st.cx.x = targetC;
        st.pw.x = targetW + PILL_W_EXTRA;
        st.init = true;
      }
    }
    wakeRef.current?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, options.length]);

  useEffect(() => {
    wakeRef.current?.();
  }, [dark, visualIndex]);

  // Render loop: springs + GPU bar/pill (or the DOM fallback pill).
  useEffect(() => {
    const track = trackRef.current;
    const canvas = canvasRef.current;
    const st = stateRef.current;
    if (!track || !canvas || !st) return;
    const handle = initGL(
      canvas,
      SEG_FRAG,
      true,
      [
        "uSize", "uDpr", "uTex", "uContentTex", "uBgOffset", "uBgSize",
        "uBar", "uBarStretch", "uPill", "uPillSpec", "uPillHair",
        "uPillRest",
      ],
      [],
    );
    const artCanvas = document.createElement("canvas");
    const contentCanvas = document.createElement("canvas");
    // 2x keeps labels crisp; 2.5x cost 56% more pixels for a
    // shader that samples the bar scene up to five times a pixel.
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let artSig = "";
    let contentSig = "";
    let dirtyUntil = performance.now() + 900;
    let raf = 0;
    let timer = 0;
    let last = performance.now();
    let lastDraw = 0;
    let slowFrames = 0;
    let alive = true;
    let shown = false;
    let glLost = false;
    // Pill hairline amount: 1 while pressed/moving, fades to 0 at
    // rest so a static pill has no border.
    let hairAmt = 0;
    let lastPillBlur = -1;
    let lastGeomSig = "";
    let lastGeomCheck = 0;
    // Cached track geometry: offset reads force layout, so measure
    // once and reuse until the ResizeObserver / heartbeat / option
    // count says it changed — never per frame, never per move.
    type Geom = {
      trackW: number;
      trackH: number;
      left: number;
      top: number;
      centers: number[];
      widths: number[];
    };
    let geom: Geom | null = null;
    let lastOptionsLen = -1;
    let lastCanvasCss = "";
    let lastFrostTransform = "";
    let lastPillFrostCss = "";
    const measureGeom = (): Geom => ({
      trackW: track.offsetWidth,
      trackH: track.offsetHeight,
      left: track.offsetLeft,
      top: track.offsetTop,
      centers: centers(),
      widths: widths(),
    });
    const geomSig = (g: Geom): string =>
      `${g.trackW}x${g.trackH}@${g.left},${g.top}:${g.centers.join(",")}`;
    const springs = [st.cx, st.pw, st.grow, st.yOff, st.wobble];
    // Busy (finger down, springs moving, hairline fading, dirty
    // window): rAF every frame, exactly as before. Idle: a 900ms
    // heartbeat timer re-measures geometry instead of spinning rAF
    // forever — identical checks, near-zero idle CPU.
    const loop = (now: number): void => {
      raf = 0;
      frame(now, true);
      scheduleNext();
    };
    const scheduleNext = (): void => {
      if (!alive || raf || timer) return;
      const busy =
        !shown ||
        st.drag !== null ||
        hairAmt > 0.001 ||
        springs.some((spring) => !spring.settled) ||
        performance.now() < dirtyUntil;
      if (busy && !document.hidden) {
        raf = requestAnimationFrame(loop);
      } else {
        timer = window.setTimeout(
          () => {
            timer = 0;
            loop(performance.now());
          },
          document.hidden ? 1000 : 900,
        );
      }
    };
    const wake = (ms = 500): void => {
      dirtyUntil = Math.max(dirtyUntil, performance.now() + ms);
      if (timer) {
        window.clearTimeout(timer);
        timer = 0;
      }
      if (alive && !raf) raf = requestAnimationFrame(loop);
    };
    wakeRef.current = () => wake(600);

    let labelsFor: unknown = null;
    let labelsSig = "";
    let centersFor: number[] | null = null;
    let centersSig = "";
    let contentStyle: { active: string; dim: string; font: string } | null =
      null;
    const drawContent = (
      trackW: number,
      trackH: number,
      canvasW: number,
      canvasH: number,
      frameCenters: number[],
    ): void => {
      if (!handle) return;
      const { gl, contentTex } = handle;
      const active = visualIndexRef.current;
      if (labelsFor !== optionsRef.current) {
        labelsFor = optionsRef.current;
        labelsSig = optionsRef.current.map((o) => o.label).join("/");
      }
      // Label centres are part of the signature: if the buttons shift
      // without the track resizing, the text texture must redraw so
      // each label stays centred on its segment/pill. The centres
      // array identity only changes when geometry is re-measured.
      if (centersFor !== frameCenters) {
        centersFor = frameCenters;
        centersSig = frameCenters.join(",");
      }
      const sig = [
        darkRef.current ? "night" : "blue",
        active,
        Math.round(trackW),
        Math.round(trackH),
        dpr,
        centersSig,
        labelsSig,
      ].join("|");
      if (sig === contentSig) return;
      contentSig = sig;
      contentCanvas.width = Math.round(canvasW * dpr);
      contentCanvas.height = Math.round(canvasH * dpr);
      const ctx = contentCanvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, canvasW, canvasH);
      // Label font/colours are fixed for this control (white page,
      // one font size) — read computed style once, not per redraw.
      if (!contentStyle) {
        const rootStyle = getComputedStyle(track);
        const firstBtn = buttonRefs.current[0];
        const cs = firstBtn ? getComputedStyle(firstBtn) : null;
        contentStyle = {
          active:
            rootStyle.getPropertyValue("--seg-active-text").trim() || "#131926",
          dim: rootStyle.getPropertyValue("--dim").trim() || "#4d5a70",
          font: cs
            ? `${cs.fontWeight} ${cs.fontSize} ${HEAD_FONT}`
            : `700 ${fontSize}px ${HEAD_FONT}`,
        };
      }
      const style = contentStyle;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = style.font;
      const c = frameCenters;
      optionsRef.current.forEach((option, i) => {
        const btn = buttonRefs.current[i];
        if (!btn) return;
        ctx.fillStyle = i === active ? style.active : style.dim;
        ctx.fillText(
          option.label,
          SEG_PAD_X + (c[i] ?? 0),
          SEG_PAD_Y + btn.offsetTop + btn.offsetHeight / 2 + 0.5,
        );
      });
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, contentTex);
      gl.texImage2D(
        gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, contentCanvas,
      );
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, handle.tex);
    };

    const frame = (now: number, fromRaf = true): void => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      if (!alive || (fromRaf && document.hidden)) return;
      // Keep framing while the hairline is still fading out, so the
      // last drawn frame is the borderless resting pill.
      const unsettled = springs.some((s) => !s.settled) || hairAmt > 0.001;
      if (!st.drag && !unsettled && now > dirtyUntil && shown) {
        // Heartbeat: layout can settle after the last drawn frame
        // (fonts, viewport), leaving the canvas bar at stale
        // geometry while DOM layers move on — re-measure about
        // once a second and redraw if the track moved/resized.
        if (now - lastGeomCheck < 900) return;
        lastGeomCheck = now;
        const fresh = measureGeom();
        if (geomSig(fresh) === lastGeomSig) {
          geom = fresh;
          return;
        }
        geom = fresh;
        lastGeomSig = geomSig(fresh);
        wake(400);
      }
      const gap = lastDraw ? now - lastDraw : 0;
      if (gap > 34 && gap < 250 && dpr > 1.26) {
        slowFrames += 1;
        if (slowFrames > 14) {
          dpr = Math.max(1.25, dpr - 0.25);
          slowFrames = 0;
          artSig = "";
          contentSig = "";
        }
      } else if (gap > 0 && gap <= 20) {
        slowFrames = 0;
      }
      lastDraw = now;
      for (const s of springs) s.step(dt);
      if (!geom || optionsRef.current.length !== lastOptionsLen) {
        geom = measureGeom();
        lastOptionsLen = optionsRef.current.length;
        lastGeomSig = geomSig(geom);
      }
      if (!st.init) {
        const i = indexRef.current;
        const c = geom.centers[i];
        const w = geom.widths[i];
        if (c !== undefined && w) {
          st.cx.x = st.cx.target = c;
          st.pw.x = st.pw.target = w + PILL_W_EXTRA;
          st.init = true;
        }
      }
      if (!st.init) return;
      // Finger velocity decays while holding still, so the droplet
      // relaxes back to round instead of staying stretched.
      let effVx = 0;
      if (st.drag) {
        const decay = Math.exp(-Math.max(0, now - st.lastMoveAt) / 95);
        effVx = st.velX * decay;
      } else {
        effVx = st.cx.v;
      }
      // Volume-preserving squash-and-stretch, big enough to read as a
      // droplet changing size (the demo's exact deformation).
      const speedStretch = clamp(Math.abs(effVx) * 0.00055, 0, 0.85);
      const stretch = clamp(speedStretch + st.wobble.x * 0.22, -0.3, 1.0);
      const sx = (1 + (st.grow.x - 1) * 0.6) * (1 + stretch);
      const sy = Math.max(0.52, st.grow.x * (1 - stretch * 0.4));
      const spec = clamp((st.grow.x - 1) / 0.38, 0, 1);
      // Hairline only while the pill is not static: finger down,
      // inflated, sliding, or still wobbling. It fades in/out with
      // the motion and is exactly 0 once the pill rests.
      const hairTarget = Math.max(
        st.drag ? 1 : 0,
        spec,
        clamp(Math.abs(effVx) / 260, 0, 1),
        clamp(Math.abs(st.wobble.x) * 2.2, 0, 1),
      );
      hairAmt += (hairTarget - hairAmt) * (1 - Math.exp(-dt * 16));
      if (hairTarget === 0 && hairAmt < 0.01) hairAmt = 0;
      if (hairTarget === 1 && hairAmt > 0.99) hairAmt = 1;
      // Resting dark veil + frost is the hairline's mirror: full
      // while static, gone while pressed/moving.
      const whiteAmt = 1 - hairAmt;
      const trackW = geom.trackW;
      const trackH = geom.trackH;
      const frameCenters = geom.centers;
      // Canvas viewport position, read BEFORE any style writes
      // below so it never forces a synchronous reflow.
      const canvasRect = handle ? canvas.getBoundingClientRect() : null;
      // At rest the pill centre is locked to the selected label's
      // centre (same measured button centre the text texture draws
      // at), so layout shifts can never leave text and pill apart.
      if (!st.drag) {
        const i = indexRef.current;
        const c = frameCenters[i];
        const w = geom.widths[i];
        if (c !== undefined && w) {
          st.cx.target = c;
          st.pw.target = w + PILL_W_EXTRA;
        }
      }
      const pillH = trackH - PILL_INSET_Y * 2;
      // Only the static pill is smaller (inset 4 vs 2.5 = 3px each
      // dimension); the deformation itself keeps its old absolute
      // size. Compensation ramps in with the deformation amount, so
      // at rest there is none and fully inflated/stretched the pill
      // reaches exactly the dimensions it had before the shrink.
      const deformAmt = clamp(Math.max(spec, Math.abs(stretch)), 0, 1);
      const sxD = sx * (1 + (3 / Math.max(st.pw.x, 1)) * deformAmt);
      const syD = sy * (1 + (3 / Math.max(pillH, 1)) * deformAmt);

      if (!handle || glLost) {
        // DOM fallback pill + unclipped hairline outline, mirrored
        // from the same physics (GPU path skips these writes
        // entirely). The outline's opacity is the hairline amount,
        // so the fallback pill is borderless at rest too. At rest
        // the pill is dark slate against the pale bar with a white
        // selected label, mirroring the shader; pressing/sliding
        // thins the veil back to clear glass with the dark label.
        const pillEl = pillRef.current;
        const outlineEl = outlineRef.current;
        if (pillEl) {
          pillEl.style.width = `${st.pw.x}px`;
          pillEl.style.height = `${pillH}px`;
          pillEl.style.transform =
            `translate(${st.cx.x - st.pw.x / 2}px,${st.yOff.x.toFixed(2)}px)` +
            ` scale(${sxD.toFixed(4)},${syD.toFixed(4)})`;
          pillEl.classList.toggle("pressed", spec > 0.02);
          pillEl.style.background = `rgba(16,22,34,${(0.08 + 0.22 * whiteAmt).toFixed(3)})`;
          const blurPx = Math.round((3 + 7 * whiteAmt) * 2) / 2;
          if (blurPx !== lastPillBlur) {
            lastPillBlur = blurPx;
            const bf = `blur(${blurPx}px) saturate(170%) brightness(0.96)`;
            pillEl.style.backdropFilter = bf;
            pillEl.style.setProperty("-webkit-backdrop-filter", bf);
          }
        }
        if (outlineEl) {
          outlineEl.style.width = `${st.pw.x}px`;
          outlineEl.style.height = `${pillH}px`;
          outlineEl.style.transform =
            `translate(${st.cx.x - st.pw.x / 2}px,${PILL_INSET_Y + st.yOff.x}px)` +
            ` scale(${sxD.toFixed(4)},${syD.toFixed(4)})`;
          outlineEl.style.opacity = hairAmt.toFixed(3);
        }
        // Selected label: dark on clear glass, white on the dark
        // resting pill, crossfading with the veil.
        const mixC = (a: number): number =>
          Math.round(a + (255 - a) * whiteAmt);
        const activeColor = `rgb(${mixC(19)},${mixC(25)},${mixC(38)})`;
        buttonRefs.current.forEach((btn, i) => {
          if (!btn) return;
          const color =
            i === visualIndexRef.current ? activeColor : "var(--dim)";
          if (btn.style.color !== color) btn.style.color = color;
        });
        shown = true;
        return;
      }
      // Pill frost layer (GPU path): a pill-shaped backdrop blur
      // between the refraction clone and the canvas. At rest it is
      // fully on, blurring the ranking content passing under the
      // pill so it displays frosted through the dark veil; it
      // fades out with the same motion that clears the veil.
      // Style writes only when the rounded geometry changed.
      const pillFrostEl = pillFrostRef.current;
      if (pillFrostEl) {
        const css =
          `${st.pw.x.toFixed(1)}|${pillH}|` +
          `${(st.cx.x - st.pw.x / 2).toFixed(2)},${st.yOff.x.toFixed(2)}|` +
          `${sxD.toFixed(4)},${syD.toFixed(4)}|` +
          `${shown ? whiteAmt.toFixed(3) : "0"}`;
        if (css !== lastPillFrostCss) {
          lastPillFrostCss = css;
          pillFrostEl.style.width = `${st.pw.x}px`;
          pillFrostEl.style.height = `${pillH}px`;
          pillFrostEl.style.transform =
            `translate(${st.cx.x - st.pw.x / 2}px,${st.yOff.x.toFixed(2)}px)` +
            ` scale(${sxD.toFixed(4)},${syD.toFixed(4)})`;
          pillFrostEl.style.opacity = shown ? whiteAmt.toFixed(3) : "0";
          pillFrostEl.style.visibility =
            shown && whiteAmt >= 0.01 ? "visible" : "hidden";
        }
      }

      const { gl, uni } = handle;
      const canvasW = trackW + SEG_PAD_X * 2;
      const canvasH = trackH + SEG_PAD_Y * 2;
      const cw = Math.round(canvasW * dpr);
      const ch = Math.round(canvasH * dpr);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
        gl.viewport(0, 0, cw, ch);
        contentSig = "";
      }
      const canvasCss = `${canvasW}x${canvasH}`;
      if (canvasCss !== lastCanvasCss) {
        lastCanvasCss = canvasCss;
        canvas.style.width = `${canvasW}px`;
        canvas.style.height = `${canvasH}px`;
        // The canvas is deliberately larger than the bar (padding
        // for the pill's deformation). A host/preflight
        // `max-width:100%` on canvas would cap it at the track
        // width and squeeze the whole bar+labels+pill
        // horizontally, shifting every label left of its segment
        // — more the further right it sits.
        canvas.style.maxWidth = "none";
        canvas.style.maxHeight = "none";
      }
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      // The artwork is a smooth gradient + faint dots; a 1.5x texture
      // is indistinguishable and uploads 44% fewer pixels than 2x.
      // The canvas itself (labels, pill edge) stays at full dpr.
      const artDpr = Math.min(dpr, 1.5);
      const sig = `${vw}x${vh}@${artDpr}:${darkRef.current ? "night" : "blue"}`;
      if (sig !== artSig) {
        artSig = sig;
        uploadArtwork(handle, artCanvas, vw, vh, artDpr, darkRef.current);
      }
      drawContent(trackW, trackH, canvasW, canvasH, frameCenters);
      // The bar gives a little — the demo's restrained wobble
      // coefficients; the pill deforms exactly as before.
      const speedF = clamp(Math.abs(effVx) / 900, 0, 1);
      const barScaleY = 1 + (st.grow.x - 1) * 0.11 + speedF * 0.018;
      const bcx =
        SEG_PAD_X +
        trackW / 2 +
        (st.cx.x - trackW / 2) * (st.drag ? 0.0065 : 0.0025);
      const bcy = SEG_PAD_Y + trackH / 2 + st.yOff.x * 0.09;
      const bhw = trackW / 2;
      const bhh = (trackH / 2) * barScaleY;
      const pcx = SEG_PAD_X + st.cx.x;
      const pcy = SEG_PAD_Y + trackH / 2 + st.yOff.x;
      const phw = (st.pw.x / 2) * sxD;
      const phh = (pillH / 2) * syD;
      st.trail.forEach((tr, i) => {
        if (!tr.init) {
          tr.x = pcx;
          tr.init = true;
        }
        const k = 1 - Math.exp(-Math.max(dt, 0.016) * (i === 0 ? 14 : 7.5));
        tr.x += (pcx - tr.x) * k;
      });
      // One standard capsule, left-right symmetric: the trailing lag
      // elongates the capsule itself equally on both ends, so the
      // trail can never detach.
      const lag =
        Math.abs(pcx - (st.trail[0]?.x ?? pcx)) * 0.22 +
        Math.abs(pcx - (st.trail[1]?.x ?? pcx)) * 0.08;
      const pillHW = Math.max(phw + Math.min(lag, phh * 0.8), phh * 1.05);
      const barStretch = clamp(Math.abs(effVx) * 0.000011, 0, 0.014);
      // Frost layer follows the bar's exact wobble geometry, so it
      // never peeks out as a second static outline.
      const frostEl = frostRef.current;
      if (frostEl) {
        const fdx = bcx - (SEG_PAD_X + trackW / 2);
        const fdy = bcy - (SEG_PAD_Y + trackH / 2);
        const transform =
          `translate(${fdx.toFixed(2)}px,${fdy.toFixed(2)}px)` +
          ` scale(${(1 + barStretch).toFixed(4)},${barScaleY.toFixed(4)})`;
        if (transform !== lastFrostTransform) {
          lastFrostTransform = transform;
          frostEl.style.transform = transform;
        }
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, handle.tex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, handle.contentTex);
      gl.activeTexture(gl.TEXTURE0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(uni.uSize ?? null, canvasW, canvasH);
      gl.uniform1f(uni.uDpr ?? null, dpr);
      gl.uniform1i(uni.uTex ?? null, 0);
      gl.uniform1i(uni.uContentTex ?? null, 1);
      gl.uniform2f(
        uni.uBgOffset ?? null,
        canvasRect?.left ?? 0,
        canvasRect?.top ?? 0,
      );
      gl.uniform2f(uni.uBgSize ?? null, vw, vh);
      gl.uniform4f(uni.uBar ?? null, bcx, bcy, bhw, bhh);
      gl.uniform1f(uni.uBarStretch ?? null, barStretch);
      gl.uniform4f(uni.uPill ?? null, pcx, pcy, pillHW, phh);
      gl.uniform1f(uni.uPillSpec ?? null, spec);
      gl.uniform1f(uni.uPillHair ?? null, hairAmt);
      // Resting pill: deep slate, dark frosted (translucent).
      gl.uniform4f(uni.uPillRest ?? null, 0.051, 0.071, 0.114, whiteAmt);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      if (!shown) {
        shown = true;
        setGlActive(true);
        wake(600);
      }
    };
    raf = requestAnimationFrame(loop);

    const ro = new ResizeObserver(() => {
      geom = null;
      if (!st.drag && st.init) {
        const c = centers();
        const w = widths();
        const i = indexRef.current;
        if (c[i] !== undefined && w[i]) {
          st.cx.target = c[i] ?? st.cx.target;
          st.pw.target = (w[i] ?? 0) + PILL_W_EXTRA;
        }
      }
      wake(500);
      frame(performance.now(), false);
    });
    ro.observe(track);
    const onLost = (e: Event): void => {
      e.preventDefault();
      // Keep the loop alive on the DOM fallback pill (same physics)
      // rather than freezing on a dead canvas.
      glLost = true;
      setGlActive(false);
      wake(600);
    };
    canvas.addEventListener("webglcontextlost", onLost);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      ro.disconnect();
      canvas.removeEventListener("webglcontextlost", onLost);
      wakeRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Transparent optical refraction of the ranking content UNDER
  // the bar: a live clone of <main> inside the bar, scaled down
  // (minified, stronger vertically) around the bar's centre, so
  // content passing under the bar visibly bends/shrinks at the
  // bar's edge while staying clear — never frosted, and the bar's
  // own labels (drawn crisp in the canvas above) never bend.
  // Works in iOS WKWebView, where SVG backdrop filters do not run.
  useEffect(() => {
    const root = rootRef.current;
    const host = cloneHostRef.current;
    const redHost = redHostRef.current;
    const blueHost = blueHostRef.current;
    const main = document.querySelector("main");
    if (!root || !host || !redHost || !blueHost || !main) return;
    const hosts = [host, redHost, blueHost];
    let raf = 0;
    let rebuildTimer = 0;
    let idleId = 0;
    let nearViewport = false;
    let needsBuild = true;
    let lastScrollAt = 0;
    const lastTransforms = ["", "", ""];
    const buildClone = (): void => {
      needsBuild = false;
      for (const h of hosts) {
        const clone = main.cloneNode(true) as HTMLElement;
        // One pass over everything that must not survive cloning:
        // CRITICAL: empty nested refraction hosts and strip
        // canvases/SVG filters inside the clone. Without this each
        // clone contains the other bars' full-page clones, and
        // every rebuild clones those again — the page existed many
        // times over, animations running in every copy. That was
        // the main source of lag. Bars/sheets inside the clone keep
        // their layout space but stay invisible — a bar never
        // refracts itself. Document order means parents are handled
        // before their children, so ops on already-detached nodes
        // are harmless no-ops.
        clone
          .querySelectorAll(
            "[id],[data-refraction-host],canvas,svg,[data-glass-seg],[data-glass-sheet]",
          )
          .forEach((el) => {
            if (el.hasAttribute("id")) el.removeAttribute("id");
            if (el.hasAttribute("data-refraction-host")) {
              el.replaceChildren();
            } else if (el.tagName === "CANVAS" || el.tagName === "SVG") {
              el.remove();
            } else if (
              el.hasAttribute("data-glass-seg") ||
              el.hasAttribute("data-glass-sheet")
            ) {
              (el as HTMLElement).style.visibility = "hidden";
            }
          });
        clone.setAttribute("aria-hidden", "true");
        clone.classList.add("refraction-clone");
        clone.style.margin = "0";
        clone.style.pointerEvents = "none";
        clone.style.position = "absolute";
        clone.style.left = "0";
        clone.style.top = "0";
        clone.style.transformOrigin = "0 0";
        h.replaceChildren(clone);
      }
      lastTransforms.fill("");
      align();
    };
    const align = (): void => {
      if (!nearViewport || document.hidden) return;
      const rootRect = root.getBoundingClientRect();
      const mainRect = main.getBoundingClientRect();
      if (rootRect.width < 8 || mainRect.width < 8) return;
      if (rootRect.bottom < -80 || rootRect.top > window.innerHeight + 80) {
        return;
      }
      const w = `${Math.round(mainRect.width)}px`;
      const layerW = rootRect.width - 2;
      const layerH = rootRect.height - 2;
      const cx = rootRect.left + rootRect.width / 2 - mainRect.left;
      const cy = rootRect.top + rootRect.height / 2 - mainRect.top;
      // Dispersion: red/blue channel clones minify by slightly
      // different amounts, so RGB separates toward the rim like
      // real optical refraction; masked to the edge band below.
      const scales: Array<[number, number]> = [
        [0.9, 0.76],
        [0.918, 0.79],
        [0.882, 0.73],
      ];
      hosts.forEach((h, i) => {
        const clone = h.firstElementChild as HTMLElement | null;
        if (!clone) return;
        if (clone.style.width !== w) clone.style.width = w;
        const [sx = 0.9, sy = 0.76] = scales[i] ?? [];
        // Transform the clone inside its bar-sized clip host, so
        // filters/masks/blending raster a bar-sized region instead
        // of a page-sized layer. Skip unchanged writes.
        const transform =
          `translate(${(layerW / 2 - cx * sx).toFixed(2)}px,` +
          `${(layerH / 2 - cy * sy).toFixed(2)}px) scale(${sx},${sy})`;
        if (transform !== lastTransforms[i]) {
          lastTransforms[i] = transform;
          clone.style.transform = transform;
        }
      });
    };
    const queueAlign = (): void => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(align);
    };
    const onScrollAlign = (): void => {
      lastScrollAt = performance.now();
      queueAlign();
    };
    // Rebuilds are the expensive part (three page clones): defer
    // until scrolling settles, and skip entirely while the bar is
    // off-screen — build lazily when it scrolls back in.
    const cancelQueuedBuild = (): void => {
      window.clearTimeout(rebuildTimer);
      if (idleId && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleId);
      }
      idleId = 0;
    };
    const queueBuild = (): void => {
      cancelQueuedBuild();
      const tryBuild = (): void => {
        idleId = 0;
        if (performance.now() - lastScrollAt < 200) {
          rebuildTimer = window.setTimeout(tryBuild, 220);
          return;
        }
        if (nearViewport) buildClone();
        else needsBuild = true;
      };
      // Rebuilding three page clones is the expensive part; run it
      // in idle time so it never steals a frame from the entrance
      // or pill animation (700ms cap so refraction never lags long).
      if (typeof window.requestIdleCallback === "function") {
        idleId = window.requestIdleCallback(tryBuild, { timeout: 700 });
      } else {
        rebuildTimer = window.setTimeout(tryBuild, 250);
      }
    };
    const io =
      typeof IntersectionObserver === "function"
        ? new IntersectionObserver(
            (entries) => {
              nearViewport = entries.some((e) => e.isIntersecting);
              if (nearViewport && needsBuild) buildClone();
              else if (nearViewport) queueAlign();
            },
            { rootMargin: "160px" },
          )
        : null;
    if (io) {
      io.observe(root);
      // Build synchronously if already on screen so the bar never
      // pops its refraction in a frame late.
      const r = root.getBoundingClientRect();
      nearViewport = r.bottom > -160 && r.top < window.innerHeight + 160;
      if (nearViewport) buildClone();
    } else {
      nearViewport = true;
      buildClone();
    }
    // Only page-content changes need a fresh clone; bar/sheet/clone
    // internals are hidden or stripped in the clone anyway.
    const observer = new MutationObserver((records) => {
      if (records.some(isPageMutation)) queueBuild();
    });
    observer.observe(main, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["data-open"],
    });
    window.addEventListener("scroll", onScrollAlign, { passive: true, capture: true });
    window.addEventListener("resize", queueAlign);
    const heartbeat = window.setInterval(align, 900);
    return () => {
      cancelAnimationFrame(raf);
      cancelQueuedBuild();
      window.clearInterval(heartbeat);
      observer.disconnect();
      io?.disconnect();
      window.removeEventListener("scroll", onScrollAlign, { capture: true });
      window.removeEventListener("resize", queueAlign);
    };
  }, []);

  const feedVelocity = (clientX: number, clientY: number, timeStamp: number): void => {
    const st = stateRef.current;
    if (!st) return;
    if (st.lastT > 0 && timeStamp > st.lastT) {
      const dt = (timeStamp - st.lastT) / 1000;
      if (dt >= 0.001 && dt < 0.12) {
        st.velX = st.velX * 0.4 + clamp((clientX - st.lastX) / dt, -3500, 3500) * 0.6;
        st.velY = st.velY * 0.4 + clamp((clientY - st.lastY) / dt, -3500, 3500) * 0.6;
      }
    }
    st.lastX = clientX;
    st.lastY = clientY;
    st.lastT = timeStamp;
  };

  const nearestIndex = (cx: number): number => {
    const c = centers();
    let nearest = 0;
    let best = Number.POSITIVE_INFINITY;
    c.forEach((v, i) => {
      const d = Math.abs(v - cx);
      if (d < best) {
        best = d;
        nearest = i;
      }
    });
    return nearest;
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const st = stateRef.current;
    if (!st || (e.button !== undefined && e.button !== 0)) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Capture is an enhancement; taps still work without it.
    }
    st.drag = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
    };
    st.velX = 0;
    st.velY = 0;
    st.lastT = 0;
    feedVelocity(e.clientX, e.clientY, e.timeStamp);
    st.lastMoveAt = performance.now();
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    st.grow.target = reduced ? 1 : 1.38;
    if (!reduced) st.wobble.v -= 2.6;
    wakeRef.current?.();
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const st = stateRef.current;
    const track = trackRef.current;
    if (!st || !track || !st.drag || e.pointerId !== st.drag.pointerId) return;
    const native = e.nativeEvent as PointerEvent;
    const coalesced =
      typeof native.getCoalescedEvents === "function"
        ? native.getCoalescedEvents()
        : [];
    const sample = coalesced[coalesced.length - 1] ?? native;
    feedVelocity(sample.clientX, sample.clientY, sample.timeStamp);
    st.lastMoveAt = performance.now();
    if (
      Math.hypot(e.clientX - st.drag.startX, e.clientY - st.drag.startY) <= 3
    ) {
      return;
    }
    st.drag.moved = true;
    const rect = track.getBoundingClientRect();
    const c = centers();
    const first = c[0] ?? 0;
    const lastC = c[c.length - 1] ?? rect.width;
    // Centre is the fingertip, written in the handler — no spring chase.
    st.cx.x = st.cx.target = clamp(sample.clientX - rect.left, first, lastC);
    st.cx.v = 0;
    st.yOff.x = st.yOff.target = clamp(
      (sample.clientY - (rect.top + rect.height / 2)) * 0.45,
      -11,
      11,
    );
    st.yOff.v = 0;
    const nearest = nearestIndex(st.cx.x);
    const w = widths();
    st.pw.target = (w[nearest] ?? st.pw.target) + PILL_W_EXTRA;
    setVisual(nearest);
    wakeRef.current?.();
  };

  const finishPointer = (
    e: ReactPointerEvent<HTMLDivElement>,
    commit: boolean,
  ): void => {
    const st = stateRef.current;
    const track = trackRef.current;
    if (!st || !track || !st.drag || e.pointerId !== st.drag.pointerId) return;
    const wasMoved = st.drag.moved;
    st.drag = null;
    st.grow.target = 1;
    st.yOff.target = 0;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    st.cx.v = clamp(st.velX * 0.38, -1400, 1400);
    if (!reduced) {
      st.wobble.v += clamp(Math.abs(st.velX) * 0.006, 0, 5.5);
    }
    const rect = track.getBoundingClientRect();
    const targetIndex = commit
      ? wasMoved
        ? nearestIndex(st.cx.x)
        : nearestIndex(e.clientX - rect.left)
      : indexRef.current;
    const c = centers();
    const w = widths();
    st.cx.target = c[targetIndex] ?? st.cx.target;
    st.pw.target = (w[targetIndex] ?? 0) + PILL_W_EXTRA;
    setVisual(targetIndex);
    wakeRef.current?.();
    if (commit) {
      const target = optionsRef.current[targetIndex];
      if (target && target.key !== value) onChangeRef.current(target.key);
    }
  };

  return (
    <div ref={rootRef} className="relative" data-glass-seg="1">
      {/* Refraction layer: ranking content under the bar, cloned
          live and minified/bent inside the bar (see effect above).
          Transparent optical refraction — clear, no frost, no
          border; the bar's own labels stay crisp in the canvas. */}
      <div
        ref={frostRef}
        aria-hidden="true"
        className="pointer-events-none absolute overflow-hidden rounded-full"
        style={{
          zIndex: 0,
          inset: 1,
          opacity: glActive ? 1 : 0,
          // Opaque white base: the minified clone replaces the
          // real content behind the bar (no double image).
          background: "linear-gradient(180deg, #ffffff, #f5f8fc)",
          contain: "paint",
        }}
      >
        <svg aria-hidden="true" className="absolute h-0 w-0">
          <defs>
            <filter id={`seg-chan-r-${channelId}`} colorInterpolationFilters="sRGB">
              <feColorMatrix
                type="matrix"
                values="1 0 0 0 0  0.25 0 0 0 0  0.25 0 0 0 0  0 0 0 1 0"
              />
            </filter>
            <filter id={`seg-chan-b-${channelId}`} colorInterpolationFilters="sRGB">
              <feColorMatrix
                type="matrix"
                values="0 0 0.25 0 0  0 0 0.45 0 0  0 0 1 0 0  0 0 0 1 0"
              />
            </filter>
          </defs>
        </svg>
        <div
          ref={cloneHostRef}
          data-refraction-host="1"
          className="absolute inset-0 overflow-hidden"
          style={{
            filter: "saturate(1.3)",
            // Refracted ranking content stays visible (bent at the
            // rim, dispersion channels below) but softened, so a
            // text line passing under the bar never overprints the
            // bar's own labels at full strength.
            opacity: 0.5,
          }}
        />
        {(
          [
            [redHostRef, `seg-chan-r-${channelId}`],
            [blueHostRef, `seg-chan-b-${channelId}`],
          ] as const
        ).map(([ref, fid]) => (
          <div
            key={fid}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              opacity: 0.32,
              mixBlendMode: "multiply",
              WebkitMaskImage:
                "radial-gradient(ellipse 64% 60% at 50% 50%, transparent 56%, black 76%)",
              maskImage:
                "radial-gradient(ellipse 64% 60% at 50% 50%, transparent 56%, black 76%)",
            }}
          >
            <div
              ref={ref}
              data-refraction-host="1"
              className="absolute inset-0 overflow-hidden"
              style={{
                filter: `url(#${fid}) saturate(1.3)`,
              }}
            />
          </div>
        ))}
      </div>
      {/* Pill frost layer: pill-shaped backdrop blur over the
          refraction clone, under the translucent dark canvas veil.
          At rest the ranking content passing under the pill
          displays through it clearly, frosted and darkened —
          dark frosted glass, never opaque. Geometry/opacity driven per-frame
          with the pill physics. */}
      <div
        ref={pillFrostRef}
        aria-hidden="true"
        className="pointer-events-none absolute left-0 rounded-full"
        style={{
          zIndex: 1,
          top: PILL_INSET_Y,
          opacity: 0,
          transformOrigin: "center",
          backdropFilter: "blur(10px) saturate(170%) brightness(0.96)",
          WebkitBackdropFilter: "blur(10px) saturate(170%) brightness(0.96)",
        }}
      />
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute"
        style={{
          left: -SEG_PAD_X,
          top: -SEG_PAD_Y,
          width: `calc(100% + ${SEG_PAD_X * 2}px)`,
          height: `calc(100% + ${SEG_PAD_Y * 2}px)`,
          // Never let a host `canvas{max-width:100%}` squeeze this
          // oversized canvas into the track — that shifts labels
          // off their segments/pill (see frame loop).
          maxWidth: "none",
          maxHeight: "none",
          zIndex: 1,
          opacity: glActive ? 1 : 0,
        }}
      />
      <div
        ref={trackRef}
        className="seg-track seg-track-glass relative grid gap-0 rounded-full py-[2px]"
        style={{
          gridTemplateColumns: `repeat(${options.length}, 1fr)`,
          paddingLeft: SEG_TRACK_PAD_X,
          paddingRight: SEG_TRACK_PAD_X,
          zIndex: 2,
          ...(glActive
            ? {
                background: "transparent",
                borderColor: "transparent",
                boxShadow: "none",
                backdropFilter: "none",
                WebkitBackdropFilter: "none",
              }
            : {}),
        }}
        role={role ?? "group"}
        aria-label={ariaLabel}
        onKeyDown={(e) => {
          const last = options.length - 1;
          let next: number | null = null;
          if (e.key === "ArrowRight") next = Math.min(last, index + 1);
          else if (e.key === "ArrowLeft") next = Math.max(0, index - 1);
          else if (e.key === "Home") next = 0;
          else if (e.key === "End") next = last;
          if (next === null || next === index) return;
          e.preventDefault();
          const target = options[next];
          if (!target) return;
          onChange(target.key);
          buttonRefs.current[next]?.focus();
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => finishPointer(e, true)}
        onPointerCancel={(e) => finishPointer(e, false)}
      >
        {/* DOM fallback: fill clipped to the track (overlap opaque,
            beyond transparent), hairline outline unclipped. Hidden
            when the GPU draws the pill; the outline's opacity is
            driven per-frame (0 at rest — no border when static). */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden rounded-full"
          style={{
            opacity: glActive ? 0 : 1,
            // visibility hidden also stops the fallback pill's
            // backdrop-filter from costing anything on the GPU path.
            visibility: glActive ? "hidden" : "visible",
          }}
        >
          <div
            ref={pillRef}
            className="seg-pill absolute left-0 rounded-full"
            style={{ top: PILL_INSET_Y, transformOrigin: "center" }}
          />
        </div>
        <div
          ref={outlineRef}
          aria-hidden="true"
          className="seg-pill-outline pointer-events-none absolute left-0 top-0 rounded-full"
          style={{
            opacity: 0,
            transformOrigin: "center",
            visibility: glActive ? "hidden" : "visible",
          }}
        />
        {options.map((option, i) => (
          <button
            key={option.key}
            ref={(el) => {
              buttonRefs.current[i] = el;
            }}
            type="button"
            {...(role === "tablist"
              ? { role: "tab", "aria-selected": value === option.key }
              : { "aria-pressed": value === option.key })}
            onClick={(e) => {
              // Pointer taps/drags commit on pointer-up; this path is
              // for keyboard activation (detail 0).
              if (e.detail === 0) onChange(option.key);
            }}
            className="seg-label relative z-10 rounded-full px-2 font-bold"
            style={{
              fontFamily: HEAD_FONT,
              fontSize,
              minHeight,
              color: glActive
                ? "transparent"
                : visualIndex === i
                  ? "var(--seg-active-text)"
                  : "var(--dim)",
            }}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
