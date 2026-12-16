import * as THREE from 'three';
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js';

// Кольца рельефа замыкаются по азимуту. Это дальний фон, без коллизий.
function ridge(radius, height, seed, shade, light) {
  const noise = new ImprovedNoise();
  const segments = 720;
  const rows = 15;
  const points = [], indices = [];
  for (let i = 0; i <= segments; i++) {
    const a = i * Math.PI * 2 / segments;
    const x = Math.cos(a), z = Math.sin(a);
    for (let j = 0; j <= rows; j++) {
      const t = j / rows;
      const r = radius * (0.76 + 0.24 * t);
      const n = freq => noise.noise(x * freq, z * freq, seed + t * freq * 0.15);
      const y = height * (0.76 + n(5) * 0.55 + n(16) * 0.34 + n(44) * 0.13 + n(97) * 0.06);
      points.push(x * r, y * t - 0.2, z * r);
      if (!i || !j) continue;
      const k = i * (rows + 1) + j;
      indices.push(k, k - 1, k - rows - 1, k - 1, k - rows - 2, k - rows - 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const colors = new Float32Array(points.length);
  const low = new THREE.Color(shade), high = new THREE.Color(light);
  const color = new THREE.Color();
  const normal = new THREE.Vector3();
  const sun = new THREE.Vector3(0.65, 0.23, -0.72).normalize();
  for (let i = 0; i < points.length / 3; i++) {
    normal.fromBufferAttribute(geo.attributes.normal, i);
    if (normal.y < 0) normal.negate();
    const lit = THREE.MathUtils.smoothstep(normal.dot(sun), -0.1, 0.75);
    const h = Math.max(0, points[3 * i + 1] / height);
    color.copy(low).lerp(high, Math.min(1, h * (0.13 + lit * 0.87))).toArray(colors, 3 * i);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
}

function createScenery() {
  const scenery = new THREE.Group();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(390, 48, 36), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 vDir;
      void main() {
        vec3 dir = normalize(vDir);
        float h = max(0.,dir.y);
        vec3 color = mix(vec3(.48,.32,.28), vec3(.057,.092,.17), smoothstep(.04,.31,h));
        color = mix(color, vec3(.005,.011,.036), smoothstep(.26,.65,h));
        float d = distance(dir, normalize(vec3(-.84,.14,-.55)));
        color += vec3(.58,.24,.065) * .10 / (.1 + d*2.);
        gl_FragColor = vec4(color,1.);
        #include <colorspace_fragment>
      }`,
  }));
  scenery.add(sky, ridge(230, 41, 3, 0x526581, 0xd8b4a2),
    ridge(155, 18, 6, 0x384d68, 0x7286a1), ridge(95, 6, 9, 0x40536c, 0x20324c));
  return scenery;
}


// Пятиметровая плитка с метровыми делениями и отметками на пересечениях.
function gridTexture() {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 1024;
  const ctx = tile.getContext('2d');
  ctx.fillStyle = '#1a2633';
  ctx.fillRect(0, 0, tile.width, tile.height);
  const cell = tile.width / 5;
  for (let i = 0; i <= 5; i++) {
    const x = i * cell;
    ctx.fillStyle = i % 5 === 0 ? '#526479' : '#394858';
    ctx.fillRect(x - 1, 0, 2, tile.height);
    ctx.fillRect(0, x - 1, tile.width, 2);
    ctx.fillStyle = '#7b8fa2';
    for (let j = 0; j <= 5; j++) {
      ctx.fillRect(x - 6, j * cell - 1, 12, 2);
      ctx.fillRect(x - 1, j * cell - 6, 2, 12);
    }
  }
  const map = new THREE.CanvasTexture(tile);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(160, 160);
  map.anisotropy = 8;
  return map;
}

export function createEnvironment(scene) {
  scene.background = new THREE.Color(0x40536c);
  scene.fog = new THREE.FogExp2(scene.background, 0.036);
  scene.add(new THREE.HemisphereLight(0xfffcf6, 0xbfcbd6, 1.65));
  const sun = new THREE.DirectionalLight(0xfff9f1, 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 1, far: 40 });
  sun.shadow.bias = -0.0005;
  scene.add(sun, sun.target);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(800, 800),
    new THREE.MeshBasicMaterial({ map: gridTexture() }),
  );
  ground.rotation.x = -Math.PI / 2;
  const shadow = new THREE.Mesh(ground.geometry, new THREE.ShadowMaterial({ opacity: 0.23 }));
  shadow.position.z = 0.001;
  shadow.receiveShadow = true;
  ground.add(shadow);
  scene.add(ground);
  const scenery = createScenery();
  scene.add(scenery);
  return { sun, ground, scenery };
}
