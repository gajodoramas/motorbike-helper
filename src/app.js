// SRV 125 3D teardown. Plain scripts on purpose, so that index.html also works when opened from disk.
'use strict';
const $ = (s, el=document) => el.querySelector(s);
const $$ = (s, el=document) => [...el.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const badge = k => `<span class="badge b-${k}" title="${esc(t('src.'+k)[1])}">${esc(t('src.'+k)[0])}</span>`;

/* ---------- language: English unless the user picks Spanish ---------- */
const LANGS = {en:EN, es:ES}, KEY = 'srv125-lang';
let lang, viewer;
function setLang(l){
  lang = l in LANGS ? l : 'en'; document.documentElement.lang = lang; document.title = t('app.title');
  $$('[data-i18n]').forEach(e => e.textContent = t(e.dataset.i18n));
  $$('[data-i18n-placeholder]').forEach(e => e.placeholder = t(e.dataset.i18nPlaceholder));
  $$('[data-i18n-label]').forEach(e => e.setAttribute('aria-label', t(e.dataset.i18nLabel)));
  viewer?.translate();
}
// t('a.b', {n:1}) -> text; objects and lists are returned as they are, a missing key returns itself
function t(key, params){
  let v = key.split('.').reduce((o,k)=>o?.[k], LANGS[lang]);
  if(v===undefined) return key;
  if(typeof v==='string' && params) v = v.replace(/\{(\w+)\}/g, (m,k)=>params[k] ?? m);
  return v;
}

/* ---------- texts of a part ---------- */
// Name and description of a part in the active language. Fasteners are built from templates.
function partText(part, byId){
  if(!part.fast){
    const x=t('parts.'+part.id);
    return Array.isArray(x) ? {name:x[0], desc:x[1]} : {name:part.id, desc:''};
  }
  const special = part.text ? t('fastener.special')[part.text]||{} : {};
  const parent = partText(byId[part.parent], byId).name;
  const kind = t('fastener.kind.'+part.kind);
  return {
    name: special.name || `${kind} · ${parent}`,
    short: special.name || kind,
    desc: special.desc || t('fastener.desc', {part:parent})
  };
}

/* ---------- viewer: scene, exploded view, part picking and side panel ---------- */

async function createViewer(){
  const canvas=$('#c'), stage=$('#stage');
  const renderer = new THREE.WebGLRenderer({canvas, antialias:true, alpha:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled=true; renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const {dark} = studio(renderer, scene);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(1.7,64), new THREE.ShadowMaterial({opacity:.45}));
  floor.rotation.x=-Math.PI/2; floor.position.y=-.012; floor.receiveShadow=true; scene.add(floor);
  const grid = new THREE.PolarGridHelper(1.7, 16, 4, 96, '#2f3b46', '#242e37'); grid.position.y=-.013; scene.add(grid);

  const bike = await loadModel(dark); scene.add(bike.root);
  const {parts, byId} = bike;
  const txt = p => partText(p, byId), nameOf = id => txt(byId[id]).name;
  const sysText = id => t('systems.'+id);
  const meshes = parts.flatMap(p=>p.meshes);
  const camera = new THREE.PerspectiveCamera(32, 1, .02, 60);
  const ctl = new THREE.OrbitControls(camera, canvas); ctl.enableDamping=true; ctl.dampingFactor=.09; ctl.minDistance=.18; ctl.maxDistance=14;

  const S = {sel:null, sys:null, explode:0, shown:0, xray:false, screws:false, hidden:[], note:null, hover:null};
  let fit=1, camAnim=null;
  const DIRS = {persp:[.75,.36,1], right:[0,.06,1], left:[0,.06,-1], front:[1,.12,0.001], top:[0.001,1,.02]};
  const distFor = () => fit*(3.05 + S.shown*4.3);
  function flyTo(target, dir, dist){ camAnim={t:0, from:camera.position.clone(), tf:ctl.target.clone(), to:target.clone().addScaledVector(new THREE.Vector3(...dir).normalize(), dist), tt:target.clone()}; }
  const home = (name='persp') => flyTo(new THREE.Vector3(0,.5,0), DIRS[name], distFor());

  function resize(){
    const w=stage.clientWidth, h=stage.clientHeight; if(!w||!h) return;
    renderer.setSize(w,h,false); camera.aspect=w/h; camera.updateProjectionMatrix();
    const f = Math.max(1, 1.45/camera.aspect);
    if(f!==fit){ const d=camera.position.clone().sub(ctl.target).multiplyScalar(f/fit); camera.position.copy(ctl.target).add(d); fit=f; }
  }
  new ResizeObserver(resize).observe(stage); resize();
  camera.position.copy(new THREE.Vector3(...DIRS.persp).normalize().multiplyScalar(distFor())).add(new THREE.Vector3(0,.5,0)); ctl.target.set(0,.5,0);

  const visibleSet = () => new Set(parts.filter(p => !S.hidden.includes(p.id) && !(p.parent && S.hidden.includes(p.parent))));
  function paint(){
    const vis=visibleSet();
    for(const p of parts){
      p.group.visible = vis.has(p);
      const isSel = S.sel===p.id, hov = S.hover===p.id;
      let ghost = false;
      if(S.sys && p.sys!==S.sys) ghost=true;
      if(S.screws && !p.fast) ghost=true;
      if(isSel) ghost=false;
      const xr = S.xray && !p.internal && !p.fast && !isSel;
      p.ghost = ghost;
      const glow = isSel ? '#0a86a6' : hov ? '#13414f' : S.screws && p.fast ? '#7a5200' : null;
      for(const m of p.meshes){
        const mt=m.material;
        mt.userData.o ??= {op:mt.opacity, tr:mt.transparent, em:mt.emissive?.clone(), ei:mt.emissiveIntensity, dw:mt.depthWrite};
        const o=mt.userData.o, op = ghost ? (S.screws ? .06 : .04) : xr ? .1 : o.op, tr = ghost||xr||o.tr;
        if(mt.transparent!==tr){ mt.transparent=tr; mt.needsUpdate=true; }
        mt.opacity=op; mt.depthWrite = !(ghost||xr) && o.dw;
        m.castShadow=!ghost&&!xr;
        if(mt.emissive){ if(glow){ mt.emissive.set(glow); mt.emissiveIntensity=.85; } else { mt.emissive.copy(o.em); mt.emissiveIntensity=o.ei; } }
      }
    }
  }

  /* ---------- left panel ---------- */
  function drawSystems(){
    $('#systems').innerHTML = `<button data-s="" class="${S.sys?'':'on'}"><span class="dot" style="background:var(--ink)"></span>${t('garage.whole')}<small>${parts.length}</small></button>` +
      SYSTEMS.map(s=>`<button data-s="${s.id}" class="${S.sys===s.id?'on':''}"><span class="dot" style="background:${s.color}"></span>${esc(sysText(s.id).name)}<small>${parts.filter(p=>p.sys===s.id).length}</small></button>`).join('');
  }
  $('#systems').onclick = e => { const b=e.target.closest('button'); if(!b) return; S.sys=b.dataset.s||null; S.sel=null; S.screws=false; S.note=null; syncButtons(); drawSystems(); paint(); info(); };
  const norm = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  function search(){
    const q=norm($('#q').value.trim()), ul=$('#results');
    if(!q){ ul.hidden=true; return; }
    const hits=parts.filter(p=>norm(txt(p).name).includes(q)).slice(0,40);
    ul.innerHTML = hits.length ? hits.map(p=>`<li><button data-p="${p.id}">${esc(txt(p).name)}</button></li>`).join('') : `<li class="mut">${t('garage.noResults')}</li>`;
    ul.hidden=false;
  }
  $('#q').oninput = search;
  $('#results').onclick = e => { const b=e.target.closest('[data-p]'); if(!b) return; $('#results').hidden=true; $('#q').value=''; pick(b.dataset.p, true); };

  /* ---------- info panel ---------- */
  const link = id => `<div><button class="link" data-p="${id}">${esc(nameOf(id))}</button></div>`;
  function info(){
    const el=$('#info'), p=S.sel&&byId[S.sel];
    const note = S.note&&byId[S.note] ? `<p class="note">${esc(t('garage.youRemoved',{name:nameOf(S.note)}))} ${parts.some(x=>x.fast&&x.parent===S.note)?t('garage.screwsToo'):''}</p>` : '';
    const hid = S.hidden.length ? `<h4>${t('garage.removed',{n:S.hidden.length})}</h4><p class="mut">${S.hidden.slice(-5).map(i=>esc(nameOf(i))).join(', ')}</p><div class="row"><button data-i="undo">${t('garage.undo')}</button></div>` : '';
    if(p){
      const sys=SYSTEMS.find(s=>s.id===p.sys), screws=parts.filter(x=>x.fast&&x.parent===p.id), x=txt(p);
      el.innerHTML = `<p class="mut"><span class="dot" style="background:${sys.color};display:inline-block"></span> ${esc(sysText(sys.id).name)}${p.fast?' · '+t('garage.fastener'):''}</p><h2>${esc(x.name)}</h2>
        ${p.src?badge(p.src):''} ${p.approx||p.fast?`<span class="badge b-G">${t('garage.approx')}</span>`:''}
        <h4>${t('garage.does')}</h4><p>${esc(x.desc)}</p>
        <div class="row">${S.hidden.includes(p.id)?'':`<button class="pri" data-i="remove">${t('garage.remove')}</button>`}<button data-i="zoom">${t('garage.zoom')}</button><button data-i="close">${t('garage.systemCard')}</button></div>
        ${p.fast?`<h4>${t('garage.holds')}</h4>${link(p.parent)}`:screws.length?`<h4>${t('garage.itsScrews',{n:screws.length})}</h4>${screws.map(s=>`<div><button class="link" data-p="${s.id}">${esc(txt(s).short)}</button></div>`).join('')}`:''}
        ${hid}`;
    } else if(S.sys){
      const list=parts.filter(x=>x.sys===S.sys&&!x.fast), sys=sysText(S.sys);
      el.innerHTML = `${note}<h2>${esc(sys.name)}</h2><h4>${t('garage.how')}</h4><p>${esc(sys.how)}</p><h4>${t('garage.partsN',{n:list.length})}</h4>${list.map(x=>link(x.id)).join('')}${hid}`;
    } else {
      el.innerHTML = `${note}<h2>QJMotor SRV 125</h2><p>${t('garage.intro')}</p><p>${t('garage.help')}</p>
        <p class="mut">${t('garage.counts',{parts:parts.filter(x=>!x.fast).length, screws:parts.filter(x=>x.fast).length})}</p>
        ${hid}<p class="disclaimer">${t('app.disclaimer')}</p>`;
    }
  }
  $('#info').onclick = e => {
    const link=e.target.closest('[data-p]'); if(link) return pick(link.dataset.p, true);
    const b=e.target.closest('[data-i]'); if(!b) return;
    const a=b.dataset.i;
    if(a==='remove'){ const id=S.sel; S.hidden.push(id); S.note=id; S.sel=null; paint(); info(); }
    if(a==='undo'){ S.hidden.pop(); S.note=null; paint(); info(); }
    if(a==='zoom') zoom([S.sel]);
    if(a==='close'){ S.sys=byId[S.sel].sys; S.sel=null; drawSystems(); paint(); info(); }
  };

  function zoom(ids){
    bike.root.updateMatrixWorld(true);
    const box=new THREE.Box3(); ids.forEach(i=>byId[i]&&box.expandByObject(byId[i].group));
    if(box.isEmpty()) return;
    const c=box.getCenter(new THREE.Vector3()), r=Math.max(.07, box.getSize(new THREE.Vector3()).length()/2);
    const side = c.z < -.02 ? -1 : 1;
    flyTo(c, [.45,.3,side], Math.max(.62, r*4.2)*Math.sqrt(fit));
  }
  function pick(id, fly){
    if(!byId[id]) return;
    if(S.hidden.includes(id)) S.hidden=S.hidden.filter(x=>x!==id);
    const p=byId[id];
    S.sel=id; if(S.sys && p.sys!==S.sys){ S.sys=null; drawSystems(); }
    S.note=null;
    if(p.internal && S.explode<.4){ S.xray=true; syncButtons(); }
    paint(); info(); if(fly) zoom([id]);
    $('#info').scrollTop=0;
  }

  /* ---------- controls ---------- */
  function syncButtons(){ $('#xray').setAttribute('aria-pressed',S.xray); $('#screws').setAttribute('aria-pressed',S.screws); $('#explode').value=Math.round(S.explode*100); }
  $('#explode').oninput = e => { S.explode=e.target.value/100; };
  $('#xray').onclick = () => { S.xray=!S.xray; syncButtons(); paint(); };
  $('#screws').onclick = () => { S.screws=!S.screws; S.sel=null; if(S.screws && S.explode<.3) S.explode=.45; if(!S.screws) S.explode=0; syncButtons(); paint(); info(); };
  $('#reset').onclick = () => { Object.assign(S,{sel:null,sys:null,explode:0,xray:false,screws:false,hidden:[],note:null}); syncButtons(); drawSystems(); paint(); info(); home(); };
  $('#views').onclick = e => { const b=e.target.closest('[data-cam]'); if(b) home(b.dataset.cam); };

  // Language switch: redraw all text without losing the scene state
  function translate(){ drawSystems(); search(); info(); $('#tag').hidden=true; }

  /* ---------- pointer ---------- */
  const ray=new THREE.Raycaster(), ptr=new THREE.Vector2();
  function hit(e){
    const r=canvas.getBoundingClientRect(); ptr.set((e.clientX-r.left)/r.width*2-1, -(e.clientY-r.top)/r.height*2+1);
    ray.setFromCamera(ptr,camera);
    const found=ray.intersectObjects(meshes,false).filter(h=>{ const p=byId[h.object.userData.pid]; return p.group.visible && !p.ghost; });
    if(!found.length) return null;
    // bolts are small: if one is at almost the same depth, it wins
    const f=found.find(h=>byId[h.object.userData.pid].fast && h.distance-found[0].distance<.02);
    return (f||found[0]).object.userData.pid;
  }
  let down=null, lastHover=0;
  canvas.addEventListener('pointerdown', e=>{ down={x:e.clientX,y:e.clientY}; camAnim=null; });
  canvas.addEventListener('pointerup', e=>{ if(!down||Math.hypot(e.clientX-down.x,e.clientY-down.y)>6) return; const id=hit(e);
    if(id) pick(id,false); else if(S.sel){ S.sel=null; paint(); info(); } });
  canvas.addEventListener('pointermove', e=>{
    if(e.pointerType!=='mouse'||e.buttons) return;
    const now=performance.now(); if(now-lastHover<60) return; lastHover=now;
    const id=hit(e), tag=$('#tag');
    if(id!==S.hover){ S.hover=id; paint(); canvas.style.cursor=id?'pointer':'grab'; }
    if(id){ const r=stage.getBoundingClientRect(); tag.textContent=nameOf(id); tag.hidden=false;
      tag.style.left=Math.min(e.clientX-r.left+14, r.width-tag.offsetWidth-6)+'px'; tag.style.top=(e.clientY-r.top+14)+'px'; } else tag.hidden=true;
  });
  canvas.addEventListener('pointerleave', ()=>{ $('#tag').hidden=true; S.hover=null; paint(); });

  const clock=new THREE.Clock(), tmp=new THREE.Vector3();
  renderer.setAnimationLoop(()=>{
    const dt=Math.min(clock.getDelta(),.05);
    // smooth explode
    let target=S.explode;
    if(Math.abs(target-S.shown)>.001){
      const before=distFor(); S.shown+=(target-S.shown)*Math.min(1,dt*7);
      if(!camAnim && !S.sel) camera.position.sub(ctl.target).multiplyScalar(distFor()/before).add(ctl.target);
    } else S.shown=target;
    for(const p of parts){
      tmp.copy(p.base).addScaledVector(p.ex, S.shown);
      p.group.position.lerp(tmp, Math.min(1,dt*9));
    }
    if(camAnim){ camAnim.t=Math.min(1,camAnim.t+dt*1.8); const k=1-Math.pow(1-camAnim.t,3);
      camera.position.lerpVectors(camAnim.from,camAnim.to,k); ctl.target.lerpVectors(camAnim.tf,camAnim.tt,k); if(camAnim.t===1) camAnim=null; }
    floor.visible = S.shown<.25; setAssembled(1-Math.min(1, S.shown*3));
    ctl.update(); renderer.render(scene,camera);
  });

  drawSystems(); paint(); info(); $('#loading').hidden=true;
  return { translate };
}

/* ---------- 3D model: one node per part or fastener ---------- */

// The model carries two baked occlusion values per vertex: the part on its own (x) and the whole bike (y).
// `mix` fades from the second to the first while the bike is taken apart.
const mix = {value:1};
const setAssembled = k => { mix.value = k; };
function occlusion(material){
  material.onBeforeCompile = s => {
    s.uniforms.uAssembled = mix;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 _ao; varying vec2 vAO;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAO = _ao;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vAO; uniform float uAssembled;')
      .replace('#include <aomap_fragment>', `
        float bakedAO = mix(vAO.x, vAO.y, uAssembled);
        reflectedLight.indirectDiffuse *= bakedAO;
        reflectedLight.directDiffuse *= mix(1., bakedAO, .45);
        reflectedLight.directSpecular *= smoothstep(0., .5, bakedAO);
        #ifdef USE_CLEARCOAT
          clearcoatSpecularIndirect *= smoothstep(.05, .75, bakedAO);
        #endif
        #ifdef USE_SHEEN
          sheenSpecularIndirect *= bakedAO;
        #endif
        #if defined( USE_ENVMAP ) && defined( STANDARD )
          float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
          reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNV, bakedAO, material.roughness );
        #endif`);
  };
  material.customProgramCacheKey = () => 'baked-ao';
}

// model.js holds one gzip file in base64: the size of the Draco decoder (4 bytes), the decoder and the .glb
async function unpack(){
  const zip = Uint8Array.from(atob(MODEL), c => c.charCodeAt(0));
  const raw = await new Response(new Blob([zip]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(), n = new DataView(raw).getUint32(0, true);
  return {wasmBinary:raw.slice(4, 4+n), glb:raw.slice(4+n)};
}
// Draco on the main thread: the stock loader needs a worker and downloads, which a page opened from disk cannot use.
function dracoLoader(D){
  const copy = (bytes, fill, Type) => { const p = D._malloc(bytes); fill(p); const a = new Type(D.HEAPF32.buffer, p, bytes/4).slice(); D._free(p); return a; };
  return { preload(){}, decodeDracoFile(buffer, done, ids){
    const dec = new D.Decoder(), mesh = new D.Mesh(), geo = new THREE.BufferGeometry(), data = new Int8Array(buffer);
    dec.DecodeArrayToMesh(data, data.length, mesh);
    const faces = mesh.num_faces()*12, points = mesh.num_points();
    geo.setIndex(new THREE.BufferAttribute(copy(faces, p => dec.GetTrianglesUInt32Array(mesh, faces, p), Uint32Array), 1));
    for(const name in ids){
      const a = dec.GetAttributeByUniqueId(mesh, ids[name]), n = a.num_components(), bytes = points*n*4;
      geo.setAttribute(name, new THREE.BufferAttribute(copy(bytes, p => dec.GetAttributeDataArrayForAllPoints(mesh, a, D.DT_FLOAT32, bytes, p), Float32Array), n));
    }
    D.destroy(mesh); D.destroy(dec); done(geo);
  }};
}

// PARTS lists the parts. Fasteners need no entry: their nodes carry what they hold, their kind and their axis.
async function loadModel(darkEnv){
  const {wasmBinary, glb} = await unpack();
  const loader = new THREE.GLTFLoader(); loader.setDRACOLoader(dracoLoader(await DracoDecoderModule({wasmBinary})));
  const {scene} = await loader.parseAsync(glb, '');
  const root = new THREE.Group(), parts = [], byId = {}, box = new THREE.Box3(), V = (x=0,y=0,z=0) => new THREE.Vector3(x,y,z);
  const nodes = {}; for(const o of [...scene.children]) nodes[o.name] = o;
  function add(d, node){
    const group = new THREE.Group(), meshes = []; group.name = d.id; group.add(node); node.updateMatrixWorld(true);
    node.traverse(o => {
      if(!o.isMesh) return;
      o.material = o.material.clone(); o.material.shadowSide = THREE.FrontSide; o.material.envMapIntensity = o.material.userData.env ?? 1; if(o.material.userData.dark) o.material.envMap = darkEnv; occlusion(o.material);
      o.castShadow = !o.material.transparent; o.receiveShadow = true; o.userData.pid = d.id; meshes.push(o);
    });
    root.add(group); box.setFromObject(group);
    const p = {src:null, internal:false, approx:false, fast:false, ...d, group, meshes, base:V(), center:box.getCenter(V()), size:box.getSize(V()).length()};
    parts.push(p); byId[d.id] = p; return p;
  }
  for(const d of PARTS){
    const node = nodes[d.id]; delete nodes[d.id];
    if(node) add({...d, ex:V(...d.ex)}, node); else console.warn(`model: no geometry for "${d.id}"`);
  }
  for(const node of Object.values(nodes)){
    const {parent, kind, text, axis} = node.userData, par = byId[parent];
    if(!par){ console.warn(`model: unknown node "${node.name}"`); continue; }
    const a = V(...axis);
    add({id:node.name, sys:par.sys, src:'G', fast:true, kind, text:text||null, parent, axis:a, internal:par.internal, ex:par.ex.clone().addScaledVector(a, parent==='frame' ? .45 : .16)}, node);
  }
  return {root, parts, byId};
}

/* ---------- lighting ---------- */
// Photo studio: a dim room with a few large soft panels, so black paint shows its shape without glaring.

const panel = (w, h, power, x, y, z, tone='#ffffff') => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({color:new THREE.Color(tone).multiplyScalar(power), side:THREE.DoubleSide}));
  m.position.set(x, y, z); m.lookAt(0, .55, 0); return m;
};

function room([top, mid_, floor], power=1){
  const s = new THREE.Scene();
  // dome: soft light from above, darker towards the floor
  const g = new THREE.SphereGeometry(9, 48, 32), c = new Float32Array(g.attributes.position.count*3), up = new THREE.Color(top), mid = new THREE.Color(mid_), low = new THREE.Color(floor), k = new THREE.Color();
  for(let i=0;i<g.attributes.position.count;i++){ const y=g.attributes.position.getY(i)/9; k.copy(mid).lerp(y>0?up:low, Math.min(1, Math.abs(y)*(y>0?1.15:2.4))); k.toArray(c, i*3); }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  s.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({vertexColors:true, side:THREE.BackSide})));
  s.add(panel(5.2, 1.5, 4.2*power, .2, 4.2, 1.5), panel(5.2, 1.2, 2.6*power, -.2, 4.1, -1.9));       // overhead pair
  s.add(panel(4.6, .75, 1.7*power, .3, 1.75, 5.2), panel(4.6, .75, 1.5*power, .3, 1.75, -5.2));       // long side strips
  s.add(panel(1.1, 2.6, 1.9*power, 5.4, 1.7, 1.9), panel(1.1, 2.2, 1.0*power, -5.4, 1.6, -1.6));      // front and rear uprights
  return s;
}


