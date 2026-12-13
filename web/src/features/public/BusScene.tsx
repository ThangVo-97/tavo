import { useEffect, useRef } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/*
 * Cảnh 3D ở đầu trang giới thiệu nhà xe: xe khách hai tầng chạy trên đường lúc chạng vạng.
 * Cuộn trang thì camera xoay từ góc 3/4 phía trước sang ngang thân xe; rê chuột thì cảnh nghiêng nhẹ theo.
 * Màu lấy từ biến CSS --scene-* trong index.css. Tải riêng (lazy) nên app nhân viên không phải tải three.js.
 * Chỉ vẽ khi cảnh đang trong màn hình; người dùng tắt chuyển động thì vẽ một khung hình đứng yên.
 */

const L = 12; // dài thân xe (m)
const W = 2.5; // rộng
const WHEEL_R = 0.52;
const AXLES = [4.0, -2.9, -4.2];

const cssColor = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "gray";
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Chữ vẽ lên canvas làm vân bề mặt (tên nhà xe trên thân, bảng tuyến trên kính lái). */
function textTexture(text: string, { color, bg, weight = 800, w = 2048, h = 224 }: { color: string; bg?: string; weight?: number; w?: number; h?: number }) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  if (bg) {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
  }
  let size = h * 0.72;
  const font = (s: number) => `${weight} ${s}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`;
  g.font = font(size);
  while (g.measureText(text).width > w * 0.94 && size > 10) g.font = font((size -= 4));
  g.fillStyle = color;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, w / 2, h / 2 + size * 0.04);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Mặt đường nhựa: hạt sần, vạch biên liền, vạch giữa đứt. */
function roadTexture() {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = cssColor("--scene-road");
  g.fillRect(0, 0, 1024, 256);
  const grain = [cssColor("--scene-grain-light"), cssColor("--scene-grain-dark")];
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = grain[i % 2];
    g.fillRect(Math.random() * 1024, Math.random() * 256, 2, 2);
  }
  g.fillStyle = cssColor("--scene-line");
  g.fillRect(0, 14, 1024, 7);
  g.fillRect(0, 235, 1024, 7);
  for (let x = 0; x < 1024; x += 341) g.fillRect(x, 124, 190, 8);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Quầng sáng chân trời phía sau xe. */
