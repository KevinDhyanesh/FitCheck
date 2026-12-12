// The 3D fitting models: a glossy liquid tee and trousers, built from their outlines, with dripping hems,
// floating ink drops and measurement guides. Decoration only; nothing here takes part in sizing.

// Outlines in a 420 × 440 drawing space (y down), with a corner radius for each point.
const TOP_GUIDES = { shoulder: ['ring', 104, 1.2], chest: ['ring', 205, 1.02], waist: ['ring', 292, .98], hip: ['ring', 360, 1.02], length: ['line', 60, 392, .4], height: ['line', 40, 400, -2.05] };
const GARMENTS = {
  tee: {
    points: [[150,52],[84,78],[24,168],[98,214],[124,180],[112,384],[210,398],[308,384],[296,180],[322,214],[396,168],[336,78],[270,52],[210,96]],
    radii: [10,30,24,16,10,18,60,18,10,16,24,30,10,70],
    guides: TOP_GUIDES, hems: [-.72, -.22, .3, .74]
  },
  hoodie: {
    points: [[168,12],[252,12],[284,62],[340,86],[400,296],[408,378],[362,388],[332,226],[302,196],[308,396],[112,396],[118,196],[88,226],[58,388],[12,378],[20,296],[80,86],[136,62]],
    radii: [40,40,30,30,30,12,12,20,10,14,14,10,20,12,12,30,30,30],
    guides: TOP_GUIDES, hems: [-.7, -.2, .3, .72], extras: 'strings'
  },
  shirt: {
    points: [[156,46],[84,70],[30,170],[96,206],[122,176],[118,398],[302,398],[298,176],[324,206],[390,170],[336,70],[264,46],[210,112]],
    radii: [8,24,20,14,10,10,10,10,14,20,24,8,30],
    guides: TOP_GUIDES, hems: [-.75, -.25, .25, .75], extras: 'collar'
  },
  sweatshirt: {
    points: [[150,54],[84,80],[30,300],[24,380],[72,390],[104,230],[120,200],[114,392],[210,400],[306,392],[300,200],[316,230],[348,390],[396,380],[390,300],[336,80],[270,54],[210,90]],
    radii: [10,30,30,12,12,20,10,18,60,18,10,20,12,12,30,30,10,60],
    guides: TOP_GUIDES, hems: [-.7, -.2, .3, .72], extras: 'rib'
  },
  trousers: {
    points: [[124,34],[296,34],[312,130],[330,414],[228,414],[210,200],[192,414],[90,414],[108,130]],
    radii: [12,12,30,14,10,10,10,14,30],
    guides: { waist: ['ring', 62, .98], hip: ['ring', 132, 1.14], inseam: ['line', 214, 410, -.24], length: ['line', 40, 410, 1.2], height: ['line', 30, 414, -2.05] },
    hems: [-.95, -.5, .5, .95]
  }
};
const RING_DEPTH = .46;