function studio(renderer, scene){
  // Tone curve: linear up to 0.72, then a soft shoulder. Keeps blacks open, unlike the filmic presets.
  THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }', `
vec3 CustomToneMapping( vec3 color ) {
  color *= toneMappingExposure; float peak = max( color.r, max( color.g, color.b ) ); const float k = .72;
  if( peak < k ) return color;
  float d = 1. - k, top = 1. - d*d/( peak + d - k ); color *= top/peak; return mix( color, vec3( top ), 1. - 1./( .12*( peak - top ) + 1. ) );
}`);
  renderer.toneMapping = THREE.CustomToneMapping; renderer.toneMappingExposure = 1.2;
  const pm = new THREE.PMREMGenerator(renderer);
  const bake = (...a) => { const r = room(...a), t = pm.fromScene(r, .012, .1, 30).texture; r.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); return t; };
  scene.environment = bake(['#c9cfd5', '#8d949b', '#64686c']);          // metals, leather: some light bounces off the floor
  const dark = bake(['#4a5056', '#24282c', '#0c0d0e'], .9);             // black parts: same panels in a darker room, so black stays black
  pm.dispose();
  const key = new THREE.DirectionalLight('#fffaf3', 1.25); key.position.set(1.3, 3.1, 1.9); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, {left:-1.35, right:1.35, top:1.35, bottom:-1.35, near:.5, far:7}); key.shadow.radius = 5; key.shadow.normalBias = .004; key.shadow.bias = -.0002;
  const back = new THREE.DirectionalLight('#eaf1ff', 1); back.position.set(-1.9, 2.2, -2.4);
  scene.add(key, back);
  return {key, back, dark};
}

/* ---------- start: the page first, then the heavy files ---------- */
let saved; try{ saved = localStorage.getItem(KEY); }catch{}
setLang(saved);
$('#lang').onclick = () => { setLang(lang==='en' ? 'es' : 'en'); try{ localStorage.setItem(KEY, lang); }catch{} };
const script = src => new Promise((onload, onerror) => document.body.append(Object.assign(document.createElement('script'), {src, onload, onerror})));
Promise.all([script('three.js'), script('model.js')]).then(createViewer).then(v => { viewer = v; })
  .catch(err => { console.error(err); const e=$('#loading'); e.hidden=false; e.dataset.i18n='garage.fail'; e.textContent=t('garage.fail'); });
