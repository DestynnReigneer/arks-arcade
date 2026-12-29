'use strict';

// Corpo Run's city: real 3D boxes seen from straight above, drawn with WebGL 2. Without it the game plays over a flat
// backdrop (`ok` is false).

const CorpoCity = (() => {
  const { clamp, seeded, hex, LEVELS } = CorpoData;
  const haloData = new Float32Array(900 * 8);
  const City = (() => {
    const D = 1500, MAX = 900;
    let gl, cv, box, ground, halo, ok = false, buf, haloBuf, data = new Float32Array(MAX * 12);
    let items = [], scroll = 0, genY = 0, view = 700, lv = LEVELS[0], roadHalf = 200, R = seeded(1), pal = [], q = 1;
    const VS = `#version 300 es
    in vec3 p; in vec3 n; in vec4 a; in vec4 b; in vec4 c;
    uniform vec2 uS; uniform float uScroll;
    out vec3 vN; out vec3 vL; out vec3 vSz; flat out vec4 vC; out vec3 vW;
    void main(){ vec3 sz=vec3(b.x,b.y,b.z); vec3 w=vec3(a.xy+p.xy*sz.xy, a.z+p.z*sz.z);
      vN=n; vL=p*sz; vSz=sz; vC=vec4(b.w,c.xyz); vW=w; float D=${D}.; float k=D-w.z;
      float N=300.,F=${D + 60}.; float A=(F+N)/(F-N), B=-2.*F*N/(F-N);
      gl_Position=vec4(w.x*uS.x*D,(w.y-uScroll)*uS.y*D,A*k+B,k); }`;
    const NOISE = `
    float h1(vec2 p){p=fract(p*vec2(123.34,345.45));p+=dot(p,p+34.345);return fract(p.x*p.y);}
    float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}
    float fb(vec2 p){return ns(p)*.55+ns(p*2.1+7.)*.3+ns(p*4.3+3.)*.15;}`;
    const FS = `#version 300 es
    precision highp float;
    in vec3 vN; in vec3 vL; in vec3 vSz; flat in vec4 vC; in vec3 vW; out vec4 o;
    uniform vec3 uA,uB,uC,uD; uniform float uT,uDim;
    ${NOISE}
    float edge(vec2 d,float w){return 1.-smoothstep(w*.5,w,min(d.x,d.y));}
    void main(){
      float st=vC.x, sd=vC.y; int ci=int(vC.z+.5);
      vec3 neon=ci==0?uA:ci==1?uB:uC; vec3 other=ci==0?uB:uA; vec3 col;
      bool roof=vN.z>.5;
      vec2 uv=roof?vL.xy:(abs(vN.x)>.5?vec2(vL.y,vL.z):vec2(vL.x,vL.z));
      vec2 half2=roof?vSz.xy*.5:vec2((abs(vN.x)>.5?vSz.y:vSz.x)*.5,vSz.z);
      vec2 dE=roof?half2-abs(uv):vec2(half2.x-abs(uv.x),min(uv.y+6.,vSz.z-uv.y));
      float g=fb((uv+sd*97.)*.035);
      if(st<.5){ // building
        if(roof){
          col=uD*(1.15+g*1.1)+neon*.045;
          vec2 cell=floor((uv+300.)/46.+sd*3.), fc=fract((uv+300.)/46.+sd*3.);
          col*=1.-.35*edge(min(fc,1.-fc)*46.,2.2)*step(.45,h1(cell+sd));
          col+=neon*.05*step(.8,h1(cell+sd*5.));
          float rim=1.-smoothstep(3.,7.,min(dE.x,dE.y)); col=mix(col,uD*2.4+neon*.32,rim);
          float inn=smoothstep(9.,10.5,min(dE.x,dE.y))*(1.-smoothstep(12.,13.5,min(dE.x,dE.y))); col*=1.-.55*inn;
        } else {
          float hz=clamp(vL.z/vSz.z,0.,1.);
          float side=abs(vN.x)>.5?1.:.62;
          vec3 lit=mix(uD*1.6,neon,.42+.18*g);
          col=mix(lit*(.95-.25*hz),uD*1.5+neon*.16,smoothstep(.05,1.05,hz+g*.35-.12))*side;
          vec2 wsz=vec2(13.,17.); vec2 id=floor(uv/wsz), f=fract(uv/wsz);
          float win=step(.3,f.x)*step(f.x,.7)*step(.35,f.y)*step(f.y,.7);
          float r=h1(id+sd*31.); float blk=ns(id*.23+sd*9.);
          float on=step(.60,r)*step(.36,blk); 
          float fl=step(.985,r)*step(.5,fract(uT*3.+r*40.));
          vec3 wc=r>.93?other:r>.82?uC:mix(neon,vec3(1.,.86,.72),.62);
          col=mix(col,uD*.7,win*.45); col+=wc*win*on*(1.-fl)*(.75+.4*r);
          float band=step(.94,fract(uv.y/85.+sd)); col*=1.-.4*band;
          col*=.78+.4*g;
        }
        col=mix(col,vec3(.02,.012,.035),edge(dE,3.2)*.85);
      } else if(st<1.5){ // neon sign
        float bar=roof?1.:step(.22,fract(uv.y/22.+sd))*step(.16,abs(fract(uv.x/16.+sd*7.)-.5));
        float fk=.82+.18*step(.12,fract(sin(floor(uT*9.)+sd*70.)*43.7));
        col=mix(uD*.8+neon*.35,mix(neon,vec3(1.),.35)*1.25,bar)*fk; col=mix(col,neon*1.3,edge(dE,3.));
      } else if(st<2.5){ // crates, dumpsters, roof machines
        col=uD*(1.5+g)+neon*.07; if(!roof) col=mix(col*1.05,neon*.38,.35*(1.-clamp(vL.z/vSz.z,0.,1.)));
        if(roof){vec2 f=fract(uv/9.); col*=1.-.35*step(.6,f.y)*step(8.,min(dE.x,dE.y));}
        col=mix(col,vec3(.02,.012,.035),edge(dE,2.6)*.9);
      } else if(st<3.5){ // shipping container
        vec3 paint=mix(neon,uD*2.,.52+.2*g); float rib=.8+.2*step(.5,fract((roof?uv.y:uv.x)/9.));
        col=paint*rib*(roof?.72:1.); col*=.72+.5*fb(uv*.08+sd*9.); col=mix(col,vec3(.02,.012,.035),edge(dE,3.)*.9);
      } else if(st<4.5){ // awning
        float s=step(.5,fract(uv.y/22.)); col=mix(uD*2.2,mix(neon,vec3(1.,.9,.8),.12)*.72,s)*(.75+.5*g); col=mix(col,vec3(.03,.012,.03),edge(dE,2.6)*.8);
      } else if(st<5.5){ // hologram screen
        float sc=.6+.4*sin(uv.y*1.4+uT*5.); float gl2=step(.45,h1(floor(uv/vec2(9.,5.))+floor(uT*1.6)+sd));
        col=neon*(.26+.4*sc*gl2)+vec3(.04); col+=neon*edge(dE,3.)*.7;
      } else if(st<6.5){ // pipes, beams, cables
        col=uD*2.1+neon*.12*(1.-g); col=mix(col,vec3(.02,.012,.03),edge(dE,2.)*.75);
      } else if(st<7.5){ // furnace mouth
        float m=fb(uv*.06+vec2(0.,uT*1.2)); col=roof?mix(neon*.55,vec3(1.,.85,.45),smoothstep(.35,.75,m))*smoothstep(0.,16.,min(dE.x,dE.y)):uD*1.6+neon*.22; 
      } else { // hover car
        col=roof?uD*1.8+neon*.1:uD; if(roof){ float gls=step(abs(uv.x),vSz.x*.32)*step(abs(uv.y-vSz.y*.08),vSz.y*.18); col=mix(col,uB*.35,gls);
          float tail=step(uv.y,-vSz.y*.38)*step(vSz.x*.18,abs(uv.x)); float hd=step(vSz.y*.4,uv.y)*step(vSz.x*.18,abs(uv.x)); col+=tail*vec3(1.,.1,.2)*1.1+hd*vec3(1.,.95,.8); }
        col=mix(col,vec3(.02,.012,.03),edge(dE,2.)*.6);
      }
      col*=mix(.72,1.05,clamp(vW.z/420.,0.,1.));
      o=vec4(col*uDim,1.);
    }`;
    const GVS = `#version 300 es
    in vec2 p; uniform vec2 uS; uniform float uScroll; out vec2 w; void main(){ w=p/uS+vec2(0.,uScroll); gl_Position=vec4(p,.9999,1.); }`;
    const GFS = `#version 300 es
    precision highp float; in vec2 w; out vec4 o; uniform vec3 uA,uB,uC,uD; uniform float uT,uDim,uRoad; uniform int uK;
    ${NOISE}
    void main(){
      float ax=abs(w.x), inR=1.-smoothstep(uRoad-3.,uRoad+1.,ax); vec3 col;
      float g=fb(w*.018), g2=fb(w*.07);
      // sidewalk
      vec2 f=fract(w/64.); float seam=1.-smoothstep(0.,.03,min(min(f.x,1.-f.x),min(f.y,1.-f.y)));
      vec3 nz=mix(uA,uB,smoothstep(.42,.62,ns(w*.0035+4.)));
      vec3 walk=uD*(1.6+g2*1.2)+nz*(.16+.22*g)*exp(-max(0.,ax-uRoad)*.006); walk*=1.-.5*seam; walk*=.7+.5*g2;
      // road
      float streak=ns(vec2(w.x*.11,w.y*.0032)); float st2=ns(vec2(w.x*.3+40.,w.y*.006));
      vec3 road=uD*(.72+.5*g2);
      vec3 smear=mix(uA,uB,ns(vec2(w.x*.02+9.,w.y*.0015)));
      road+=smear*pow(streak,3.)*.2+nz*pow(st2,6.)*.34;
      if(uK==0){ float ln=1.-smoothstep(1.2,2.4,abs(mod(w.x+uRoad*.5,uRoad)-uRoad*.5+0.)); 
        float dash=step(.45,fract(w.y/120.)); road+=vec3(.5,.45,.55)*.32*(1.-smoothstep(1.5,2.8,abs(ax-uRoad*.5)))*dash;
        road+=uC*.34*(1.-smoothstep(1.,2.2,abs(ax-6.))); }
      else if(uK==1){ float pf=ns(w*vec2(.011,.0075)+3.)+.16*ns(w*.03); float pd=smoothstep(.68,.71,pf); vec3 sk=mix(uA,uB,smoothstep(.35,.65,ns(w*.004+20.))); float rip=.5+.5*sin(length(fract(w/90.)-.5)*60.-uT*9.); vec3 rf=sk*(.1+.13*ns(vec2(w.x*.05,w.y*.01))+.05*rip); road=mix(road,uD*.45+rf,pd*.85); road+=sk*.22*smoothstep(.655,.68,pf)*(1.-smoothstep(.68,.70,pf)); road*=.85+.3*g2; }
      else if(uK==2){ vec2 q=vec2(w.x*.011,w.y*.021-uT*.7); q.x+=.35*sin(w.y*.013+uT*.8); float n1=ns(q+ns(q*1.7+uT*.15)), n2=ns(q*2.3+vec2(uT*.2,-uT*.5));
        float ca=pow(1.-abs(2.*n1-1.),9.), cb=pow(1.-abs(2.*n2-1.),12.); vec3 sk=mix(uA,uB,smoothstep(.3,.7,ns(vec2(w.x*.006+3.,w.y*.0022)))); 
        road=uD*(.75+.3*n1)+sk*(.09+.3*ca+.16*cb); road+=uC*.3*smoothstep(uRoad-22.,uRoad,ax)*(.35+.65*n2); }
      else if(uK==3){ float tie=step(.62,fract(w.y/34.)); float tr=abs(ax-uRoad*.46); float bed=1.-smoothstep(54.,60.,tr);
        road=mix(road*.8,uD*1.2+uD*1.4*tie*g2*1.7,bed); float rail=1.-smoothstep(2.,3.6,abs(tr-32.)); road=mix(road,mix(vec3(.42,.38,.5),uB,.45)*(.55+.45*streak),rail);
        float zip=smoothstep(.93,1.,fract(w.y/1500.-uT*.9)); road+=uB*rail*zip*1.6; }
      else if(uK==4){ vec2 k=w/vec2(uRoad*.5,130.); vec2 kf=fract(k); float sm=1.-smoothstep(0.,.02,min(min(kf.x,1.-kf.x)*uRoad*.5/130.,min(kf.y,1.-kf.y))); 
        float tread=step(.5,fract((w.x+w.y)/14.))*step(.72,h1(floor(k))); road=uD*(1.05+.55*g2)+uA*.05; road*=1.-.55*sm; road+=uD*.5*tread; road+=smear*pow(streak,4.)*.3;
        float hz=smoothstep(uRoad-22.,uRoad-20.,ax)*step(.5,fract((w.x+w.y)/36.)); road=mix(road,uC*.42,hz*.7); }
      else { vec2 k=fract(w/vec2(110.)); float dmd=abs(abs(k.x-.5)+abs(k.y-.5)-.5); road=uD*(1.0+.35*g2); road+=uC*.2*(1.-smoothstep(.008,.02,dmd)); road+=smear*pow(ns(vec2(w.x*.05,w.y*.004)),3.)*.42; 
        road+=uC*.4*(1.-smoothstep(1.,2.4,abs(ax-uRoad*.82))); }
      col=mix(walk,road,inR);
      float curb=smoothstep(uRoad-2.,uRoad,ax)*(1.-smoothstep(uRoad+4.,uRoad+7.,ax)); col=mix(col,uD*2.2+nz*.45,curb);
      o=vec4(col*uDim,1.); }`;
    const HVS = `#version 300 es
    in vec2 p; in vec4 a; in vec4 b; uniform vec2 uS; uniform float uScroll; out vec2 u; flat out vec4 k;
    void main(){ u=p; k=b; float f=${D}./(${D}.-a.z); vec2 w=vec2(a.x,a.y-uScroll)*f+p*a.w; gl_Position=vec4(w*uS,0.,1.); }`;
    const HFS = `#version 300 es
    precision mediump float; in vec2 u; flat in vec4 k; out vec4 o; uniform vec3 uA,uB,uC; uniform float uT;
    void main(){ float d=1.-min(1.,length(u)); vec3 c=k.x<.5?uA:k.x<1.5?uB:uC; float fk=.85+.15*sin(uT*7.+k.y*60.); o=vec4(c*d*d*.34*fk*k.z,1.); }`;
    function prog(v, f, attrs) {
      const p = gl.createProgram();
      for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
        const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x);
        if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x));
        gl.attachShader(p, x);
      }
      attrs.forEach((n, i) => gl.bindAttribLocation(p, i, n)); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
      return { p, u };
    }
    function setup() {
      gl = cv.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
      if (!gl) return;
      box = prog(VS, FS, ['p', 'n', 'a', 'b', 'c']); ground = prog(GVS, GFS, ['p']); halo = prog(HVS, HFS, ['p', 'a', 'b']);
      const v = [], face = (n, c) => { for (const i of [0, 1, 2, 0, 2, 3]) v.push(...c[i], ...n); };
      const a = -.5, b = .5;
      face([0, 0, 1], [[a, a, 1], [b, a, 1], [b, b, 1], [a, b, 1]]);
      face([1, 0, 0], [[b, a, 0], [b, b, 0], [b, b, 1], [b, a, 1]]); face([-1, 0, 0], [[a, a, 0], [a, b, 0], [a, b, 1], [a, a, 1]]);
      face([0, 1, 0], [[a, b, 0], [b, b, 0], [b, b, 1], [a, b, 1]]); face([0, -1, 0], [[a, a, 0], [b, a, 0], [b, a, 1], [a, a, 1]]);
      const mk = (d, dyn) => { const x = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, x); gl.bufferData(gl.ARRAY_BUFFER, d, dyn ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW); return x; };
      box.vao = gl.createVertexArray(); gl.bindVertexArray(box.vao); mk(new Float32Array(v));
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
      buf = mk(data.byteLength, true); [2, 3, 4].forEach((l, i) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 4, gl.FLOAT, false, 48, i * 16); gl.vertexAttribDivisor(l, 1); });
      const quad = new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]);
      ground.vao = gl.createVertexArray(); gl.bindVertexArray(ground.vao); mk(quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      halo.vao = gl.createVertexArray(); gl.bindVertexArray(halo.vao); mk(quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      haloBuf = mk(data.byteLength, true); [1, 2].forEach((l, i) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 4, gl.FLOAT, false, 32, i * 16); gl.vertexAttribDivisor(l, 1); });
      ok = true;
    }
    const add = (x, y, z, w, l, h, st, ci = 0, extra) => { if (items.length < MAX) items.push(Object.assign({ x, y, z, w, l, h, st, ci, sd: R() }, extra)); };
    const r = (a, b) => a + R() * (b - a);
    function building(s, x0, y, w, l, h, ci) {
      const x = s * (x0 + w / 2); add(x, y, 0, w, l, h, 0, ci);
      if (h > 90) { // roof clutter
        const k = Math.floor(r(1, 4)); for (let i = 0; i < k; i++) { const a = r(18, w * .32), b = r(18, l * .32); add(x + r(-.5, .5) * (w - a - 30), y + r(-.5, .5) * (l - b - 30), h, a, b, r(8, 30), 2, ci); }
        if (R() < .22) add(x, y, h, w * .5, l * .42, r(20, 60), 5, 1, { hal: 130 });
      }
    }
    function sign(s, x0, y, h, ci) { const z = r(.3, .62) * h, hh = r(40, 110), l = r(10, 60); add(s * (x0 - 9), y, z, 18, l, hh, 1, ci, { hal: 95 + hh }); }
    function chunk(y) { // one block, 250 units long
      const k = lv.kind, L = 250;
      for (const s of [-1, 1]) {
        let x = roadHalf + r(4, 26), first = true;
        while (x < view + 120) {
          const w = r(95, 210), t = lv.tall * r(.45, 1) * (first ? .85 : 1.05); const ci = R() < .62 ? 0 : 1;
          if (k === 'yard') {
            if (first || R() < .7) for (let i = 0; i < 3; i++) { const n = Math.ceil(r(.2, 3)); const cx = x + 36 + r(0, 10), cy = y + (i - 1) * 80; for (let j = 0; j < n; j++) add(s * cx, cy + r(-3, 3), j * 44, 62, 74, 42, 3, Math.floor(r(0, 3))); }
            else { building(s, x, y, w, L * .8, t, ci); }
            x += first ? 100 : w + 14; first = false; continue;
          }
          if (k === 'stacks') {
            building(s, x, y, w, r(120, 190), t * .5, ci); const cx = s * (x + w / 2); let z = t * .5, ww = Math.min(w, 110) * .8;
            for (let i = 0; i < 4; i++) { add(cx, y, z, ww, ww, t * .2, 0, 1); z += t * .2; ww *= .84; }
            add(cx, y, z, ww, ww, 12, 7, 0, { hal: 150 });
          } else {
            const two = R() < .42, l = two ? L * .44 : r(L * .7, L * .95);
            building(s, x, y - (two ? L * .25 : 0), w, l, t, ci); if (two) building(s, x, y + L * .25, w * r(.7, 1), l, t * r(.6, 1.1), 1 - ci);
            if (k === 'spire' && R() < .7) { add(s * (x + w / 2), y, t, w * .55, l * .5, 80, 0, ci); add(s * (x + w / 2), y, t + 80, w * .2, l * .2, 60, 1, 2, { hal: 110 }); }
            if (first && R() < .85) sign(s, x, y + r(-70, 70), t, R() < .5 ? ci : 2);
            if (first && R() < .4) sign(s, x, y + r(-90, 90), t * .7, 1);
          }
          x += w + r(4, 22); first = false;
        }
        // things at street level
        const e = roadHalf;
        if (k === 'alley') { for (let i = 0; i < 3; i++) if (R() < .75) add(s * (e - r(4, 34)), y + r(-110, 110), 0, r(18, 40), r(22, 54), r(14, 36), 2, Math.floor(r(0, 3))); if (R() < .5) add(s * (e + 2), y, 0, 9, 240, 60, 6, 1); }
        if (k === 'market') for (let i = 0; i < 3; i++) { if (R() < .85) { const yy = y - 84 + i * 84; add(s * (e - 12), yy, 44, 58, 70, 6, 4, Math.floor(r(0, 3))); if (R() < .6) add(s * (e - 48), yy + r(-20, 20), 40, 11, 11, 13, 1, pickI(), { hal: 52 }); } }
        if (k === 'canal') { add(s * (e + 5), y, 0, 16, 246, 26, 6, 0); if (R() < .6) add(s * (e - 20), y + r(-80, 80), 0, 62, 24, 20, 6, 1); if (R() < .4) add(s * (e - 30), y + r(-90, 90), 0, 30, 58, 14, 2, 1); }
        if (k === 'tunnel') add(s * (e - 8), y, 60, 12, 200, 9, 1, R() < .8 ? 0 : 1, { hal: 90 });
        if (k === 'rail' && R() < .8) { add(s * (e - 6), y, 0, 24, 24, 130, 6, 0); add(s * (e - 6), y, 130, 10, 10, 8, 1, 1, { hal: 80 }); }
        if (k === 'plaza') { add(s * (e - 20), y, 0, 26, 90, 14, 2, 0); add(s * (e - 20), y + 70, 0, 7, 7, 90, 1, 2, { hal: 80 }); }
      }
      function pickI() { return Math.floor(r(0, 3)); }
      const e = roadHalf, W2 = e * 2 + 30;
      if (k === 'alley' && R() < .8) { const yy = y + r(-90, 90), z = r(120, 200); add(0, yy, z, W2, 2.5, 2.5, 6, 0); if (R() < .75) for (let i = 0; i < 6; i++) if (R() < .7) add(-e + (i + .5) * W2 / 6.2, yy - 9, z - 6, r(16, 30), r(15, 26), 2, 4, Math.floor(r(0, 3))); }
      if (k === 'market' && R() < .8) { const yy = y + r(-60, 60); add(0, yy, 170, W2, 2.5, 2.5, 6, 0); for (let i = 0; i < 6; i++) add(-e + (i + .5) * W2 / 6.2, yy, 158, 12, 12, 14, 1, i % 3, { hal: 46 }); }
      if (k === 'tunnel') { add(0, y + 60, 330, W2 + 60, 26, 26, 6, 0); add(0, y + 60, 324, W2 * .5, 7, 6, 1, 1, { hal: 120 }); }
      if (k === 'yard' && R() < .4) { add(0, y, 250, W2 + 80, 20, 22, 6, 2); add(r(-.5, .5) * e, y, 225, 40, 44, 24, 2, 2); }
      if (k === 'rail' && R() < .3) { add(0, y, 200, W2 + 200, 74, 16, 6, 1); }
      if (k === 'canal' && R() < .28) add(0, y, 120, W2 + 40, 34, 10, 6, 1);
      // traffic below
      if (!['canal', 'rail', 'tunnel', 'alley'].includes(k) && R() < .8) { const s = R() < .5 ? -1 : 1; add(s * e * r(.25, .7), y, 12, 25, 50, 9, 8, 0, { vy: s > 0 ? r(60, 190) : -r(40, 120) }); }
      if (k === 'rail' && R() < .15) for (let i = 0; i < 5; i++) add(roadHalf * .46, y + i * 108, 4, 60, 100, 30, 3, 1, { vy: -260 });
    }
    return {
      init(c) { cv = c; try { setup(); } catch (e) { console.warn('City fell back to a flat backdrop:', e.message); ok = false; }
        cv.addEventListener('webglcontextlost', e => { e.preventDefault(); ok = false; }); cv.addEventListener('webglcontextrestored', () => { try { setup(); } catch { ok = false; } }); },
      load(n, w2) { lv = LEVELS[n - 1]; view = w2; roadHalf = clamp(w2 * lv.road * 1.12, 130, 330); R = seeded(n * 7919); pal = lv.pal.map(hex); items = []; scroll = 0; genY = -700; this.step(0, 0); },
      resize(w2) { if (Math.abs(w2 - view) > 40) { const n = LEVELS.indexOf(lv) + 1, s = scroll; this.load(n, w2); scroll = s; genY = s - 700; items = []; this.step(0, 0); } },
      step(dt, v) {
        scroll += v * dt; for (const i of items) if (i.vy) i.y += i.vy * dt;
        while (genY < scroll + 900) { chunk(genY); genY += 250; }
        if (items.length && Math.random() < .2) items = items.filter(i => i.y > scroll - 720 || i.y > scroll - 900 && i.l > 200);
      },
      get ok() { return ok; }, set quality(v) { q = v; }, get quality() { return q; },
      draw(W, Hh, s, t, dim) {
        if (!ok) return;
        gl.viewport(0, 0, cv.width, cv.height); const sx = 2 * s / W, sy = 2 * s / Hh;
        gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND); gl.clear(gl.DEPTH_BUFFER_BIT);
        const uni = P => { gl.useProgram(P.p); gl.uniform2f(P.u.uS, sx, sy); gl.uniform1f(P.u.uScroll, scroll); gl.uniform1f(P.u.uT, t % 1000); 'ABCD'.split('').forEach((c, i) => P.u['u' + c] && gl.uniform3fv(P.u['u' + c], pal[i])); P.u.uDim && gl.uniform1f(P.u.uDim, dim); };
        let n = 0, m = 0; const hd = haloData;
        for (const i of items) { data.set([i.x, i.y, i.z, 0, i.w, i.l, i.h, i.st, i.sd, i.ci, 0, 0], n++ * 12); if (i.hal) { hd.set([i.x, i.y, i.z + i.h * .6, i.hal, i.ci, i.sd, 1, 0], m++ * 8); } }
        uni(box); gl.bindVertexArray(box.vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, n * 12); gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, n);
        uni(ground); gl.uniform1f(ground.u.uRoad, roadHalf); gl.uniform1i(ground.u.uK, lv.ground); gl.bindVertexArray(ground.vao); gl.drawArrays(gl.TRIANGLES, 0, 6);
        gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
        uni(halo); gl.bindVertexArray(halo.vao); gl.bindBuffer(gl.ARRAY_BUFFER, haloBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, hd, 0, m * 8); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, m);
      }
    };
  })();

  return City;
})();
