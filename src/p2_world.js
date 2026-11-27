'use strict';
/* =====================================================================
   3. 渲染基础 / 4. 程序化场景搭建
   ===================================================================== */

/* --------------------------- 3. 渲染基础 --------------------------- */
const canvas = $('#gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.42;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.autoClear = false;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x0a1620, 0.0078);
const camera = new THREE.PerspectiveCamera(76, window.innerWidth / window.innerHeight, 0.06, 700);
camera.rotation.order = 'YXZ';

const pmrem = new THREE.PMREMGenerator(renderer);
const envSrc = texEnv();
scene.environment = pmrem.fromEquirectangular(envSrc).texture;
envSrc.dispose();
pmrem.dispose();

const World = {
  colliders: [],
  relays: [],
  pickups: [],
  bounds: { minX: -76, maxX: 76, minZ: -92, maxZ: 90 },
};

function addSolid(x, y, z, w, h, d) {
  const b = { x0: x - w / 2, y0: y, z0: z - d / 2, x1: x + w / 2, y1: y + h, z1: z + d / 2 };
  World.colliders.push(b);
  return b;
}
function resolveCircle(px, pz, r, y0, y1) {
  let x = px, z = pz;
  const cs = World.colliders;
  for (let i = 0; i < cs.length; i++) {
    const b = cs[i];
    if (y1 <= b.y0 || y0 >= b.y1) continue;
    /* 台阶容差：顶面只比脚高出一点点时不做水平阻挡，交给支撑面吸附 */
    if (b.y1 - y0 < 0.35) continue;
    const cx = clamp(x, b.x0, b.x1), cz = clamp(z, b.z0, b.z1);
    const dx = x - cx, dz = z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 < r * r) {
      if (d2 > 1e-7) {
        const d = Math.sqrt(d2), push = (r - d) / d;
        x += dx * push; z += dz * push;
      } else {
        const l = x - b.x0, rr = b.x1 - x, t = z - b.z0, bb = b.z1 - z;
        const m = Math.min(l, rr, t, bb);
        if (m === l) x = b.x0 - r; else if (m === rr) x = b.x1 + r;
        else if (m === t) z = b.z0 - r; else z = b.z1 + r;
      }
    }
  }
  return [x, z];
}
function segAABB(ax, ay, az, bx, by, bz, b) {
  let tmin = 0, tmax = 1;
  const o = [ax, ay, az], d = [bx - ax, by - ay, bz - az];
  const mn = [b.x0, b.y0, b.z0], mx = [b.x1, b.y1, b.z1];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) { if (o[i] < mn[i] || o[i] > mx[i]) return false; }
    else {
      let t1 = (mn[i] - o[i]) / d[i], t2 = (mx[i] - o[i]) / d[i];
      if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return false;
    }
  }
  return true;
}
function losBlocked(ax, ay, az, bx, by, bz) {
  const cs = World.colliders;
  for (let i = 0; i < cs.length; i++) if (segAABB(ax, ay, az, bx, by, bz, cs[i])) return true;
  return false;
}
/* 射线打世界，返回最近距离（无遮挡返回 Infinity） */
function rayWorldDist(o, d, maxDist) {
  let best = maxDist;
  const cs = World.colliders;
  for (let i = 0; i < cs.length; i++) {
    const b = cs[i];
    let tmin = 0, tmax = best;
    let hit = true;
    for (let k = 0; k < 3; k++) {
      const oo = k === 0 ? o.x : k === 1 ? o.y : o.z;
      const dd = k === 0 ? d.x : k === 1 ? d.y : d.z;
      const mn = k === 0 ? b.x0 : k === 1 ? b.y0 : b.z0;
      const mx = k === 0 ? b.x1 : k === 1 ? b.y1 : b.z1;
      if (Math.abs(dd) < 1e-9) { if (oo < mn || oo > mx) { hit = false; break; } }
      else {
        let t1 = (mn - oo) / dd, t2 = (mx - oo) / dd;
        if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; }
        if (t1 > tmin) tmin = t1;
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) { hit = false; break; }
      }
    }
    if (hit && tmin < best && tmin > 0.001) best = tmin;
  }
  return best;
}

