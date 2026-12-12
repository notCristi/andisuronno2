// =====================================================================
//  The 3D Andișuronno bottle (three.js)
//  One canvas sits behind the whole site. Each page asks the bottle to
//  move into a "pose" (position, size, lean) and the bottle glides there.
// =====================================================================
import * as THREE from 'three';
import { HOTSPOTS } from './hotspots.js';
import { R, WALL, BASE, FILL, LW, LH, LY, RECESS, BOTTLE_H, BOTTLE_MID, LIQ_TOP, rows, faceZ, buildHeavy } from './shape.js';

import { TEX } from './textures.js';

// Where the bottle sits on each page.
//   x, y : centre, as a fraction of the phone screen width / height (0 = middle)
//   h    : bottle height as a fraction of screen height
//   rx   : lean towards you, rz : lean sideways (radians, negative = top to the right)
//   yaw  : which way it faces when it isn't spinning (0 = label to the front)
//   spin : turns on its own
export const POSES = {
  splash:   { x: 0,    y: -.95, h: .52, rx: .16, rz: -.34, yaw: -.5, spin: true },
  home:     { x: 0,    y: .035, h: .53, rx: .16, rz: -.34, yaw: -.5, spin: true },
  reviews:  { x: 0,    y: .30,  h: .50, rx: .16, rz: -.34, yaw: -.5, spin: true },
  buy:      { x: -.40, y: .02,  h: .70, rx: .12, rz: .38,  yaw: .45, spin: false },
  bottle:   { x: 0,    y: -.03, h: .54, rx: .12, rz: -.30, yaw: -.25, spin: false },
  about:    { x: 0,    y: .02,  h: .50, rx: .16, rz: -.34, yaw: -.5, spin: true },
  surprise: { x: 0,    y: .02,  h: .36, rx: .10, rz: 0,    yaw: 0,   spin: true }
};