function glowTexture(color: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, color);
  grad.addColorStop(1, "transparent");
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export default function BusScene({ name, sign, className = "" }: { name: string; sign: string; className?: string }) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch {
      return; // máy không có WebGL: để nguyên nền
    }
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const small = matchMedia("(max-width: 767px)").matches;
    renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.75 : 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const canvas = renderer.domElement;
    canvas.style.cssText = "display:block;width:100%;height:100%;opacity:0;transition:opacity 0.9s ease-out";
    el.appendChild(canvas);

    const C = (n: string) => new THREE.Color(cssColor(n));
    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(C("--scene-fog"), 24, 62);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;

    // ---------- ánh sáng chạng vạng: trời lạnh, nắng ấm thấp, viền cam phía sau ----------
    scene.add(new THREE.HemisphereLight(C("--scene-sky"), C("--scene-ground"), 0.55));
    const sun = new THREE.DirectionalLight(C("--scene-sun"), 2.2);
    sun.position.set(9, 13, 11);
    sun.castShadow = true;
    sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
    Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 9, bottom: -9, near: 1, far: 45 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    scene.add(sun);
    const rim = new THREE.DirectionalLight(C("--color-brand-400"), 1.6);
    rim.position.set(-12, 5, -8);
    scene.add(rim);

    // ---------- vật liệu ----------
    const paint = new THREE.MeshPhysicalMaterial({ color: C("--scene-body"), metalness: 0.35, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06 });
    const brand = new THREE.MeshPhysicalMaterial({ color: C("--color-brand-500"), metalness: 0.3, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08 });
    const brandLight = new THREE.MeshPhysicalMaterial({ color: C("--color-brand-400"), metalness: 0.3, roughness: 0.32, clearcoat: 1 });
    const glass = new THREE.MeshPhysicalMaterial({ color: C("--scene-glass"), metalness: 1, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.4 });
    const trim = new THREE.MeshStandardMaterial({ color: C("--scene-trim"), roughness: 0.6, metalness: 0.2 });
    const tire = new THREE.MeshStandardMaterial({ color: C("--scene-tire"), roughness: 0.92 });
    const chrome = new THREE.MeshStandardMaterial({ color: C("--scene-rim"), metalness: 1, roughness: 0.22 });
    const head = new THREE.MeshStandardMaterial({ color: C("--scene-headlight"), emissive: C("--scene-headlight"), emissiveIntensity: 3 });
    const tail = new THREE.MeshStandardMaterial({ color: C("--scene-taillight"), emissive: C("--scene-taillight"), emissiveIntensity: 2.2 });
    const lamp = new THREE.MeshStandardMaterial({ color: C("--scene-lamp"), emissive: C("--scene-lamp"), emissiveIntensity: 2.5 });

    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, shadow = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = shadow;
      m.receiveShadow = shadow;
      parent.add(m);
      return m;
    };
    const both = (fn: (s: 1 | -1) => void) => { fn(1); fn(-1); };

    // ---------- xe ----------
    const bus = new THREE.Group();
    scene.add(bus);
    const body = new THREE.Group(); // thân nhún theo nhíp, bánh xe thì không
    bus.add(body);

    // thân trên (hai tầng giường) và váy thân giữa các hốc bánh
    add(body, new RoundedBoxGeometry(L, 2.9, W, 5, 0.32), paint, 0, 2.45, 0);
    const skirts: [number, number][] = [[-5.96, -4.9], [-2.2, 3.3], [4.7, 5.96]];
    for (const [a, b] of skirts) {
      add(body, new RoundedBoxGeometry(b - a, 0.74, W - 0.06, 3, 0.16), paint, (a + b) / 2, 0.68, 0);
      add(body, new THREE.BoxGeometry(b - a - 0.1, 0.08, W - 0.02), trim, (a + b) / 2, 1.04, 0); // nẹp chống trầy
    }
    // hốc bánh tối để không nhìn xuyên gầm
    add(body, new THREE.BoxGeometry(1.4, 0.78, W - 0.5), trim, 4.0, 0.7, 0, false);
    add(body, new THREE.BoxGeometry(2.7, 0.78, W - 0.5), trim, -3.55, 0.7, 0, false);

    // kính hai tầng, chia ô bằng trụ
    const side = W / 2 + 0.01;
    const band = (y0: number, y1: number, x0: number, x1: number) => {
      both((s) => {
        add(body, new THREE.BoxGeometry(x1 - x0, y1 - y0, 0.03), glass, (x0 + x1) / 2, (y0 + y1) / 2, s * side, false);
        for (let x = x0 + 1.45; x < x1 - 0.3; x += 1.45) add(body, new THREE.BoxGeometry(0.09, y1 - y0 + 0.02, 0.05), paint, x, (y0 + y1) / 2, s * (side + 0.01), false);
      });
    };
    band(1.42, 2.2, -5.3, 4.4);
    band(2.56, 3.44, -5.3, 4.4);
    // cửa lên xuống phía phải (-z)
    add(body, new THREE.BoxGeometry(0.95, 2.6, 0.03), glass, 5.1, 1.75, -side, false);
    // sọc thương hiệu: dưới kính và giữa hai tầng
    both((s) => {
      add(body, new THREE.BoxGeometry(L - 0.7, 0.16, 0.02), brand, 0, 1.22, s * (side + 0.004), false);
      add(body, new THREE.BoxGeometry(L - 0.9, 0.1, 0.02), brandLight, -0.1, 2.38, s * (side + 0.004), false);
    });

    // tên nhà xe trên váy thân, hai bên (bên trái quay ngược để chữ đọc xuôi)
    const nameTex = textTexture(name.toUpperCase(), { color: cssColor("--scene-text") });
    const nameMat = new THREE.MeshStandardMaterial({ map: nameTex, transparent: true, roughness: 0.4 });
    const skirtSide = (W - 0.06) / 2 + 0.004;
    both((s) => {
      const m = add(body, new THREE.PlaneGeometry(4.8, 0.52), nameMat, 0.55, 0.68, s * skirtSide, false);
      if (s < 0) m.rotation.y = Math.PI;
    });

    // đầu xe: kính lái, bảng tuyến, đèn pha, cản, gương
    add(body, new THREE.BoxGeometry(0.03, 2.12, 1.86), glass, L / 2 + 0.012, 2.46, 0, false);
    const signTex = textTexture(sign.toUpperCase(), { color: cssColor("--color-brand-400"), bg: cssColor("--scene-sign"), weight: 700, w: 1024, h: 160 });
    const signMesh = add(body, new THREE.PlaneGeometry(1.7, 0.27), new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false }), L / 2 + 0.03, 3.33, 0, false);
    signMesh.rotation.y = Math.PI / 2;
    both((s) => {
      add(body, new THREE.BoxGeometry(0.06, 0.16, 0.5), head, 5.97, 0.8, s * 0.8, false);
      add(body, new THREE.BoxGeometry(0.5, 0.05, 0.05), trim, 6.18, 3.25, s * 1.32);
      add(body, new THREE.BoxGeometry(0.08, 0.46, 0.2), trim, 6.42, 2.98, s * 1.46);
      add(body, new THREE.BoxGeometry(0.05, 0.62, 0.18), tail, -5.97, 0.82, s * 1.0, false);
    });
    add(body, new THREE.BoxGeometry(0.14, 0.24, W - 0.1), trim, 5.99, 0.42, 0);
    add(body, new THREE.BoxGeometry(0.14, 0.24, W - 0.1), trim, -5.99, 0.42, 0);
    add(body, new THREE.BoxGeometry(0.03, 0.8, 1.8), glass, -L / 2 - 0.012, 3.0, 0, false);
    // cục lạnh trên nóc
    add(body, new RoundedBoxGeometry(3, 0.28, 1.7, 3, 0.1), paint, 0.5, 4.0, 0);

    // đèn pha rọi xuống mặt đường
    both((s) => {
      const beam = new THREE.SpotLight(C("--scene-headlight"), 45, 26, 0.4, 0.7, 1.4);
      beam.position.set(6.1, 0.8, s * 0.8);
      beam.target.position.set(18, 0, s * 0.5);
      body.add(beam, beam.target);
    });

    // bánh xe: lốp, mâm, nan để thấy quay
    const wheels: THREE.Group[] = [];
    const tireGeo = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.34, 40).rotateX(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.36, 28).rotateX(Math.PI / 2);
    const spokeGeo = new THREE.BoxGeometry(0.07, 0.52, 0.02);
    for (const x of AXLES) {
      both((s) => {
        const w = new THREE.Group();
        w.position.set(x, WHEEL_R, s * (W / 2 - 0.2));
        add(w, tireGeo, tire, 0, 0, 0);
        add(w, rimGeo, chrome, 0, 0, 0);
        for (let k = 0; k < 5; k++) add(w, spokeGeo, trim, 0, 0, s * 0.19, false).rotation.z = (k * Math.PI * 2) / 5;
        bus.add(w);
        wheels.push(w);
      });
    }

    // ---------- đường, nền, cột đèn, quầng sáng chân trời ----------
    const road = roadTexture();
    const ROAD_LEN = 160;
    const TILE = 13;
    road.repeat.set(ROAD_LEN / TILE, 1);
    const roadMesh = add(scene, new THREE.PlaneGeometry(ROAD_LEN, 9), new THREE.MeshStandardMaterial({ map: road, roughness: 0.82 }), 0, 0, -0.6);
    roadMesh.rotation.x = -Math.PI / 2;
    roadMesh.castShadow = false;
    const ground = add(scene, new THREE.PlaneGeometry(320, 320), new THREE.MeshStandardMaterial({ color: C("--scene-ground"), roughness: 1 }), 0, -0.02, 0);
    ground.rotation.x = -Math.PI / 2;
    ground.castShadow = false;

    const posts: THREE.Group[] = [];
    const poleGeo = new THREE.CylinderGeometry(0.06, 0.09, 5.4, 10);
    for (let x = -56; x <= 56; x += 14) {
      const p = new THREE.Group();
      p.position.set(x, 0, -5.8);
      add(p, poleGeo, trim, 0, 2.7, 0);
      add(p, new THREE.BoxGeometry(0.06, 0.06, 1.5), trim, 0, 5.35, 0.7);
      add(p, new THREE.BoxGeometry(0.24, 0.08, 0.55), lamp, 0, 5.3, 1.3, false);
      scene.add(p);
      posts.push(p);
    }
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(cssColor("--color-brand-500")), transparent: true, opacity: 0.55, depthWrite: false, fog: false }));
    glow.position.set(-14, 5, -48);
    glow.scale.set(90, 34, 1);
    scene.add(glow);

    // ---------- camera, cuộn trang, con trỏ ----------
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 220);
    const target = new THREE.Vector3();
    const section = (el.closest("section") as HTMLElement | null) ?? el;
    const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
    let progress = 0;
    let speed = 9;
    let boost = 0;
    let lastY = window.scrollY;
    let aspect = 1;

    const place = (dt: number) => {
      const r = section.getBoundingClientRect();
      const p = clamp(-r.top / Math.max(1, r.height * 0.8), 0, 1);
      const k = Math.min(1, dt * 6);
      progress += (p - progress) * k;
      pointer.sx += (pointer.x - pointer.sx) * Math.min(1, dt * 3);
      pointer.sy += (pointer.y - pointer.sy) * Math.min(1, dt * 3);
      // lùi camera vừa đủ để cả xe (span mét theo chiều ngang) nằm trong khung, khung hẹp (điện thoại) thì lùi xa hơn
      const span = (aspect < 1 ? 12.8 : 16) + progress * 1.5;
      const hHalf = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * aspect);
      const radius = span / 2 / Math.tan(hHalf);
      const az = THREE.MathUtils.degToRad(34 + progress * 52 + pointer.sx * 7);
      const height = 2.4 + radius * 0.12 - progress * 1.4 + pointer.sy * 0.6;
      camera.position.set(Math.cos(az) * radius, height, Math.sin(az) * radius);
      target.set(0.4 - progress * 0.6, 1.7, 0);
      camera.lookAt(target);
    };

    let t = 0;
    const update = (dt: number) => {
      t += dt;
      boost *= Math.pow(0.04, dt);
      speed = 9 + boost;
      const d = speed * dt;
      road.offset.x += d / TILE;
      for (const w of wheels) w.rotation.z -= d / WHEEL_R;
      for (const p of posts) {
        p.position.x -= d;
        if (p.position.x < -60) p.position.x += 126;
      }
      body.position.y = Math.sin(t * 2.1) * 0.016 + Math.sin(t * 5.3) * 0.006;
      body.rotation.z = Math.sin(t * 1.7) * 0.004 - Math.min(boost, 20) * 0.0006;
      bus.position.x = progress * 1.4;
      place(dt);
    };

    const render = () => {
      renderer.render(scene, camera);
      canvas.style.opacity = "1";
    };

    const resize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (!w || !h) return;
      aspect = w / h;
      renderer.setSize(w, h, false);
      camera.aspect = aspect;
      // khung rộng (máy tính): mép trái mờ dưới chữ, đẩy xe sang phải cho khỏi chồng lên chữ
      const shift = aspect > 1.05 ? Math.round(w * 0.09) : 0;
      if (shift) camera.setViewOffset(w, h, -shift, 0, w, h);
      else camera.clearViewOffset();
      camera.updateProjectionMatrix();
      if (reduce || !raf) { place(1); render(); }
    };

    let raf = 0;
    let last = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      update(dt);
      render();
    };
    const start = () => {
      if (raf || reduce || document.hidden) return;
      last = performance.now();
      raf = requestAnimationFrame(loop);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };

    let onScreen = false;
    const io = new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; if (onScreen) start(); else stop(); });
    io.observe(el);
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    const onVisibility = () => (document.hidden ? stop() : onScreen && start());
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      pointer.x = (e.clientX / innerWidth) * 2 - 1;
      pointer.y = (e.clientY / innerHeight) * 2 - 1;
    };
    const onScroll = () => {
      const y = window.scrollY;
      boost = Math.min(28, boost + Math.abs(y - lastY) * 0.05);
      lastY = y;
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    resize();

    return () => {
      stop();
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("scroll", onScroll);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
        for (const mat of mats) {
          (mat as THREE.MeshStandardMaterial).map?.dispose();
          mat.dispose();
        }
      });
      env.dispose();
      pmrem.dispose();
      renderer.dispose();
      canvas.remove();
    };
  }, [name, sign]);

  return <div ref={box} className={className} aria-hidden />;
}