export function makeStudio(THREE, { hero, stage, model = 'tee', reducedMotion }) {
  const uTime = { value: 0 };
  const sy = y => -(y - 220) / 100;

  function outline(points, radii, look) {
    const spec = { points, radii };
    const P = spec.points.map(([x, y]) => new THREE.Vector2((x - 210) / 100, sy(y)));
    const shape = new THREE.Shape(), n = P.length;
    for (let i = 0; i < n; i++) {
      const prev = P[(i - 1 + n) % n], cur = P[i], next = P[(i + 1) % n], r = spec.radii[i] / 100;
      const a = cur.clone().sub(prev), b = next.clone().sub(cur);
      const p1 = cur.clone().sub(a.clone().normalize().multiplyScalar(Math.min(r, a.length() / 2)));
      const p2 = cur.clone().add(b.clone().normalize().multiplyScalar(Math.min(r, b.length() / 2)));
      if (i === 0) shape.moveTo(p1.x, p1.y); else shape.lineTo(p1.x, p1.y);
      shape.quadraticCurveTo(cur.x, cur.y, p2.x, p2.y);
    }
    shape.closePath();
    return inflate(shape, look);
  }

  // Blow the flat outline up like a filled balloon: a height field over a grid, rounded off at the edge,
  // with a slow ripple so the wet surface catches the light. Grid points outside are pulled onto the edge.
  function inflate(shape, { height = .3, reach = .3, ripple = true } = {}) {
    const edge = shape.getSpacedPoints(360), m = edge.length - 1;
    const box = new THREE.Box2().setFromPoints(edge), step = .022, pad = .03;
    const nx = Math.ceil((box.max.x - box.min.x + pad * 2) / step), ny = Math.ceil((box.max.y - box.min.y + pad * 2) / step);
    const near = (x, y) => {
      let best = Infinity, bx = x, by = y, inside = false;
      for (let i = 0; i < m; i++) {
        const a = edge[i], b = edge[i + 1], dx = b.x - a.x, dy = b.y - a.y;
        if ((a.y > y) !== (b.y > y) && x < a.x + (y - a.y) / dy * dx) inside = !inside;
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
        const px = a.x + t * dx, py = a.y + t * dy, d = (x - px) ** 2 + (y - py) ** 2;
        if (d < best) { best = d; bx = px; by = py; }
      }
      return { inside, d: Math.sqrt(best), bx, by };
    };
    const count = (nx + 1) * (ny + 1), position = new Float32Array(count * 6), inside = new Uint8Array(count);
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      let x = box.min.x - pad + i * step, y = box.min.y - pad + j * step, z = 0;
      const hit = near(x, y);
      if (!hit.inside) { x = hit.bx; y = hit.by; }
      else {
        inside[j * (nx + 1) + i] = 1;
        const t = Math.min(hit.d / reach, 1);
        z = height * Math.sqrt(1 - (1 - t) ** 2) + (ripple ? Math.min(1, hit.d / .5) * (.07 + .035 * Math.sin(x * 3.2 + y * 1.3) * Math.sin(y * 2.4 - .6)) : 0);
      }
      const k = (j * (nx + 1) + i) * 3;
      position.set([x, y, z], k); position.set([x, y, -z], k + count * 3);
    }
    const index = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      // Only cells touching the inside; cells wholly outside would web across the armpits and between the legs.
      if (!(inside[a] || inside[b] || inside[c] || inside[d])) continue;
      index.push(a, b, d, a, d, c, a + count, d + count, b + count, a + count, c + count, d + count);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3)); geometry.setIndex(index);
    geometry.computeVertexNormals(); geometry.computeBoundingBox();
    return geometry;
  }
  const cache = {};
  const geometryFor = name => cache[name] ||= outline(GARMENTS[name].points, GARMENTS[name].radii);
  const mirror = pts => pts.map(([x, y]) => [420 - x, y]).reverse();

  // Small parts that make each piece read at a glance: hood strings, a collar and buttons, a ribbed hem.
  function extrasFor(name, material) {
    const group = new THREE.Group(), kind = GARMENTS[name].extras;
    if (kind === 'strings') for (const x of [-.17, .17]) {
      const cord = new THREE.Mesh(new THREE.CapsuleGeometry(.025, .62, 4, 10), material); cord.position.set(x, sy(122), .4);
      const tip = new THREE.Mesh(new THREE.CapsuleGeometry(.04, .07, 4, 10), material); tip.position.set(x, sy(160), .42);
      group.add(cord, tip);
    }
    if (kind === 'collar') {
      const flap = [[146,40],[212,104],[198,140],[136,100]];
      for (const pts of [flap, mirror(flap)]) { const m = new THREE.Mesh(cache['collar' + pts[0][0]] ||= outline(pts, [10,14,16,16], { height: .07, reach: .14, ripple: false }), material); m.position.z = .36; group.add(m); }
      for (let i = 0; i < 5; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(.045, 16, 10), material); b.position.set(0, sy(150 + i * 52), .41); group.add(b); }
    }
    if (kind === 'rib') for (const y of [364, 376]) {
      const band = new THREE.Mesh(new THREE.CapsuleGeometry(.018, 1.45, 4, 8), material); band.rotation.z = Math.PI / 2; band.position.set(0, sy(y), .39); group.add(band);
    }
    return group;
  }

  // Ink: deep black, wet clear coat, a slow wobble that grows when a result lands.
  function inkMaterial(wobble) {
    const material = new THREE.MeshPhysicalMaterial({ color: 0x050508, roughness: .24, metalness: .05, clearcoat: 1, clearcoatRoughness: .05, envMapIntensity: 1.3 });
    material.onBeforeCompile = shader => {
      shader.uniforms.uTime = uTime; shader.uniforms.uWobble = wobble;
      shader.vertexShader = 'uniform float uTime;\nuniform float uWobble;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        float w = sin(position.x * 3.1 + uTime * 1.3) * sin(position.y * 2.3 + uTime * 1.1) * sin(position.z * 2.9 + uTime * .9);
        transformed += normal * w * uWobble;`);
    };
    return material;
  }

  function environment(renderer) {
    const pmrem = new THREE.PMREMGenerator(renderer), room = new THREE.Scene();
    room.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec3 p; void main(){ float t = clamp(p.y * .55 + .5 + p.x * .2, 0., 1.); gl_FragColor = vec4(mix(vec3(.01,.12,.5), vec3(.92,.96,1.), smoothstep(.25,.95,t)), 1.); }'
    })));
    const light = new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 6, 6) });
    for (const [x, y, z, w, h] of [[-4, 4, 3, 5, 2.4], [5, 1, 2, 1.2, 5], [0, -3, 5, 6, .6]]) {
      const box = new THREE.Mesh(new THREE.PlaneGeometry(w, h), light); box.position.set(x, y, z); box.lookAt(0, 0, 0); room.add(box);
    }
    const texture = pmrem.fromScene(room, .03).texture; pmrem.dispose(); return texture;
  }

  function shadowTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    grad.addColorStop(0, 'rgba(4,40,110,.45)'); grad.addColorStop(1, 'rgba(4,40,110,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
  }
  const shadowMap = shadowTexture();

  // One drop: a stem that stretches from the hem, a bead that lets go and falls.
  function makeDrip(material, x, seed) {
    const group = new THREE.Group();
    const stemGeometry = new THREE.CapsuleGeometry(.045, 1, 6, 12); stemGeometry.translate(0, -.5, 0);
    const stem = new THREE.Mesh(stemGeometry, material), bead = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), material);
    group.add(stem, bead); group.position.x = x;
    const period = 3.6 + (seed * 1.7) % 2.4, offset = seed * 1.37, length = .22 + (seed * .13) % .22;
    group.userData.update = t => {
      const p = ((t + offset) % period) / period;
      if (p < .62) {
        const k = 1 - Math.pow(1 - p / .62, 3);
        stem.scale.set(1, Math.max(.001, length * k), 1); bead.position.y = -length * k; bead.scale.setScalar(.05 + .035 * k); bead.visible = true;
      } else {
        const q = (p - .62) / .38;
        stem.scale.y = Math.max(.001, length * (1 - Math.min(1, q * 2.4)));
        bead.position.y = -length - 4 * q * q; bead.scale.setScalar(.085 * (1 - q * .7)); bead.visible = q < .92;
      }
    };
    return group;
  }

  function guideSet(spec, box) {
    const group = new THREE.Group(), items = {};
    for (const [field, [kind, a, b, c]] of Object.entries(spec.guides)) {
      const material = new THREE.MeshBasicMaterial({ color: 0xf2b31b, transparent: true, opacity: 0, toneMapped: false, depthWrite: false });
      let mesh;
      if (kind === 'ring') {
        const geometry = new THREE.TorusGeometry(1, .022, 10, 140); geometry.rotateX(Math.PI / 2);
        mesh = new THREE.Mesh(geometry, material); mesh.position.y = sy(a); mesh.userData.base = new THREE.Vector3(b, 1, RING_DEPTH);
      } else {
        const top = sy(a), bottom = sy(b);
        mesh = new THREE.Group();
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(.018, .018, top - bottom, 10), material); bar.position.y = (top + bottom) / 2;
        for (const y of [top, bottom]) { const tick = new THREE.Mesh(new THREE.CylinderGeometry(.016, .016, .22, 8), material); tick.rotation.z = Math.PI / 2; tick.position.y = y; mesh.add(tick); }
        mesh.add(bar); mesh.position.set(c, 0, Math.abs(c) > 1.5 ? 0 : RING_DEPTH - .06); mesh.userData.base = new THREE.Vector3(1, 1, 1);
      }
      mesh.userData.material = material; mesh.userData.level = 0; mesh.userData.target = 0;
      items[field] = mesh; group.add(mesh);
    }
    return { group, items };
  }

  const views = [];
  let rush = 0;
  function makeView(element, kind) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(devicePixelRatio, kind === 'hero' ? 2 : 1.75));
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.outputColorSpace = THREE.SRGBColorSpace;
    element.prepend(renderer.domElement);
    const scene = new THREE.Scene(); scene.environment = environment(renderer);
    const key = new THREE.DirectionalLight(0xffffff, 1.4); key.position.set(-3, 4, 5); scene.add(key);
    const camera = new THREE.PerspectiveCamera(30, 1, .1, 60); camera.position.set(0, .1, kind === 'hero' ? 10.4 : 9.6);
    const wobble = { value: kind === 'hero' ? .028 : .012 };
    const ink = inkMaterial(wobble), drops = inkMaterial({ value: .0 });

    const rig = new THREE.Group(), body = new THREE.Mesh(geometryFor('tee'), ink); rig.add(body); scene.add(rig);
    const drips = new THREE.Group(); rig.add(drips);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.3), new THREE.MeshBasicMaterial({ map: shadowMap, transparent: true, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = -2.55; scene.add(shadow);

    const view = { kind, element, renderer, scene, camera, rig, body, drips, wobble, ink, drops, visible: true, guides: null,
      rotation: kind === 'hero' ? .35 : -.35, target: kind === 'hero' ? .35 : -.35, velocity: 0, dragging: false, squash: 1, squashTarget: 1, spin: 0 };

    view.setGarment = name => {
      view.garment = name;
      body.geometry = geometryFor(name);
      drips.clear();
      if (view.extras) rig.remove(view.extras);
      view.extras = extrasFor(name, ink); rig.add(view.extras);
      const box = body.geometry.boundingBox;
      GARMENTS[name].hems.forEach((x, i) => { const drip = makeDrip(drops, x, i + (kind === 'hero' ? 3 : 0)); drip.position.y = box.min.y + .12; drip.position.z = i % 2 ? .12 : -.08; drips.add(drip); });
      if (kind === 'stage') {
        if (view.guides) rig.remove(view.guides.group);
        view.guides = guideSet(GARMENTS[name], box); rig.add(view.guides.group);
      }
    };
    view.setGarment(kind === 'hero' ? 'tee' : model);
    // Changing piece: the old one melts down into a puddle and the new one rises out of it.
    view.swap = (name, after) => {
      view.next = name;
      if (view.swapping || name === view.garment) return;
      view.swapping = true; view.squashTarget = .04; rush = Math.max(rush, .6);
      setTimeout(() => {
        view.swapping = false; view.setGarment(view.next); view.squash = .04; view.squashTarget = 1; after?.();
        if (view.next !== view.garment) view.swap(view.next, after);
      }, reducedMotion.matches ? 0 : 230);
    };

    if (kind === 'hero') {
      // Loose ink drops floating around the hero piece.
      const blobGeometry = new THREE.IcosahedronGeometry(1, 12), blobInk = inkMaterial({ value: .14 });
      view.blobs = [[-1.95, 1.3, -.4, .34], [1.85, 1.75, .3, .17], [1.75, -1.1, .7, .27], [-1.7, -1.75, .4, .13], [.25, 2.35, -1.2, .12]].map(([x, y, z, r], i) => {
        const m = new THREE.Mesh(blobGeometry, blobInk); m.position.set(x, y, z); m.scale.setScalar(r); m.userData.home = m.position.clone(); m.userData.i = i; scene.add(m); return m;
      });
    }

    const resize = () => {
      const { width, height } = element.getBoundingClientRect(); if (!width || !height) return;
      renderer.setSize(width, height, false); camera.aspect = width / height;
      // Keep the whole piece in frame on narrow views.
      camera.position.z = (kind === 'hero' ? 10.4 : 9.6) * Math.max(1, .82 / camera.aspect);
      camera.updateProjectionMatrix();
    };
    new ResizeObserver(resize).observe(element); resize();
    new IntersectionObserver(([entry]) => { view.visible = entry.isIntersecting; }).observe(element);
    element.classList.add('is-3d');
    views.push(view); return view;
  }

  const heroView = hero ? makeView(hero, 'hero') : null;
  const stageView = stage ? makeView(stage, 'stage') : null;

  // Turning: drag the stage model; it keeps a little momentum when let go.
  if (stageView) {
    let lastX = 0;
    stage.addEventListener('pointerdown', e => { stageView.dragging = true; lastX = e.clientX; stageView.velocity = 0; stage.setPointerCapture(e.pointerId); });
    stage.addEventListener('pointermove', e => { if (!stageView.dragging) return; const dx = (e.clientX - lastX) * .012; lastX = e.clientX; stageView.target += dx; stageView.velocity = dx; });
    const release = () => { stageView.dragging = false; };
    stage.addEventListener('pointerup', release); stage.addEventListener('pointercancel', release);
  }
  const pointer = { x: 0, y: 0 };
  addEventListener('pointermove', e => { if (e.pointerType !== 'mouse') return; pointer.x = e.clientX / innerWidth * 2 - 1; pointer.y = e.clientY / innerHeight * 2 - 1; }, { passive: true });

  let last = performance.now(), ambient = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    if (document.hidden) return;
    const still = reducedMotion.matches;
    if (!still) ambient += dt * (1 + rush * 2.5);
    rush = Math.max(0, rush - dt * .7);
    uTime.value = ambient;
    for (const view of views) {
      if (!view.visible) continue;
      const { rig } = view;
      if (view.kind === 'hero') {
        rig.rotation.y += ((still ? .35 : .35 + Math.sin(ambient * .35) * .4 + pointer.x * .45) - rig.rotation.y) * .05;
        rig.rotation.x += ((pointer.y * .12) - rig.rotation.x) * .05;
        rig.position.y = still ? 0 : Math.sin(ambient * .8) * .07;
        for (const b of view.blobs) { const i = b.userData.i; b.position.y = b.userData.home.y + (still ? 0 : Math.sin(ambient * (.5 + i * .13) + i) * .18); b.position.x = b.userData.home.x + pointer.x * (.1 + i * .04); }
      } else {
        if (!view.dragging) { view.target += view.velocity; view.velocity *= .92; }
        if (view.spin > 0) { const step = Math.min(view.spin, dt * 7); view.spin -= step; view.target += step; }
        view.rotation += (view.target - view.rotation) * (still ? 1 : .14);
        rig.rotation.y = view.rotation;
        rig.position.y = still ? 0 : Math.sin(ambient * .9) * .05;
        for (const item of Object.values(view.guides.items)) {
          const d = item.userData; d.level += (d.target - d.level) * (still ? 1 : .16);
          d.material.opacity = d.level * (.85 + .15 * Math.sin(ambient * 5));
          const grow = .82 + .18 * d.level; item.scale.set(d.base.x * grow, d.base.y, d.base.z * grow); item.visible = d.level > .01;
        }
        view.wobble.value += (.012 + rush * .05 - view.wobble.value) * .1;
      }
      view.squash += (view.squashTarget - view.squash) * .2;
      rig.scale.set(1 + (1 - view.squash) * .25, view.squash, 1);
      for (const drip of view.drips.children) drip.userData.update(ambient);
      view.renderer.render(view.scene, view.camera);
    }
  }
  requestAnimationFrame(frame);

  let active = null;
  return {
    show(name) { stageView?.swap(name, () => { if (active) this.focusField(active); }); },
    showHero(name) { heroView?.swap(name); },
    focusField(field) {
      active = field;
      if (!stageView) return;
      for (const [name, item] of Object.entries(stageView.guides.items)) item.userData.target = name === field ? 1 : 0;
      if (field && stageView.guides.items[field]) {
        const turns = Math.round(stageView.target / (Math.PI * 2)) * Math.PI * 2;
        stageView.target = turns - .3; stageView.velocity = 0;
      }
    },
    celebrate() { rush = 1; if (stageView && !reducedMotion.matches) stageView.spin = Math.PI * 2; },
    turn(delta) { if (stageView) { stageView.target += delta; stageView.velocity = 0; } },
    reset() { if (stageView) { stageView.target = Math.round((stageView.rotation + .35) / (Math.PI * 2)) * Math.PI * 2 - .35; stageView.velocity = 0; } },
    setStep() {}
  };
}