export function createBottle(canvas, onProgress = () => {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const FOV = 40, CAM_Z = 26;
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 200);
  camera.position.set(0, 0, CAM_Z);
  scene.add(camera);

  // ---------- studio lighting: softboxes baked into the reflections ----------
  // (built in the loading chain below, so creating the bottle stays quick)
  const buildEnvironment = () => {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const s = new THREE.Scene();
    s.add(new THREE.Mesh(new THREE.SphereGeometry(30, 32, 16), new THREE.MeshBasicMaterial({ color: 0x0a0503, side: THREE.BackSide })));
    const box = (w, h, hex, k, x, y, z) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k), side: THREE.DoubleSide }));
      m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m);
    };
    box(12, 5, 0xffffff, 5, 0, 14, 3);
    box(2.2, 16, 0xfff3e6, 7, -10, 1, 5);
    box(2.2, 16, 0xfff3e6, 5, 10, 1, 4);
    box(18, 9, 0xff8a2e, 3.2, 0, -1, -12);
    box(10, 3, 0xffb27a, 1.2, 0, -6, 10);
    scene.environment = pmrem.fromScene(s, 0.02).texture;
  };
  scene.add(new THREE.HemisphereLight(0xffe2c0, 0x1a0800, 0.35));
  const key = new THREE.DirectionalLight(0xfff1dc, 1.8); key.position.set(-5, 10, 9); scene.add(key);
  const rimL = new THREE.DirectionalLight(0xffa050, 2.4); rimL.position.set(-8, 3, -7); scene.add(rimL);
  const rimR = new THREE.DirectionalLight(0xff8a35, 2.4); rimR.position.set(8, 3, -7); scene.add(rimR);

  // backdrop glued to the camera: the same amber gradient as the Figma frames
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ toneMapped: false, depthWrite: false }));
  {
    const c = document.createElement('canvas'); c.width = 64; c.height = 1024;
    const x = c.getContext('2d');
    const gr = x.createLinearGradient(0, 0, 0, 1024);
    gr.addColorStop(0, '#1d0703'); gr.addColorStop(.28, '#4a1503'); gr.addColorStop(.42, '#6a2606');
    gr.addColorStop(.535, '#94501c'); gr.addColorStop(.62, '#6a2606'); gr.addColorStop(.8, '#3c1103'); gr.addColorStop(1, '#170602');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 1024);
    backdrop.material.map = new THREE.CanvasTexture(c);
    backdrop.material.map.colorSpace = THREE.SRGBColorSpace;
    backdrop.renderOrder = -1; backdrop.position.z = -90;
    camera.add(backdrop);
  }

  const { smoothstep } = THREE.MathUtils;

  // ---------- shape, hammered glass, liquid: built in a worker (see shape.js) ----------
  const heavy = new Promise((ok, no) => {
    const w = new Worker(new URL('./geometry.worker.js', import.meta.url), { type: 'module' });
    w.onmessage = e => { ok(e.data); w.terminate(); };
    w.onerror = e => { w.terminate(); no(e); };
  }).catch(() => buildHeavy()); // no module workers: same work, on this thread
  const fineNormal = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  })();
  fineNormal.repeat.set(10, 6);
  const toGeometry = d => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(d.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(d.normal, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(d.uv, 2));
    g.setIndex(new THREE.BufferAttribute(d.index, 1));
    return g;
  };

  // pivot (position, size, lean, phone tilt) > spinner (turning) > bottle (model)
  const pivot = new THREE.Group(); pivot.rotation.order = 'ZXY';
  const spinner = new THREE.Group();
  const bottle = new THREE.Group(); bottle.position.y = -BOTTLE_MID;
  pivot.add(spinner); spinner.add(bottle); scene.add(pivot);

  const all = rows();

  // ---------- liquid ----------
  const caustic = (() => {
    const S = 256, d = new Uint8Array(S * S * 4); // filled in when the worker is done
    const t = new THREE.DataTexture(d, S, S); t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
  })();
  const PROF_N = 512, PROF_H = 7.6;
  const profAt = y => {
    let i = all.findIndex(r => r[0] >= y);
    if (i < 0) i = all.length - 1; if (i < 1) i = 1;
    const A = all[i - 1], B = all[i], t = Math.min(1, Math.max(0, (y - A[0]) / ((B[0] - A[0]) || 1)));
    return [A[1] + (B[1] - A[1]) * t - WALL, A[2] + (B[2] - A[2]) * t - WALL, A[3] + (B[3] - A[3]) * t];
  };
  const profTex = (() => {
    const d = new Float32Array(PROF_N * 4);
    for (let k = 0; k < PROF_N; k++) d.set([...profAt((k + .5) / PROF_N * PROF_H), 1], k * 4);
    const t = new THREE.DataTexture(d, 1, PROF_N, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t;
  })();
  const liquidUniforms = {
    uBg: { value: backdrop.material.map }, uNoise: { value: caustic }, uProfile: { value: profTex }, uFix: { value: 1 },
    uTint: { value: new THREE.Vector3(.85, .36, .11) },
    uLabel: { value: new THREE.Vector4(LW / 2, LH / 2, LY, 0) },
    uPlane: { value: new THREE.Vector4(0, 1, 0, FILL) },
    uFlow: { value: new THREE.Vector3() }, uWave: { value: 0 }, uTime: { value: 0 }
  };
  const liquidMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, uniforms: liquidUniforms,
    vertexShader: `varying vec3 vN; varying vec3 vL; varying vec3 vV; varying vec4 vC; varying vec3 vCam;
      void main() {
        vL = position; vN = normalize(normalMatrix * normal);
        vCam = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
        vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = mv.xyz;
        gl_Position = vC = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform sampler2D uBg; uniform sampler2D uNoise; uniform sampler2D uProfile;
      uniform float uFix; uniform vec3 uTint; uniform vec4 uLabel; uniform vec4 uPlane;
      uniform vec3 uFlow; uniform float uWave; uniform float uTime;
      varying vec3 vN; varying vec3 vL; varying vec3 vV; varying vec4 vC; varying vec3 vCam;
      bool inLiquid(vec3 X) {
        if (X.y < ${BASE.toFixed(3)} || X.y > ${LIQ_TOP.toFixed(3)}) return false;
        vec3 pr = texture2D(uProfile, vec2(0.5, X.y / ${PROF_H.toFixed(3)})).rgb;
        return pow(abs(X.x) / pr.r, pr.b) + pow(abs(X.z) / pr.g, pr.b) <= 1.0;
      }
      void main() {
        vec3 C = vCam, P = vL;
        float hC = dot(uPlane.xyz, C) - uPlane.w, hP = dot(uPlane.xyz, P) - uPlane.w;
        vec3 X = C + (P - C) * (hC / (hC - hP));
        bool viaSurface = hC * hP < 0.0 && inLiquid(X);
        bool air = hP > 0.0 && !viaSurface;
        vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
        vec3 v = normalize(-vV);
        vec2 s = vC.xy / vC.w * 0.5 + 0.5;
        float face = clamp(dot(n, v), 0.0, 1.0);
        vec2 uv = vec2(0.5 + (s.x - 0.5) * uFix, s.y) + n.xy * 0.22;
        vec3 bg = texture2D(uBg, clamp(uv, 0.002, 0.998)).rgb;
        vec3 w = vL + n * 0.55 + uFlow;
        float p = texture2D(uNoise, vec2((w.x + w.z) * 0.21, w.y * 0.15)).r;
        float q = texture2D(uNoise, vec2((w.x - w.z) * 0.37 + 0.3, w.y * 0.29 + 0.6 - uFlow.y * 0.5)).r;
        float pat = smoothstep(0.25, 0.85, p * 0.7 + q * 0.5);
        vec3 col = bg * uTint * (0.18 + 2.4 * pat * pat) * (0.3 + 0.9 * face);
        col += vec3(0.15, 0.038, 0.005) * (0.4 + 1.0 * pat) * (0.55 + 0.45 * face);
        if (!gl_FrontFacing && abs(vL.z) > 0.5 && abs(vL.x) < uLabel.x && abs(vL.y - uLabel.z) < uLabel.y && hP < 0.0)
          col = vec3(0.95, 0.72, 0.42) * (0.06 + 0.8 * max(bg.r, 0.05)) * (0.45 + 0.55 * face);
        col += vec3(1.0, 0.72, 0.38) * smoothstep(0.08, 0.0, abs(hP)) * (hP < 0.0 ? 0.9 : 0.0);
        if (air) col = bg * 1.05 + vec3(0.09, 0.08, 0.07) * pat * (0.4 + face);
        if (viaSurface) {
          float up = hC > 0.0 ? 1.0 : -1.0;
          vec3 nS = normalize(uPlane.xyz + vec3(sin(X.x * 6.0 + uTime * 5.0), 0.0, cos(X.z * 7.0 - uTime * 4.3)) * uWave) * up;
          vec3 Vd = normalize(C - X);
          float fr = pow(1.0 - abs(dot(nS, Vd)), 4.0);
          float sp = pow(max(dot(reflect(-Vd, nS), normalize(vec3(-0.35, 1.0, 0.45) * up)), 0.0), 90.0);
          col = col * (up > 0.0 ? 0.8 : 1.25) + vec3(1.0, 0.78, 0.5) * (sp * 1.6 + fr * 0.25);
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const liquid = new THREE.Mesh(new THREE.BufferGeometry(), liquidMat);
  bottle.add(liquid);

  // bubbles that rise after a hard shake
  const NB = 90, bubPos = new Float32Array(NB * 3).fill(-1000);
  const bubs = Array.from({ length: NB }, () => ({ on: false, x: 0, y: 0, z: 0, sp: 0, ph: 0 }));
  const bubbles = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(32, 32, 10, 32, 32, 31);
    g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(.7, 'rgba(255,255,255,.5)'); g.addColorStop(.85, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    x.fillStyle = '#fff'; x.beginPath(); x.arc(24, 22, 6, 0, 7); x.fill();
    const bt = new THREE.CanvasTexture(c); bt.generateMipmaps = false; bt.minFilter = THREE.LinearFilter;
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(bubPos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ map: bt, size: .085, alphaTest: .3, color: 0xb98a5a }));
    pts.frustumCulled = false;
    return pts;
  })();
  bottle.add(bubbles);

  // ---------- glass ----------
  const glass = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0, metalness: 0, transmission: 1, thickness: 1.45, ior: 1.6,
    attenuationColor: new THREE.Color(0xfff1dc), attenuationDistance: 5,
    specularIntensity: 1, specularColor: new THREE.Color(0xffffff),
    clearcoat: 1, clearcoatRoughness: 0, envMapIntensity: 1.5,
    normalMap: fineNormal, normalScale: new THREE.Vector2(.35, .35)
  }));
  bottle.add(glass);

  // ---------- cap ----------
  const CW = 2.36, CH = 0.98, CY = 7.65 + CH / 2, CB = .075;
  const CAP_BOTTOM = 7.65, TH0 = 7.69, PITCH = .088, TURNS = 3, SOCKET = R + .075, SOCKET_TOP = 8.07;
  class Helix extends THREE.Curve {
    constructor(r, y0, turns) { super(); this.r = r; this.y0 = y0; this.turns = turns; }
    getPoint(t, out = new THREE.Vector3()) { const a = t * Math.PI * 2 * this.turns; return out.set(Math.cos(a) * this.r, this.y0 + t * this.turns * PITCH, -Math.sin(a) * this.r); }
  }
  const grain = (() => {
    const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
    const x = c.getContext('2d'), img = x.createImageData(S, S);
    for (let i = 0; i < S * S; i++) { const v = 110 + Math.random() * 90; img.data.set([v, v, v, 255], i * 4); }
    x.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3);
    return t;
  })();
  const CAP = { color: 0x0b0b0b, roughness: .86, metalness: .05, envMapIntensity: .4, bumpMap: grain, bumpScale: .6 };
  const capCore = new THREE.MeshStandardMaterial(CAP);
  const capMask = { value: null }, capHalf = { value: new THREE.Vector2(-1, -1) };
  capCore.onBeforeCompile = sh => {
    sh.uniforms.uMask = capMask; sh.uniforms.uHalf = capHalf; sh.uniforms.uFace = { value: CW / 2 };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLocal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocal = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>',
      '#include <common>\nvarying vec3 vLocal;\nuniform sampler2D uMask;\nuniform vec2 uHalf;\nuniform float uFace;')
      .replace('void main() {', `void main() {
        if (vLocal.y < ${(-CH / 2 + .004).toFixed(4)} && length(vLocal.xz) < ${SOCKET.toFixed(4)}) discard;
        if (uHalf.x > 0.0) {
          vec3 ap = abs(vLocal);
          if (max(ap.x, ap.z) > uFace - 0.003) {
            float s = ap.x > ap.z ? -vLocal.z * sign(vLocal.x) : vLocal.x * sign(vLocal.z);
            vec2 q = vec2(s / (2.0 * uHalf.x) + 0.5, vLocal.y / (2.0 * uHalf.y) + 0.5);
            if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0 && texture2D(uMask, q).r > 0.5) discard;
          }
        }`);
  };
  const capGroup = new THREE.Group();
  bottle.add(capGroup);
  {
    const hs = CW / 2 - CB, cr = .03, sh = new THREE.Shape();
    sh.moveTo(-hs + cr, -hs); sh.lineTo(hs - cr, -hs); sh.absarc(hs - cr, -hs + cr, cr, -Math.PI / 2, 0);
    sh.lineTo(hs, hs - cr); sh.absarc(hs - cr, hs - cr, cr, 0, Math.PI / 2);
    sh.lineTo(-hs + cr, hs); sh.absarc(-hs + cr, hs - cr, cr, Math.PI / 2, Math.PI);
    sh.lineTo(-hs, -hs + cr); sh.absarc(-hs + cr, -hs + cr, cr, Math.PI, Math.PI * 1.5);
    const g = new THREE.ExtrudeGeometry(sh, { depth: CH - 2 * CB, bevelEnabled: true, bevelThickness: CB, bevelSize: CB, bevelSegments: 1, curveSegments: 3 });
    g.rotateX(-Math.PI / 2); g.translate(0, -(CH - 2 * CB) / 2, 0);
    const cap = new THREE.Mesh(g, capCore);
    cap.position.y = CY;
    capGroup.add(cap);
    const inside = new THREE.MeshStandardMaterial({ color: 0x080808, roughness: .45, metalness: .1, side: THREE.DoubleSide });
    const sock = new THREE.Mesh(new THREE.CylinderGeometry(SOCKET, SOCKET, SOCKET_TOP - CAP_BOTTOM, 64, 1, true), inside);
    sock.position.y = (SOCKET_TOP + CAP_BOTTOM) / 2; capGroup.add(sock);
    const roof = new THREE.Mesh(new THREE.CircleGeometry(SOCKET, 64), inside);
    roof.rotation.x = Math.PI / 2; roof.position.y = SOCKET_TOP; capGroup.add(roof);
    capGroup.add(new THREE.Mesh(new THREE.TubeGeometry(new Helix(R + .062, TH0 + PITCH / 2, TURNS - .3), 240, .019, 8, false), inside));
    const seal = new THREE.Mesh(new THREE.TorusGeometry(R, .03, 10, 64), new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: .35 }));
    seal.rotation.x = Math.PI / 2; seal.position.y = SOCKET_TOP - .03; capGroup.add(seal);
  }
  // the bottle's mouth
  {
    const top = TH0 + TURNS * PITCH;
    const prof = [[R + .006, 6.98], [R + .006, 7.555], [R + .06, 7.56], [R + .075, 7.59], [R + .07, 7.625], [R + .03, 7.637], [R + .012, 7.646],
      [R + .012, top + .01], [R + .04, top + .02], [R + .046, top + .045], [R + .028, top + .07], [R - .02, top + .078],
      [R - .085, top + .072], [R - .1, top + .04], [R - .1, 6.95]].map(([r, y]) => new THREE.Vector2(r, y));
    bottle.add(new THREE.Mesh(new THREE.LatheGeometry(prof, 96), glass.material));
    bottle.add(new THREE.Mesh(new THREE.TubeGeometry(new Helix(R + .02, TH0, TURNS), 360, .03, 12, false), glass.material));
    const bore = new THREE.Mesh(new THREE.CylinderGeometry(R - .105, R - .105, top - 6.9, 48, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x120804, transparent: true, opacity: .7, side: THREE.BackSide, depthWrite: false }));
    bore.position.y = (top + 6.9) / 2; bore.renderOrder = 1; bottle.add(bore);
  }

  // ---------- artwork (loaded from assets/textures, with progress) ----------
  const loader = new THREE.TextureLoader();
  let loaded = 0; const TOTAL = 12;
  const tick = v => { loaded++; onProgress(loaded / (TOTAL + 1)); return v; };
  // Chromium decodes the big label images off the main thread (ImageBitmap); the options give exactly
  // the pixels the <img> path uploads (flipped, not premultiplied, no colour conversion).
  // Safari keeps the classic <img> path.
  const ua = navigator.userAgent;
  const useBitmap = typeof createImageBitmap === 'function' && /Chrome\/|Chromium\//.test(ua) && !/CriOS/.test(ua);
  const bitmapTex = url => fetch(TEX + url).then(r => { if (!r.ok) throw new Error(url); return r.blob(); })
    .then(b => createImageBitmap(b, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }))
    .then(bmp => { const t = new THREE.Texture(bmp); t.flipY = false; t.needsUpdate = true; return t; });
  const imgTex = url => new Promise((ok, no) => loader.load(TEX + url, ok, undefined, no));
  const tex = (url, srgb = true) => (useBitmap ? bitmapTex(url).catch(() => imgTex(url)) : imgTex(url)).then(t => {
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  }).then(tick);
  // hand the browser back control between the big steps, so the page never freezes for long
  const nextTask = () => new Promise(ok => setTimeout(ok, 0));
  const image = url => new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = TEX + url; }).then(tick);
  const pixels = url => image(url).then(im => {
    const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
    const x = c.getContext('2d'); x.drawImage(im, 0, 0);
    return { w: im.width, h: im.height, d: x.getImageData(0, 0, im.width, im.height).data };
  });
  function tinted(img, w, h, fill) {
    const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h);
    const x = c.getContext('2d'); x.drawImage(img, 0, 0, c.width, c.height);
    x.globalCompositeOperation = 'source-in'; x.fillStyle = typeof fill === 'function' ? fill(x, c.height) : fill; x.fillRect(0, 0, c.width, c.height);
    return c;
  }
  const goldGrad = (x, h) => {
    const g = x.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#8d6a2a'); g.addColorStop(.2, '#e3c07a'); g.addColorStop(.5, '#f3d999'); g.addColorStop(.8, '#c39a4c'); g.addColorStop(1, '#7c5a20');
    return g;
  };
  const BLUE = '#1d5fae';
  const GOLD_MR = 'rgb(0,125,130)', BLUE_MR = 'rgb(0,130,15)', LOGO_MR = 'rgb(0,100,175)';
  function layers(w, h, draw) {
    const out = ['color', 'mr', 'h'].map(kind => {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      draw(c.getContext('2d'), kind); return c;
    });
    const [col, mr, hgt] = out.map(c => { const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t; });
    col.colorSpace = THREE.SRGBColorSpace;
    return { map: col, roughnessMap: mr, metalnessMap: mr, bumpMap: hgt };
  }
  function neckBand(word) {
    const H = 300, W = 2048, x0 = W / 2, th = 64, tw = th * word.width / word.height;
    return layers(W, H, (x, kind) => {
      const pick = (c, mr, h) => kind === 'color' ? c : kind === 'mr' ? mr : h;
      x.fillStyle = pick(goldGrad(x, H), GOLD_MR, '#404040'); x.fillRect(0, 0, W, H);
      x.fillStyle = pick(BLUE, BLUE_MR, '#5a5a5a');
      x.fillRect(0, 40, W, 9); x.fillRect(0, H - 49, W, 9);
      const ink = tinted(word, tw, th, pick(BLUE, BLUE_MR, '#6a6a6a'));
      for (const cx of [x0 - 512, x0 + 512]) x.drawImage(ink, cx - tw / 2, H / 2 - th / 2);
    });
  }
  function medallion(icon) {
    const S = 512, m = S / 2, iw = 226, ih = iw * icon.height / icon.width;
    return layers(S, S, (x, kind) => {
      const pick = (c, mr, h) => kind === 'color' ? c : kind === 'mr' ? mr : h;
      const disc = (r, f) => { x.beginPath(); x.arc(m, m, r, 0, Math.PI * 2); x.fillStyle = f; x.fill(); };
      disc(250, pick('#6e5020', GOLD_MR, '#303030')); disc(244, pick(goldGrad(x, S), GOLD_MR, '#5c5c5c'));
      disc(214, pick(BLUE, BLUE_MR, '#3a3a3a')); disc(205, pick(goldGrad(x, S), GOLD_MR, '#505050'));
      disc(188, pick(BLUE, BLUE_MR, '#383838'));
      x.lineWidth = 6; x.strokeStyle = pick(goldGrad(x, S), GOLD_MR, '#5a5a5a'); x.beginPath(); x.arc(m, m, 164, 0, Math.PI * 2); x.stroke();
      x.drawImage(tinted(icon, iw, ih, pick(goldGrad, LOGO_MR, '#ffffff')), m - iw / 2, m - ih / 2);
      if (kind === 'h') { x.filter = 'blur(1.5px)'; x.drawImage(x.canvas, 0, 0); x.filter = 'none'; }
    });
  }

  // ---------- white highlight for the dots ----------
  // When a dot is open, the ink inside its boxes (text, drawings) glows white and the rest of the label dims a bit.
  const IMG_W = 1536, IMG_H = 2048;
  const mkHL = () => ({ amt: { value: 0 }, rects: { value: Array.from({ length: 4 }, () => new THREE.Vector4(-1, -1, -1, -1)) } });
  const HL = { front: mkHL(), back: mkHL(), band: mkHL(), cap: mkHL() };
  HL.band.rects.value[0].set(0, 0, 1, 1);
  let medalMat = null, goldMat = null;
  function patchHighlight(mat, hl) {
    mat.onBeforeCompile = sh => {
      sh.uniforms.uHi = hl.amt; sh.uniforms.uHiR = hl.rects;
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uHi;\nuniform vec4 uHiR[4];')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (uHi > 0.001) {
          float inR = 0.0;
          for (int i = 0; i < 4; i++) {
            vec4 r = uHiR[i];
            vec2 q = smoothstep(r.xy - 0.004, r.xy + 0.004, vMapUv) * (1.0 - smoothstep(r.zw - 0.004, r.zw + 0.004, vMapUv));
            inR = max(inR, q.x * q.y);
          }
          // "ink" = anything darker or greyer than the gold paper (letters, lines, the silver katanas)
          vec3 c = diffuseColor.rgb;
          float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
          float mx = max(c.r, max(c.g, c.b));
          float sat = (mx - min(c.r, min(c.g, c.b))) / max(mx, 1e-3);
          float ink = max(smoothstep(0.30, 0.12, lum), smoothstep(0.45, 0.2, sat));
          float k = inR * ink * uHi;
          diffuseColor.rgb *= 1.0 - 0.45 * uHi * (1.0 - k);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.0), k);
          totalEmissiveRadiance += vec3(1.0) * k * 1.7;
        }`);
    };
    mat.needsUpdate = true;
  }

  const ready = Promise.all([
    tex('label-front.jpg'), tex('cap-mask.webp', false), pixels('cap-height.webp'), pixels('cap-crest.webp'),
    image('exepublisher-word.webp'), image('exepublisher-icon.webp'), tex('label-front-mr.webp', false), tex('label-front-height.webp', false),
    tex('label-back.jpg'), tex('label-back-mr.webp', false), tex('label-back-height.webp', false),
    heavy.then(tick)
  ]).then(async ([labelTex, maskTex, wordH, crest, exeWord, exeIcon, labelMR, labelH, backTex, backMR, backH, built]) => {
    // the worker's results go into the meshes and textures that are already in the scene
    glass.geometry = toGeometry(built.glass);
    liquid.geometry = toGeometry(built.liquid);
    caustic.image.data.set(built.caustic); caustic.needsUpdate = true;
    const fc = fineNormal.image; fc.getContext('2d').putImageData(new ImageData(built.fineNormal, 256, 256), 0, 0);
    fineNormal.needsUpdate = true;

    const rc = document.createElement('canvas'); rc.width = 274; rc.height = 365;
    const rx = rc.getContext('2d'); rx.fillStyle = '#000'; rx.fillRect(0, 0, 274, 365);
    rx.fillStyle = '#fff'; rx.beginPath(); rx.roundRect ? rx.roundRect(1, 1, 272, 363, 6) : rx.rect(1, 1, 272, 363); rx.fill();
    const lg = new THREE.PlaneGeometry(LW, LH, 96, 2), lp = lg.attributes.position;
    for (let i = 0; i < lp.count; i++) lp.setZ(i, faceZ(lp.getX(i)) - RECESS + .003);
    lg.computeVertexNormals();
    const label = new THREE.Mesh(lg, new THREE.MeshPhysicalMaterial({
      map: labelTex, color: 0xfff6e6,
      roughness: 1, metalness: 1, roughnessMap: labelMR, metalnessMap: labelMR,
      bumpMap: labelH, bumpScale: 2.2,
      alphaMap: new THREE.CanvasTexture(rc), alphaTest: .5,
      clearcoat: .35, clearcoatRoughness: .18, specularIntensity: 1, envMapIntensity: 1.55
    }));
    label.position.y = LY;
    bottle.add(label);
    const backLabel = new THREE.Mesh(lg, label.material.clone());
    Object.assign(backLabel.material, { map: backTex, roughnessMap: backMR, metalnessMap: backMR, bumpMap: backH });
    backLabel.position.y = LY; backLabel.rotation.y = Math.PI;
    bottle.add(backLabel);
    patchHighlight(label.material, HL.front);
    patchHighlight(backLabel.material, HL.back);

    await nextTask();
    const band = new THREE.Mesh(new THREE.CylinderGeometry(R + .008, R + .008, .57, 160, 1, true),
      new THREE.MeshPhysicalMaterial({ ...neckBand(exeWord), metalness: 1, roughness: 1, bumpScale: 1.5, clearcoat: .12, clearcoatRoughness: .35, envMapIntensity: 1 }));
    band.position.y = 6.895; band.rotation.y = Math.PI;
    bottle.add(band);
    const md = .66, th = md / (R + .014);
    const medal = new THREE.Mesh(new THREE.CylinderGeometry(R + .014, R + .014, md, 48, 1, true, -th / 2, th),
      new THREE.MeshPhysicalMaterial({ ...medallion(exeIcon), alphaTest: .5, metalness: 1, roughness: 1, bumpScale: 4, clearcoat: .15, clearcoatRoughness: .3, envMapIntensity: 1 }));
    medal.position.y = 6.895;
    bottle.add(medal);
    patchHighlight(band.material, HL.band);
    medalMat = medal.material; medalMat.emissive.set(0xffffff); medalMat.emissiveIntensity = 0;

    await nextTask();
    // engraved wordmark on all four cap faces
    const fw = CW * .86, fh = fw * wordH.h / wordH.w;
    capMask.value = maskTex; capHalf.value.set(fw / 2, fh / 2);
    const g = new THREE.PlaneGeometry(fw, fh, 360, Math.round(360 * fh / fw));
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const px = Math.min(wordH.w - 1, Math.round(uv.getX(i) * (wordH.w - 1)));
      const py = Math.min(wordH.h - 1, Math.round((1 - uv.getY(i)) * (wordH.h - 1)));
      p.setZ(i, -.028 * smoothstep(wordH.d[(py * wordH.w + px) * 4] / 255, .2, .75));
    }
    g.computeVertexNormals();
    const goldFill = new THREE.MeshStandardMaterial({ color: 0xd9a64a, metalness: 1, roughness: .32, envMapIntensity: 1.3, emissive: 0xffffff, emissiveIntensity: 0 });
    goldMat = goldFill;
    [0, Math.PI / 2, Math.PI, -Math.PI / 2].forEach(r => {
      const f = new THREE.Mesh(g, goldFill);
      f.position.set(Math.sin(r) * (CW / 2 - .0008), CY, Math.cos(r) * (CW / 2 - .0008));
      f.rotation.y = r;
      capGroup.add(f);
    });
    await nextTask();
    // crest pressed into the top of the cap
    const S = 512, cc = document.createElement('canvas'); cc.width = cc.height = S;
    const cx = cc.getContext('2d'), out = cx.createImageData(S, S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const sx = Math.floor(x / S * crest.w), sy = Math.floor(y / S * crest.h);
      const v = crest.d[(sy * crest.w + sx) * 4] * .8 + 40 + Math.random() * 55;
      out.data.set([v, v, v, 255], (y * S + x) * 4);
    }
    cx.putImageData(out, 0, 0);
    const topM = new THREE.Mesh(new THREE.PlaneGeometry(CW - 2 * CB, CW - 2 * CB),
      new THREE.MeshStandardMaterial({ ...CAP, bumpMap: new THREE.CanvasTexture(cc), bumpScale: 4 }));
    topM.rotation.x = -Math.PI / 2; topM.position.y = CY + CH / 2 + .0015;
    capGroup.add(topM);

    // compile every shader now, so the first frames don't stutter
    await nextTask();
    buildEnvironment();
    // the GPU compiles the shaders in parallel (KHR_parallel_shader_compile) instead of blocking the page
    await nextTask();
    await renderer.compileAsync(scene, camera);
    // upload the artwork one texture at a time, before the splash lifts
    const textures = new Set();
    scene.traverse(o => {
      for (const m of [o.material].flat()) if (m) for (const v of Object.values(m)) if (v?.isTexture) textures.add(v);
    });
    for (const t of textures) { renderer.initTexture(t); await nextTask(); }
    drawing = true;
    onProgress(1);
  });

  // ---------- "PRICELESS": drawn inside the 3D scene so it sits BEHIND the bottle ----------
  // app.js tells us where the (invisible) HTML heading is; we put the 3D word exactly there.
  const TITLE_Z = -6;
  // transparent + depth-tested: drawn after the glass, so wherever the bottle is in front, it hides the word
  const titleMat = new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, depthWrite: false, opacity: 0 });
  const titleMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), titleMat);
  titleMesh.visible = false; titleMesh.position.z = TITLE_Z;
  scene.add(titleMesh);
  let titleRect = null, titleAspect = 1, titleAlpha = 0;
  function drawTitle(text) {
    const px = 256, font = `800 ${px}px -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, sans-serif`;
    const c = document.createElement('canvas'), x = c.getContext('2d');
    x.font = font; x.letterSpacing = `${-.02 * px}px`;
    const m = x.measureText(text), pad = 6;
    c.width = Math.ceil(m.width) + pad * 2; c.height = Math.ceil(px * .78) + pad * 2; // cap height of the font
    x.font = font; x.letterSpacing = `${-.02 * px}px`; x.fillStyle = '#fff'; x.textBaseline = 'alphabetic';
    x.fillText(text, pad, pad + px * .74);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    titleMat.map = t; titleMat.needsUpdate = true;
    titleAspect = c.height / c.width;
  }
  drawTitle('PRICELESS');
  function placeTitle(dt) {
    titleAlpha = damp(titleAlpha, pose === POSES.buy && titleRect ? 1 : 0, pose === POSES.buy ? 4 : 10, dt);
    titleMat.opacity = titleAlpha;
    titleMesh.visible = titleAlpha > .01;
    if (!titleRect || !titleMesh.visible) return;
    const k = 2 * (CAM_Z - TITLE_Z) * Math.tan(FOV * Math.PI / 360) / innerHeight; // world units per CSS pixel at that depth
    const w = titleRect.w * k;
    titleMesh.scale.set(w, w * titleAspect, 1);
    titleMesh.position.x = (titleRect.x + titleRect.w / 2 - innerWidth / 2) * k + (1 - titleAlpha) * .8;
    titleMesh.position.y = -(titleRect.y + titleRect.h / 2 - innerHeight / 2) * k;
  }

  // ---------- layout ----------
  let H = 1, W = 1, PW = 1; // visible height / width at the bottle, and the "phone column" width
  function resize() {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = FOV;
    camera.updateProjectionMatrix();
    H = 2 * CAM_Z * Math.tan(FOV * Math.PI / 360); W = H * camera.aspect; PW = Math.min(W, H * .56);
    const bh = 2 * 90 * Math.tan(FOV * Math.PI / 360);
    backdrop.scale.set(bh * Math.max(camera.aspect, .3), bh, 1);
    liquidUniforms.uFix.value = 1;
  }
  addEventListener('resize', resize); resize();

  // ---------- motion state ----------
  let pose = POSES.splash;
  const cur = { x: 0, y: -H, s: 1, rx: pose.rx, rz: pose.rz };
  let yaw = pose.yaw, yawVel = 0, dragging = false, lastDrag = -10;
  let scrollShift = 0;                   // home > reviews scroll parallax (0..1)
  const tilt = { x: 0, y: 0, tx: 0, ty: 0 }; // phone tilt, -1..1
  let focusIdx = -1, focusStart = 0;
  const camPos = new THREE.Vector3(0, 0, CAM_Z), camLook = new THREE.Vector3();
  const goalPos = new THREE.Vector3(), goalLook = new THREE.Vector3();

  const wrapNear = (a, ref) => a + Math.round((ref - a) / (Math.PI * 2)) * Math.PI * 2;

  // ---------- cap: tap to unscrew and lift it ----------
  // home: tap to unscrew and set it aside. Cap dot ('show'): unscrew, lift straight up, drag to spin it 360°.
  let capT = 0, capGoal = 0, capStyle = 'home';
  let capSpin = 0, capSpinVel = 0, capDragging = false;
  const smoother = t => t * t * t * (t * (t * 6 - 15) + 10);
  const LIFT = TURNS * PITCH, SHOW_LIFT = .38;
  function placeCap() {
    if (capStyle === 'show') {
      const u = smoother(Math.min(capT / .7, 1)), q = smoother(Math.max(0, (capT - .7) / .3));
      capGroup.rotation.set(0, u * TURNS * Math.PI * 2 + capSpin, 0);
      capGroup.position.set(0, u * LIFT + q * SHOW_LIFT, 0);
      return;
    }
    const u = smoother(Math.min(capT / .6, 1));
    const q = smoother(Math.max(0, (capT - .6) / .4));
    capGroup.rotation.set(0, u * TURNS * Math.PI * 2, q * .22);
    capGroup.position.set(q * .5, u * LIFT + q * 1.5, 0);
  }
  const capFocused = () => focusIdx >= 0 && HOTSPOTS[focusIdx].id === 'cap';

  // ---------- sloshing ----------
  const slosh = { tx: 0, tz: 0, vx: 0, vz: 0, wAz: 0, wPol: 0, aAz: 0, aPol: 0, az: null, pol: 0, e: 0 };
  const flow = liquidUniforms.uFlow.value, plane = liquidUniforms.uPlane.value;
  const upL = new THREE.Vector3(), qInv = new THREE.Quaternion(), nS = new THREE.Vector3();
  function updateSlosh(dt, t) {
    const az = -yaw - pivot.rotation.y, pol = pivot.rotation.x;
    if (slosh.az === null) { slosh.az = az; slosh.pol = pol; }
    const wAz = (az - slosh.az) / dt, wPol = (pol - slosh.pol) / dt;
    slosh.aAz += ((wAz - slosh.wAz) / dt - slosh.aAz) * .25;
    slosh.aPol += ((wPol - slosh.wPol) / dt - slosh.aPol) * .25;
    slosh.az = az; slosh.pol = pol; slosh.wAz = wAz; slosh.wPol = wPol;
    const mag = Math.hypot(slosh.aAz, slosh.aPol), A0 = 9;
    const k = mag > A0 ? Math.min(1, (mag - A0) / mag) : 0;
    const fx = -Math.sin(az), fz = -Math.cos(az), rx = Math.cos(az), rz = -Math.sin(az);
    const dA = THREE.MathUtils.clamp(-slosh.aAz * k * .3, -14, 14), dP = THREE.MathUtils.clamp(slosh.aPol * k * .3, -14, 14);
    const dx = rx * dA + fx * dP, dz = rz * dA + fz * dP;
    slosh.vx += (dx - 26 * slosh.tx - 2 * slosh.vx) * dt; slosh.vz += (dz - 26 * slosh.tz - 2 * slosh.vz) * dt;
    slosh.tx = THREE.MathUtils.clamp(slosh.tx + slosh.vx * dt, -.7, .7);
    slosh.tz = THREE.MathUtils.clamp(slosh.tz + slosh.vz * dt, -.7, .7);
    slosh.e = Math.min(1.5, slosh.e * Math.exp(-dt * 1.1) + k * mag * dt * .012);
    // gravity always points down the screen, so a leaning bottle has a level surface
    bottle.getWorldQuaternion(qInv).invert();
    upL.set(0, 1, 0).applyQuaternion(qInv);
    nS.set(upL.x - Math.tan(slosh.tx) * upL.y, upL.y, upL.z - Math.tan(slosh.tz) * upL.y).normalize();
    plane.set(nS.x, nS.y, nS.z, nS.y * FILL);
    flow.x += slosh.vx * dt * 2.2; flow.z += slosh.vz * dt * 2.2; flow.y += slosh.e * dt * .6;
    liquidUniforms.uWave.value = Math.min(.4, slosh.e * .5 + Math.hypot(slosh.vx, slosh.vz) * .15);
    liquidUniforms.uTime.value = t;
    let spawn = slosh.e > .15 ? slosh.e * 30 * dt : 0;
    for (const b of bubs) {
      if (!b.on) {
        if (spawn-- > Math.random()) Object.assign(b, { on: true, x: (Math.random() * 2 - 1) * 1.75, z: (Math.random() * 2 - 1) * .62, y: .6 + Math.random() * 4.2, sp: .45 + Math.random() * .7, ph: Math.random() * 6 });
        continue;
      }
      b.y += b.sp * dt; b.x += (Math.sin(t * 3 + b.ph) * .08 + slosh.vx * .4) * dt; b.z += (slosh.vz * .4) * dt;
      const [a, bb, n] = profAt(b.y);
      const surf = (plane.w - nS.x * b.x - nS.z * b.z) / nS.y;
      if (b.y > surf - .04 || Math.abs(b.x / (a - .05)) ** n + Math.abs(b.z / (bb - .05)) ** n > 1) b.on = false;
    }
    bubs.forEach((b, i) => { bubPos[i * 3] = b.on ? b.x : 0; bubPos[i * 3 + 1] = b.on ? b.y : -1000; bubPos[i * 3 + 2] = b.on ? b.z : 0; });
    bubbles.geometry.attributes.position.needsUpdate = true;
  }

  // ---------- hotspots: 3D points projected to screen pixels ----------
  const hsLocal = HOTSPOTS.map(h => ({ p: new THREE.Vector3(...h.p), n: new THREE.Vector3(...h.n) }));
  const hsScreen = HOTSPOTS.map(() => ({ x: 0, y: 0, visible: false }));
  // what the camera frames for each dot: the centre and size of its highlight boxes
  const focusInfo = HOTSPOTS.map(h => {
    const hi = h.hi || {};
    if (hi.r) {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const r of hi.r) { x0 = Math.min(x0, r[0]); y0 = Math.min(y0, r[1]); x1 = Math.max(x1, r[2]); y1 = Math.max(y1, r[3]); }
      const s = hi.part === 'back' ? -1 : 1;           // the back label is turned around
      const x = ((x0 + x1) / 2 / IMG_W - .5) * LW * s, y = LY + (.5 - (y0 + y1) / 2 / IMG_H) * LH;
      return { c: new THREE.Vector3(x, y, faceZ(x) * s), n: new THREE.Vector3(0, 0, s),
        w: Math.max(1.3, (x1 - x0) / IMG_W * LW), h: Math.max(.45, (y1 - y0) / IMG_H * LH) };
    }
    return { c: new THREE.Vector3(...(hi.c || h.p)), n: new THREE.Vector3(...h.n), w: hi.w || 2, h: hi.h || 1 };
  });
  let areaTop = .6; // how much of the screen (from the top) is free above the info card
  const tmpV = new THREE.Vector3(), tmpN = new THREE.Vector3(), tmpD = new THREE.Vector3(), nMat = new THREE.Matrix3();
  function toWorld(i, outP, outN) {
    outP.copy(hsLocal[i].p); bottle.localToWorld(outP);
    nMat.getNormalMatrix(bottle.matrixWorld); outN.copy(hsLocal[i].n).applyMatrix3(nMat).normalize();
  }
  function projectHotspots() {
    for (let i = 0; i < hsLocal.length; i++) {
      toWorld(i, tmpV, tmpN);
      const facing = tmpN.dot(tmpD.copy(camera.position).sub(tmpV).normalize());
      tmpV.project(camera);
      hsScreen[i].x = (tmpV.x * .5 + .5) * innerWidth;
      hsScreen[i].y = (-tmpV.y * .5 + .5) * innerHeight;
      hsScreen[i].visible = facing > .15;
    }
  }

  // ---------- main loop ----------
  const clock = new THREE.Clock();
  const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
  const focusP = new THREE.Vector3(), focusN = new THREE.Vector3(), upW = new THREE.Vector3(), qTmp = new THREE.Quaternion();
  const goalUp = new THREE.Vector3(0, 1, 0), camUp = new THREE.Vector3(0, 1, 0);
  let onFrame = () => {};
  // nothing is drawn while the bottle is still being put together under the splash:
  // a frame would force the GPU to finish compiling the shaders right away and freeze the page
  let drawing = false;
  ready.catch(() => { drawing = true; });

  renderer.setAnimationLoop(() => {
    const raw = clock.getDelta(), dt = Math.min(raw, 1 / 30) || 1 / 60, t = clock.elapsedTime;

    // gentle float, plus the phone's tilt
    tilt.x = damp(tilt.x, tilt.tx, 6, dt); tilt.y = damp(tilt.y, tilt.ty, 6, dt);
    const bob = Math.sin(t * .9) * .012 * H;
    const py = pose.y + (pose === POSES.home || pose === POSES.reviews ? scrollShift * .3 : 0);
    const k = 3.2;
    cur.x = damp(cur.x, pose.x * PW, k, dt);
    cur.y = damp(cur.y, py * H, k, dt);
    cur.s = damp(cur.s, pose.h * H / BOTTLE_H, k, dt);
    cur.rx = damp(cur.rx, pose.rx, k, dt);
    cur.rz = damp(cur.rz, pose.rz, k, dt);
    pivot.position.set(cur.x + tilt.y * .02 * H, cur.y + bob - tilt.x * .015 * H, 0);
    pivot.scale.setScalar(cur.s);
    pivot.rotation.set(cur.rx + tilt.x * .22 + Math.sin(t * .7) * .02, tilt.y * .3, cur.rz + Math.sin(t * .5) * .015);

    // turning
    if (!dragging) {
      if (focusIdx >= 0) {
        const goal = wrapNear(HOTSPOTS[focusIdx].n[2] < 0 ? Math.PI : 0, yaw);
        yawVel = 0; yaw = damp(yaw, goal, 3, dt);
      } else if (pose.spin && t - lastDrag > 2.5) {
        yawVel = damp(yawVel, .32, 1.2, dt); yaw += yawVel * dt;
      } else {
        yaw += yawVel * dt; yawVel *= Math.exp(-dt * 2.2);
        if (!pose.spin && Math.abs(yawVel) < .4 && t - lastDrag > 4) yaw = damp(yaw, wrapNear(pose.yaw, yaw), 1.6, dt);
      }
    }
    spinner.rotation.y = yaw;

    // cap: show style is quick (≈1 s off, ≈0.7 s back on); the spin settles square to the bottle before screwing back
    if (capStyle === 'show') {
      if (!capDragging) {
        if (capGoal && capFocused()) { capSpin += capSpinVel * dt; capSpinVel *= Math.exp(-dt * 2.4); }
        else { capSpinVel = 0; capSpin = damp(capSpin, Math.round(capSpin / (Math.PI / 2)) * Math.PI / 2, 9, dt); }
      }
    }
    if (capT !== capGoal || capStyle === 'show') {
      const dur = capStyle !== 'show' ? 2.8 : capGoal ? 1.05 : .7;
      const step = Math.min(raw, .1) / dur;
      capT = capGoal > capT ? Math.min(capGoal, capT + step) : Math.max(capGoal, capT - step);
      placeCap();
      if (capStyle === 'show' && capT === 0 && !capGoal) { capStyle = 'home'; capSpin = 0; placeCap(); }
    }
    scene.updateMatrixWorld();
    updateSlosh(dt, t);

    // camera: normally fixed; when a dot is open it faces that spot straight on,
    // turns with the bottle so the label reads upright, and fits it into the space above the card
    if (focusIdx >= 0) {
      const f = focusInfo[focusIdx];
      focusP.copy(f.c);
      let fh = f.h;
      if (capFocused()) { const py = capGroup.position.y; focusP.y += py * .55; fh += py * 1.1; } // keep the lifted cap + the neck below it in frame
      bottle.localToWorld(focusP);
      nMat.getNormalMatrix(bottle.matrixWorld); focusN.copy(f.n).applyMatrix3(nMat).normalize();
      upW.set(0, 1, 0).applyQuaternion(bottle.getWorldQuaternion(qTmp));
      const tanH = Math.tan(FOV * Math.PI / 360), avail = Math.max(.3, areaTop - .05);
      const d = Math.max(f.w * 1.2 / (2 * tanH * camera.aspect), fh * 1.35 / (2 * tanH * avail)) * cur.s;
      const lift = (.5 - areaTop / 2) * 2 * d * tanH;  // move the spot up, into the middle of the free area
      goalLook.copy(focusP).addScaledVector(upW, -lift);
      goalPos.copy(goalLook).addScaledVector(focusN, d);
      goalUp.copy(upW);
    } else {
      goalPos.set(0, 0, CAM_Z); goalLook.set(0, 0, 0); goalUp.set(0, 1, 0);
    }
    const kc = focusIdx >= 0 ? 2.6 : 3.2;
    camPos.set(damp(camPos.x, goalPos.x, kc, dt), damp(camPos.y, goalPos.y, kc, dt), damp(camPos.z, goalPos.z, kc, dt));
    camLook.set(damp(camLook.x, goalLook.x, kc, dt), damp(camLook.y, goalLook.y, kc, dt), damp(camLook.z, goalLook.z, kc, dt));
    camUp.set(damp(camUp.x, goalUp.x, kc, dt), damp(camUp.y, goalUp.y, kc, dt), damp(camUp.z, goalUp.z, kc, dt)).normalize();
    camera.up.copy(camUp);
    camera.position.copy(camPos); camera.lookAt(camLook);
    camera.updateMatrixWorld();

    // white highlight: fades in on the part this dot is about, holds, then fades out again
    const HOLD = 3; // seconds (from the tap) the white stays before fading out
    const part = focusIdx >= 0 && t - focusStart < HOLD ? HOTSPOTS[focusIdx].hi?.part : null;
    for (const key in HL) HL[key].amt.value = damp(HL[key].amt.value, key === part ? 1 : 0, key === part ? 2.4 : 1.8, dt);
    if (medalMat) medalMat.emissiveIntensity = HL.band.amt.value * .2;
    if (goldMat) goldMat.emissiveIntensity = HL.cap.amt.value * 1.4;

    placeTitle(dt);
    // the dots only exist on the Bottle page
    if (pose === POSES.bottle) { projectHotspots(); onFrame(hsScreen); }
    if (drawing) renderer.render(scene, camera);
  });

  // ---------- public controls used by app.js ----------
  const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
  return {
    ready,
    setPose(name) { pose = POSES[name] || POSES.home; if (!pose.spin) yawVel *= .3; },
    setScroll(v) { scrollShift = v; },
    setTitleRect(r) { titleRect = r && r.w > 0 ? r : null; },
    setTilt(x, y) { tilt.tx = THREE.MathUtils.clamp(x, -1, 1); tilt.ty = THREE.MathUtils.clamp(y, -1, 1); },
    // on the cap dot, dragging spins the lifted cap instead of the bottle
    dragStart() { if (capFocused()) { capDragging = true; capSpinVel = 0; } else { dragging = true; yawVel = 0; } },
    dragMove(dxPixels, dtSec) {
      const d = dxPixels / innerWidth * Math.PI * 1.6;
      if (capDragging) { capSpin += d * 1.4; capSpinVel = dtSec > 0 ? d * 1.4 / dtSec : 0; return; }
      yaw += d; yawVel = dtSec > 0 ? d / dtSec : 0; lastDrag = clock.elapsedTime;
    },
    dragEnd() {
      if (capDragging) { capDragging = false; capSpinVel = THREE.MathUtils.clamp(capSpinVel, -12, 12); return; }
      dragging = false; yawVel = THREE.MathUtils.clamp(yawVel, -9, 9); lastDrag = clock.elapsedTime;
    },
    hitCap(clientX, clientY) {
      ptr.set(clientX / innerWidth * 2 - 1, -clientY / innerHeight * 2 + 1);
      ray.setFromCamera(ptr, camera);
      return ray.intersectObject(capGroup, true).length > 0;
    },
    toggleCap() { if (capStyle === 'show') return false; capGoal = capGoal ? 0 : 1; return !!capGoal; },
    closeCap() { capGoal = 0; },
    focus(i) {
      focusIdx = i; focusStart = clock.elapsedTime; capDragging = false;
      if (capFocused()) {
        if (capStyle !== 'show') { capStyle = 'show'; capT = Math.min(capT, .7); } // (from home's set-aside pose: drop straight onto the neck)
        capGoal = 1;
      } else if (capStyle === 'show') capGoal = 0; // another dot / closed: screw it back on

      const hi = i >= 0 ? HOTSPOTS[i].hi : null;
      if (hi?.r && HL[hi.part]) HL[hi.part].rects.value.forEach((v, k) => {
        const r = hi.r[k]; // pixels on the label image → 0..1 texture coordinates
        r ? v.set(r[0] / IMG_W, 1 - r[3] / IMG_H, r[2] / IMG_W, 1 - r[1] / IMG_H) : v.set(-1, -1, -1, -1);
      });
    },
    setFocusArea(fracFromTop) { areaTop = fracFromTop; },
    onFrame(fn) { onFrame = fn; }
  };
}