/* --------------------------- 4. 场景搭建 --------------------------- */
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(420, 24, 14),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: 'varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `varying vec3 vP; uniform float uTime;
      float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
        return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      void main(){
        vec3 d=normalize(vP);
        vec3 top=vec3(0.008,0.016,0.030);
        vec3 hor=vec3(0.050,0.098,0.135);
        vec3 col=mix(hor,top,pow(clamp(d.y,0.0,1.0),0.55));
        float c=n(d.xz*4.0/(0.28+abs(d.y))+uTime*0.008);
        col+=vec3(0.045,0.062,0.080)*smoothstep(0.42,0.95,c)*clamp(d.y*1.7,0.0,1.0);
        float glow=pow(clamp(1.0-abs(d.y)*6.0,0.0,1.0),3.0);
        col+=vec3(0.26,0.17,0.085)*glow*0.38;
        gl_FragColor=vec4(col,1.0);
      }`
  })
);
scene.add(sky);

/* 灯光 */
scene.add(new THREE.HemisphereLight(0x5b7f9e, 0x1a1e22, 2.1));
scene.add(new THREE.AmbientLight(0x2b3c4a, 1.5));
const moon = new THREE.DirectionalLight(0xa8c8ec, 3.4);
moon.position.set(-60, 95, -45);
moon.castShadow = true;
moon.shadow.mapSize.set(2048, 2048);
moon.shadow.camera.near = 1;
moon.shadow.camera.far = 280;
moon.shadow.camera.left = -62; moon.shadow.camera.right = 62;
moon.shadow.camera.top = 62; moon.shadow.camera.bottom = -62;
moon.shadow.bias = -0.0009;
moon.shadow.normalBias = 0.035;
scene.add(moon); scene.add(moon.target);

/* 补光：从海面方向打过来的冷色轮廓光 */
const fill = new THREE.DirectionalLight(0x6f9ec8, 1.15);
fill.position.set(45, 34, 95);
scene.add(fill);

const floodLights = [];
function addFlood(x, z, color = 0xffb066, intensity = 320, dist = 62) {
  const g = new THREE.Group();
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2b3036, roughness: 0.62, metalness: 0.7 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 14, 8), poleMat);
  pole.position.y = 7; pole.castShadow = true; g.add(pole);
  const head = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.5, 0.7), poleMat);
  head.position.set(0, 14, 0.3); g.add(head);
  const lens = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.34, 0.1),
    new THREE.MeshBasicMaterial({ color: 0xfff0d0 }));
  lens.position.set(0, 14, 0.68); g.add(lens);
  const l = new THREE.PointLight(color, intensity, dist, 2);
  l.position.set(0, 13.6, 0.6); g.add(l);
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texGlow('rgba(255,205,150,0.95)'), color: 0xffd9a8,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.55
  }));
  spr.scale.set(2.4, 2.4, 1); spr.position.set(0, 13.6, 0.7); g.add(spr);
  g.position.set(x, 0, z);
  scene.add(g);
  addSolid(x, 0, z, 0.6, 14, 0.6);
  floodLights.push(l);
  return l;
}
addFlood(-44, -34); addFlood(38, -48); addFlood(6, 2); addFlood(-34, 46); addFlood(46, 34, 0xffc98a, 280);

/* 地面 + 水 */
const groundTex = texGround();
const groundMat = new THREE.MeshStandardMaterial({
  map: groundTex.map, roughnessMap: groundTex.rough,
  roughness: 1, metalness: 0.18, color: 0xc4cacd, envMapIntensity: 0.9
});
const ground = new THREE.Mesh(new THREE.PlaneGeometry(420, 320), groundMat);
ground.rotation.x = -Math.PI / 2;
ground.position.set(0, 0, -88);
ground.receiveShadow = true;
scene.add(ground);

const waterMat = new THREE.ShaderMaterial({
  fog: true,
  uniforms: THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    { uTime: { value: 0 }, uColor: { value: new THREE.Color(0x04121c) } }
  ]),
  vertexShader: `#include <fog_pars_vertex>
    varying vec3 vW;
    void main(){
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vW = wp.xyz;
      vec4 mvPosition = viewMatrix * wp;
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`,
  fragmentShader: `#include <fog_pars_fragment>
    uniform float uTime; uniform vec3 uColor; varying vec3 vW;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
    void main(){
      vec2 p = vW.xz * 0.30;
      float w = sin(p.x*1.3 + uTime*1.1)*0.5
              + sin(p.y*1.7 - uTime*1.7)*0.5
              + sin((p.x+p.y)*0.8 + uTime*0.6)*0.5;
      vec3 V = normalize(cameraPosition - vW);
      float fres = pow(1.0 - max(V.y, 0.0), 3.0);
      vec3 col = uColor * (0.55 + 0.45 * w);
      col += vec3(0.10, 0.19, 0.26) * fres * 0.62;
      col += vec3(0.03, 0.06, 0.08) * pow(max(w,0.0), 3.0);
      float d = length(fract(p*0.55) - 0.5);
      float rip = sin(d*70.0 - uTime*7.0)*0.5+0.5;
      col += vec3(0.04,0.07,0.09) * rip * 0.14;
      gl_FragColor = vec4(col, 1.0);
      #include <fog_fragment>
    }`
});
const water = new THREE.Mesh(new THREE.PlaneGeometry(620, 380, 1, 1), waterMat);
water.rotation.x = -Math.PI / 2;
water.position.set(0, -1.35, 258);
scene.add(water);

/* 码头边缘 */
const edgeMat = new THREE.MeshStandardMaterial({ color: 0x3a4046, roughness: 0.85, metalness: 0.2 });
const edge = new THREE.Mesh(new THREE.BoxGeometry(420, 3.2, 1.2), edgeMat);
edge.position.set(0, -1.5, 70.2);
edge.receiveShadow = true;
scene.add(edge);

/* ------------------------- 集装箱堆场 ------------------------- */
const CONT_W = 12.19, CONT_H = 2.59, CONT_D = 2.44;
const contGeo = new THREE.BoxGeometry(CONT_W, CONT_H, CONT_D);
const contTex = texCorrugated();
const contMat = new THREE.MeshStandardMaterial({ map: contTex, roughness: 0.66, metalness: 0.32, envMapIntensity: 1.1 });
const CONT_COLORS = [0xc2564a, 0x4a86b8, 0x6aa87a, 0xb89a6a, 0x8b939b, 0xd08b3a, 0x3d6f92, 0x9a4a5a, 0x6f7f8c];

const stacks = [];
const relaySpots = [[-44, -16], [46, -38], [-18, 44]];
const LOOT_SPOTS = [[-26, 14], [6, -38], [54, 24]];
function nearSpot(x, z, r, list) {
  for (const s of list) if (Math.hypot(x - s[0], z - s[1]) < r) return true;
  return false;
}
for (let zi = 0; zi < 11; zi++) {
  const z = -56 + zi * 7.2;
  for (let xi = 0; xi < 11; xi++) {
    const x = -70 + xi * 14.0;
    if (x > 22 && x < 70 && z > -58 && z < -18) continue;      // 仓库区
    if (nearSpot(x, z, 11, relaySpots)) continue;
    if (nearSpot(x, z, 6.5, LOOT_SPOTS)) continue;              // 物资点留空
    if (Math.random() < 0.13) continue;                          // 随机留出横向通道
    const h = Math.random() < 0.34 ? 1 : Math.random() < 0.62 ? 2 : 3;
    stacks.push({ x, z, h, color: pick(CONT_COLORS) });
  }
}
/* 码头前沿零散箱垛（掩体） */
[[-48, 30, 2], [-30, 56, 1], [30, 30, 2], [48, 54, 1], [8, 40, 2], [-8, 24, 1], [58, 8, 2]].forEach(s => {
  stacks.push({ x: s[0], z: s[1], h: s[2], color: pick(CONT_COLORS) });
});

/* 逐层实例化：总箱数 = 各垛高度之和，避免只画顶层导致箱体悬空 */
const TOTAL_CONT = stacks.reduce((a, s) => a + s.h, 0);
const inst = new THREE.InstancedMesh(contGeo, contMat, TOTAL_CONT);
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
const _col = new THREE.Color();
let _ii = 0;
stacks.forEach((s) => {
  for (let k = 0; k < s.h; k++) {
    _p.set(s.x, CONT_H / 2 + k * CONT_H, s.z);
    _m4.compose(_p, _q, _s);
    inst.setMatrixAt(_ii, _m4);
    _col.setHex(s.color).offsetHSL(0, 0, rand(-0.05, 0.05));
    inst.setColorAt(_ii, _col);
    _ii++;
  }
});
inst.castShadow = true; inst.receiveShadow = true;
inst.instanceMatrix.needsUpdate = true;
if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
scene.add(inst);
stacks.forEach(s => addSolid(s.x, 0, s.z, CONT_W, s.h * CONT_H, CONT_D));

/* ------------------------- 仓库（Shed） ------------------------- */
const metalTex = texMetal();
const steelMat = new THREE.MeshStandardMaterial({ map: metalTex, color: 0x8a9199, roughness: 0.58, metalness: 0.72, envMapIntensity: 0.9 });
const darkSteel = new THREE.MeshStandardMaterial({ map: metalTex, color: 0x565d64, roughness: 0.62, metalness: 0.75 });
const shedWallMat = new THREE.MeshStandardMaterial({ map: texShedWall(), color: 0x7e878d, roughness: 0.74, metalness: 0.32, envMapIntensity: 0.7 });

function box(w, h, d, x, y, z, mat, solid = true, cast = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = cast; m.receiveShadow = true;
  scene.add(m);
  if (solid) addSolid(x, y - h / 2, z, w, h, d);
  return m;
}

/* 仓库主体：x 26..66, z -54..-22 */
box(40, 0.7, 32, 46, 9.2, -38, darkSteel, true);       // 屋顶
box(40, 8.6, 0.5, 46, 4.3, -54, shedWallMat);          // 后墙
box(0.5, 8.6, 32, 26, 4.3, -38, shedWallMat);          // 左墙
box(0.5, 8.6, 32, 66, 4.3, -38, shedWallMat);          // 右墙
box(12, 8.6, 0.5, 32, 4.3, -22, shedWallMat);          // 前墙左段
box(12, 8.6, 0.5, 60, 4.3, -22, shedWallMat);          // 前墙右段
box(6, 3.4, 0.5, 46, 7.5, -22, shedWallMat);           // 门楣
for (let i = 0; i < 4; i++) {
  box(0.7, 9, 0.7, 30 + i * 10.5, 4.5, -46, steelMat);
  box(0.7, 9, 0.7, 30 + i * 10.5, 4.5, -30, steelMat);
}
/* 仓库内景：货架与板条箱 */
for (let i = 0; i < 6; i++) {
  const x = 32 + (i % 3) * 11, z = -50 + Math.floor(i / 3) * 16;
  box(4.5, 1.3, 3.4, x, 0.65, z, new THREE.MeshStandardMaterial({ color: 0x6a5a44, roughness: 0.9, metalness: 0.05 }));
  box(3.6, 1.1, 2.8, x + 0.3, 1.85, z - 0.2, new THREE.MeshStandardMaterial({ color: 0x4d5a3c, roughness: 0.85, metalness: 0.1 }));
}
const shedLight1 = new THREE.PointLight(0xffc98a, 150, 32, 2);
shedLight1.position.set(40, 7.6, -36); scene.add(shedLight1);
const shedLight2 = new THREE.PointLight(0x9fd4ff, 110, 28, 2);
shedLight2.position.set(58, 7.6, -42); scene.add(shedLight2);
const shedGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: texGlow('rgba(255,200,140,0.9)'), color: 0xffd9a8, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.6 }));
shedGlow.scale.set(9, 9, 1); shedGlow.position.set(40, 7.4, -36); scene.add(shedGlow);

/* 仓库标牌 */
const signMat = new THREE.MeshStandardMaterial({
  map: texSign('RUSTTIDE', 'WAREHOUSE 04 · BERTH 4', '#ffb454'),
  emissive: 0xffb454, emissiveIntensity: 0.55, emissiveMap: texSign('RUSTTIDE', 'WAREHOUSE 04 · BERTH 4', '#ffb454'),
  roughness: 0.6, metalness: 0.3
});
const sign = new THREE.Mesh(new THREE.PlaneGeometry(14, 4.4), signMat);
sign.position.set(46, 10.6, -21.6);
scene.add(sign);

/* ------------------------- 龙门吊 ------------------------- */
function buildCrane(zc) {
  const legX = 36, legH = 26;
  for (const sx of [-legX, legX]) {
    for (const sz of [-6.5, 6.5]) {
      box(1.9, legH, 1.9, sx, legH / 2, zc + sz, darkSteel);
      box(3.2, 0.9, 3.2, sx, 0.45, zc + sz, steelMat);
    }
    /* 斜撑 */
    const br = new THREE.Mesh(new THREE.BoxGeometry(0.7, 15, 0.7), darkSteel);
    br.position.set(sx * 0.86, 18, zc);
    br.rotation.z = sx > 0 ? 0.28 : -0.28;
    br.castShadow = true; scene.add(br);
  }
  box(78, 2.4, 3.4, 0, legH, zc, darkSteel);                     // 主梁
  box(78, 0.5, 3.0, 0, legH + 1.5, zc, steelMat);
  box(9, 4.2, 7, 0, legH + 3.6, zc, steelMat);                   // 机械房
  const boom = new THREE.Mesh(new THREE.BoxGeometry(34, 1.4, 2.6), darkSteel);
  boom.position.set(0, legH + 5.6, zc + 19); boom.castShadow = true; scene.add(boom);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3, 3.4), new THREE.MeshStandardMaterial({ color: 0x2c3338, roughness: 0.5, metalness: 0.6, emissive: 0x2a3a22, emissiveIntensity: 0.5 }));
  cab.position.set(0, legH - 1.6, zc + 3.4); cab.castShadow = true; scene.add(cab);
  /* 吊具 */
  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 12, 4), darkSteel);
  cable.position.set(10, legH - 6, zc + 18); scene.add(cable);
  const spreader = new THREE.Mesh(new THREE.BoxGeometry(6, 0.7, 1.2), steelMat);
  spreader.position.set(10, legH - 12, zc + 18); spreader.castShadow = true; scene.add(spreader);
  const warn = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.5, 0.2), new THREE.MeshBasicMaterial({ color: 0xff7a3c }));
  warn.position.set(0, legH + 1.9, zc + 1.8); scene.add(warn);
}
buildCrane(34);
buildCrane(52);

/* 码头系缆桩 */
const bollardMat = new THREE.MeshStandardMaterial({ color: 0x2a2f34, roughness: 0.7, metalness: 0.65 });
for (let i = -5; i <= 5; i++) {
  const b = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.46, 1.0, 10), bollardMat);
  b.position.set(i * 14, 0.5, 68.4); b.castShadow = true; b.receiveShadow = true; scene.add(b);
  addSolid(i * 14, 0, 68.4, 0.8, 1, 0.8);
}

/* 零散掩体：混凝土墩、油桶 */
const concMat = new THREE.MeshStandardMaterial({ color: 0x6b7074, roughness: 0.92, metalness: 0.05 });
[[-22, 6, 0.5], [12, -6, -0.5], [-52, 12, 0.2], [26, 14, 0.9], [-6, 60, 0.1], [34, 62, -0.7]].forEach(b => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.1, 1.0), concMat);
  m.position.set(b[0], 0.55, b[1]); m.rotation.y = b[2];
  m.castShadow = true; m.receiveShadow = true; scene.add(m);
  addSolid(b[0], 0, b[1], 4.4, 1.1, 3.4);
});
const barrelMat = new THREE.MeshStandardMaterial({ color: 0x7a4a2a, roughness: 0.62, metalness: 0.55 });
[[-38, -6], [-36.6, -7.2], [22, -30], [54, 26], [-14, 50], [4, -70], [6, -68], [-6, -72]].forEach(p => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.05, 10), barrelMat);
  m.position.set(p[0], 0.53, p[1]); m.castShadow = true; m.receiveShadow = true; scene.add(m);
  addSolid(p[0], 0, p[1], 0.86, 1.05, 0.86);
});

/* ------------------------- 中继站 ------------------------- */
const relayDefs = [
  { id: 'A', name: '堆场中继站', pos: V3(-44, 0, -16), zone: '堆场' },
  { id: 'B', name: '仓库中继站', pos: V3(46, 0, -38), zone: '仓库' },
  { id: 'C', name: '码头中继站', pos: V3(-18, 0, 44), zone: '码头岸边' },
];
const glowTexCyan = texGlow('rgba(120,230,255,0.95)');
const glowTexRed = texGlow('rgba(255,120,90,0.95)');

function buildRelay(def) {
  const g = new THREE.Group();
  g.position.copy(def.pos);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.6, 0.35, 8), steelMat);
  base.position.y = 0.17; base.castShadow = true; base.receiveShadow = true; g.add(base);
  const mast = new THREE.Mesh(new THREE.BoxGeometry(0.5, 4.6, 0.5), darkSteel);
  mast.position.y = 2.6; mast.castShadow = true; g.add(mast);
  const head = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.1, 1.9), steelMat);
  head.position.y = 5.1; head.castShadow = true; g.add(head);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.07, 8, 28),
    new THREE.MeshBasicMaterial({ color: 0x7fe6ff, transparent: true, opacity: 0.9 }));
  ring.rotation.x = Math.PI / 2; ring.position.y = 3.6; g.add(ring);
  const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.15, 0.35, 12, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x8b939b, roughness: 0.4, metalness: 0.8, side: THREE.DoubleSide }));
  dish.position.set(0, 5.9, 0); dish.rotation.x = 0.7; g.add(dish);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0x62d8ff, transparent: true, opacity: 0.16,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 1.5, 16, 12, 1, true), beamMat);
  beam.position.y = 8.5; g.add(beam);
  const lamp = new THREE.PointLight(0x62d8ff, 160, 26, 2);
  lamp.position.y = 5.6; g.add(lamp);
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexCyan, color: 0x8fe9ff, blending: THREE.AdditiveBlending,
    transparent: true, depthWrite: false, opacity: 0.9
  }));
  spr.scale.set(3.2, 3.2, 1); spr.position.y = 5.4; g.add(spr);
  const panel = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.5, 1.0),
    new THREE.MeshStandardMaterial({ color: 0x14181c, roughness: 0.4, metalness: 0.6, emissive: 0x2fd0ff, emissiveIntensity: 1.2 }));
  panel.position.set(0, 1.5, 0.42); g.add(panel);
  scene.add(g);
  addSolid(def.pos.x, 0, def.pos.z, 2.9, 1.4, 2.9);

  const r = {
    id: def.id, name: def.name, zone: def.zone,
    pos: def.pos, group: g, ring, beam, lamp, spr, panel,
    destroyed: false, hold: 0, sparkT: 0, smokeT: 0,
  };
  World.relays.push(r);
  return r;
}
relayDefs.forEach(buildRelay);

/* ------------------------- 补给点 ------------------------- */
const ammoMat = new THREE.MeshStandardMaterial({ color: 0x1f5fd0, roughness: 0.40, metalness: 0.45, emissive: 0x1a6bff, emissiveIntensity: 0.62 });
const medMat = new THREE.MeshStandardMaterial({ color: 0x1f9e4a, roughness: 0.40, metalness: 0.35, emissive: 0x2bff7a, emissiveIntensity: 0.66 });
const ammoTrimMat = new THREE.MeshStandardMaterial({ color: 0x9fb6cc, roughness: 0.48, metalness: 0.55 });
const ammoDarkMat = new THREE.MeshStandardMaterial({ color: 0x0d2f6b, roughness: 0.52, metalness: 0.40 });
const medCoreMat = new THREE.MeshStandardMaterial({ color: 0xeafff0, roughness: 0.38, metalness: 0.10, emissive: 0x9dffc0, emissiveIntensity: 0.55 });

function addPickup(x, z, type) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  if (type === 'ammo') {
    /* 长方形弹药箱 */
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.46, 0.60), ammoMat);
    body.position.y = 0.30; body.castShadow = true; g.add(body);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.10, 0.10, 0.66), ammoTrimMat);
    lid.position.y = 0.57; g.add(lid);
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.50, 0.64), ammoDarkMat);
    band.position.y = 0.32; g.add(band);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.90, 0.06, 0.62), ammoTrimMat);
    stripe.position.y = 0.14; g.add(stripe);
  } else {
    /* 加号医疗箱 */
    const v = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.95, 0.30), medMat);
    v.position.y = 0.56; v.castShadow = true; g.add(v);
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.30, 0.30), medMat);
    h.position.y = 0.56; h.castShadow = true; g.add(h);
    const core = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.38, 0.38), medCoreMat);
    core.position.y = 0.56; g.add(core);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.10, 0.55), new THREE.MeshStandardMaterial({ color: 0x123a22, roughness: 0.6, metalness: 0.3 }));
    base.position.y = 0.05; g.add(base);
  }
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({
    map: type === 'ammo' ? texGlow('rgba(90,170,255,0.95)') : texGlow('rgba(120,255,170,0.95)'),
    color: type === 'ammo' ? 0x6fb4ff : 0x8affb0,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.85
  }));
  spr.scale.set(2.4, 2.4, 1); spr.position.y = 0.9; g.add(spr);
  scene.add(g);
  World.pickups.push({ type, pos: V3(x, 0, z), group: g, active: true, respawn: 0, t: rand(0, 6) });
}
[[-40, -12, 'ammo'], [-50, -22, 'health'], [42, -30, 'ammo'], [52, -46, 'health'],
[-22, 40, 'ammo'], [-12, 50, 'health'], [6, -80, 'ammo'], [-6, -80, 'health'],
[26, 6, 'ammo'], [-26, 26, 'health'], [40, 44, 'ammo'], [-4, 62, 'ammo']].forEach(p => addPickup(p[0], p[1], p[2]));

/* ------------------------- 物资搜索点（按 E 搜刮） ------------------------- */
World.loot = [];
const LOOT_NAMES = ['堆场', '中心场', '码头前沿'];
const lootBodyMat = new THREE.MeshStandardMaterial({ color: 0x3d4238, roughness: 0.62, metalness: 0.42, emissive: 0x2a3024, emissiveIntensity: 0.5 });
const lootTrimMat = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.42, metalness: 0.72 });
const lootBeamMat = new THREE.MeshBasicMaterial({
  color: 0xffb454, transparent: true, opacity: 0.055, blending: THREE.AdditiveBlending,
  depthWrite: false, side: THREE.DoubleSide
});
const lootLampMat = new THREE.MeshBasicMaterial({ color: 0xffb454 });
const lootLampOff = new THREE.MeshBasicMaterial({ color: 0x3a3f42 });

function buildLoot(x, z, idx) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.15, 1.5), lootBodyMat);
  body.position.y = 0.58; body.castShadow = true; body.receiveShadow = true; g.add(body);
  /* 包边 */
  for (const sy of [0.06, 1.10]) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.10, 1.58), lootTrimMat);
    t.position.y = sy; g.add(t);
  }
  for (const [ox, oz, w, d] of [[-1.0, 0, 0.09, 1.5], [1.0, 0, 0.09, 1.5], [0, -0.75, 2.0, 0.09], [0, 0.75, 2.0, 0.09]]) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(w, 1.15, d), lootTrimMat);
    t.position.set(ox, 0.58, oz); g.add(t);
  }
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.10, 0.78), lootLampMat);
  lamp.position.y = 1.24; g.add(lamp);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 1.0, 10, 12, 1, true), lootBeamMat);
  beam.position.y = 6.2; g.add(beam);
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texGlow('rgba(255,180,90,0.95)'), color: 0xffc879,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.85
  }));
  spr.scale.set(3.6, 3.6, 1); spr.position.y = 1.35; g.add(spr);
  const light = new THREE.PointLight(0xffb454, 18, 12, 2);
  light.position.set(x, 1.9, z); scene.add(light);
  scene.add(g);
  addSolid(x, 0, z, 2.0, 1.15, 1.5);
  World.loot.push({
    idx, name: LOOT_NAMES[idx], pos: V3(x, 0, z), group: g,
    lamp, spr, beam, light, looted: false, t: rand(0, 6)
  });}
LOOT_SPOTS.forEach((s, i) => buildLoot(s[0], s[1], i));

/* ------------------------- 撤离码头与艇 ------------------------- */
const dockMat = new THREE.MeshStandardMaterial({ map: metalTex, color: 0x6a7178, roughness: 0.7, metalness: 0.6 });
const dock = new THREE.Mesh(new THREE.BoxGeometry(9, 0.5, 24), dockMat);
dock.position.set(0, -0.25, 78); dock.receiveShadow = true; dock.castShadow = true; scene.add(dock);
addSolid(0, -0.5, 78, 9, 0.5, 24);
/* 栏杆 */
for (const sx of [-4.4, 4.4]) {
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.05, 24), darkSteel);
  rail.position.set(sx, 0.52, 78); rail.castShadow = true; scene.add(rail);
  addSolid(sx, 0, 78, 0.16, 1.05, 24);
}
/* 撤离艇 */
const boat = new THREE.Group();
const hull = new THREE.Mesh(new THREE.BoxGeometry(6.2, 1.6, 11), new THREE.MeshStandardMaterial({ color: 0x2f3a3c, roughness: 0.55, metalness: 0.45 }));
hull.position.y = 0.3; hull.castShadow = true; boat.add(hull);
const bow = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 3.1, 5, 4, 1), new THREE.MeshStandardMaterial({ color: 0x37474a, roughness: 0.5, metalness: 0.45 }));
bow.rotation.x = Math.PI / 2; bow.rotation.y = Math.PI / 4; bow.position.set(0, 0.3, -7.6); bow.scale.set(1, 1, 0.55); boat.add(bow);
const cabin = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.0, 3.6), new THREE.MeshStandardMaterial({ color: 0x3a4a4c, roughness: 0.6, metalness: 0.3, emissive: 0x203a30, emissiveIntensity: 0.6 }));
cabin.position.set(0, 1.9, 1.6); cabin.castShadow = true; boat.add(cabin);
const boatLight = new THREE.PointLight(0x6fffc0, 220, 26, 2);
boatLight.position.set(0, 3.4, 1.6); boat.add(boatLight);
const boatGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: texGlow('rgba(120,255,190,0.9)'), color: 0x8fffc8, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.75 }));
boatGlow.scale.set(6, 6, 1); boatGlow.position.set(0, 3.2, 1.6); boat.add(boatGlow);
boat.position.set(0, -0.35, 92);
scene.add(boat);
const dockLight = new THREE.PointLight(0xffb877, 320, 30, 2);
dockLight.position.set(0, 4.2, 76);
scene.add(dockLight);
const dockLamp = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.25, 0.6), new THREE.MeshBasicMaterial({ color: 0xfff0d8 }));
dockLamp.position.set(0, 4.3, 76);
scene.add(dockLamp);

/* ------------------------- 雨 ------------------------- */
const RAIN_N = 1100;
const rainGeo = new THREE.BufferGeometry();
const rainPos = new Float32Array(RAIN_N * 6);
const rainDrop = [];
for (let i = 0; i < RAIN_N; i++) {
  rainDrop.push({
    x: rand(-36, 36), y: rand(0, 34), z: rand(-36, 36),
    v: rand(16, 26), l: rand(0.45, 1.1)
  });
}
rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
const rainMat = new THREE.LineBasicMaterial({
  color: 0x9dc8e8, transparent: true, opacity: 0.30,
  blending: THREE.AdditiveBlending, depthWrite: false, fog: true
});
const rain = new THREE.LineSegments(rainGeo, rainMat);
rain.frustumCulled = false;
scene.add(rain);

function updateRain(dt) {
  const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
  const arr = rainPos;
  for (let i = 0; i < RAIN_N; i++) {
    const d = rainDrop[i];
    d.y -= d.v * dt;
    d.x += dt * 2.2;
    if (d.y < -2) { d.y = rand(24, 36); d.x = rand(-36, 36); d.z = rand(-36, 36); }
    if (d.x > 36) d.x -= 72;
    const o = i * 6;
    arr[o] = d.x; arr[o + 1] = d.y; arr[o + 2] = d.z;
    arr[o + 3] = d.x - 0.10; arr[o + 4] = d.y + d.l; arr[o + 5] = d.z;
  }
  rainGeo.attributes.position.needsUpdate = true;
  rain.position.set(cx, 0, cz);
  rain.position.y = cy - 12;
}

/* 水面网格不需要顶点动画，仅更新 uniform */
function updateWorld(dt, t) {
  waterMat.uniforms.uTime.value = t;
  sky.material.uniforms.uTime.value = t;
  sky.position.copy(camera.position);
  for (const r of World.relays) {
    if (r.destroyed) continue;
    r.ring.rotation.z += dt * 1.1;
    r.ring.position.y = 3.6 + Math.sin(t * 2.2 + r.id.charCodeAt(0)) * 0.12;
    r.spr.material.opacity = 0.62 + Math.sin(t * 3.4 + 1.3) * 0.18;
    r.beam.material.opacity = 0.10 + Math.sin(t * 2.0) * 0.05;
    r.lamp.intensity = 130 + Math.sin(t * 5.0) * 45;
  }
  for (const p of World.pickups) {
    if (!p.active) continue;
    p.t += dt;
    p.group.position.y = Math.sin(p.t * 2.2) * 0.10;
    p.group.rotation.y += dt * 0.9;
  }
  boat.position.y = -0.35 + Math.sin(t * 1.3) * 0.10;
  boat.rotation.z = Math.sin(t * 1.1) * 0.012;
}

/* 阴影相机跟随玩家 */
function updateShadow(px, pz) {
  moon.position.set(px - 60, 95, pz - 45);
  moon.target.position.set(px, 0, pz);
  moon.target.updateMatrixWorld();
}

/* 场景内其它标牌 */
function addSign(text, sub, x, y, z, ry, w = 10, h = 3.2, color = '#ffb454') {
  const t = texSign(text, sub, color);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({
    map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.42, roughness: 0.6, metalness: 0.3
  }));
  m.position.set(x, y, z); m.rotation.y = ry;
  scene.add(m);
}
addSign('BERTH 04', 'SALTLINE PORT AUTHORITY', -46, 8.4, -21.6, 0, 16, 4.6, '#7fe6ff');
addSign('YARD A', 'KEEP CLEAR', -70, 7.2, -30, Math.PI / 2, 12, 3.6);
addSign('QUAY C', 'NO ENTRY', -18, 5.4, 62, 0, 10, 3.0, '#ff6a5a');
