import {
  Box3, Color, DirectionalLight, Group, HemisphereLight, LoadingManager, Mesh, MeshStandardMaterial,
  PerspectiveCamera, Points, PointsMaterial, Scene, Vector3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { modelFormats, modelSizeLimit } from '../../../electron/workbench-tools';

const offlineError = '模型引用了外部文件。请导出自包含 GLB，或把纹理和缓冲区嵌入模型后重试。';
const externalTexture = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jGioAAAAASUVORK5CYII=';
const mime = {
  glb: 'model/gltf-binary', gltf: 'model/gltf+json', fbx: 'application/octet-stream',
  obj: 'text/plain', stl: 'model/stl', ply: 'application/octet-stream',
};
const pendingImports = new WeakMap();

function readBytes(asset) {
  const decoded = atob(asset.data);
  const bytes = new Uint8Array(decoded.length);
  for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
  return bytes.buffer;
}

function gltfResources(data) {
  if (new DataView(data).getUint32(0, true) !== 0x46546c67) return JSON.parse(new TextDecoder().decode(data));
  const length = new DataView(data).getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, length)));
}

async function loadObject(asset) {
  const data = readBytes(asset);
  let missingTexture = false;
  const manager = new LoadingManager();
  manager.setURLModifier(url => {
    if (/^blob:/.test(url) || /^data:(?:image\/(?:png|jpeg|webp|gif|bmp)|application\/(?:octet-stream|gltf-buffer));base64,/i.test(url)) return url;
    // Never let imported files initiate network or local filesystem reads.
    missingTexture = true;
    return externalTexture;
  });
  let object;
  if (asset.format === 'glb' || asset.format === 'gltf') {
    const resources = gltfResources(data);
    if ([...(resources.buffers ?? []), ...(resources.images ?? [])].some(item => item.uri && !/^data:/i.test(item.uri))) throw new Error(offlineError);
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
    const loader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
    object = (await loader.parseAsync(data, '')).scene;
  } else if (asset.format === 'fbx') {
    const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
    object = new FBXLoader(manager).parse(data, '');
  } else if (asset.format === 'obj') {
    const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js');
    const source = new TextDecoder().decode(data);
    object = new OBJLoader(manager).parse(source);
    missingTexture = /^\s*mtllib\s/m.test(source);
  } else {
    const geometry = asset.format === 'stl'
      ? new (await import('three/addons/loaders/STLLoader.js')).STLLoader(manager).parse(data)
      : new (await import('three/addons/loaders/PLYLoader.js')).PLYLoader(manager).parse(data);
    const vertexColors = geometry.hasAttribute('color');
    if (asset.format === 'ply' && !geometry.index) {
      object = new Points(geometry, new PointsMaterial({ color: 0xb5cbaa, vertexColors, size: 0.025 }));
    } else {
      if (!geometry.hasAttribute('normal')) geometry.computeVertexNormals();
      object = new Mesh(geometry, new MeshStandardMaterial({ color: 0xb5cbaa, vertexColors, roughness: 0.75 }));
    }
  }
  const bounds = new Box3().setFromObject(object);
  const size = bounds.getSize(new Vector3()).length();
  if (!Number.isFinite(size) || size <= 0) {
    disposeObject(object);
    throw new Error('这个文件中没有可显示的 3D 几何体。');
  }
  return { object, bounds, size, missingTexture };
}

function disposeObject(object) {
  const disposed = new Set();
  const dispose = value => {
    if (!value || disposed.has(value)) return;
    disposed.add(value);
    value.dispose();
  };
  object.traverse(node => {
    dispose(node.geometry);
    dispose(node.skeleton);
    for (const material of [node.material].flat().filter(Boolean)) {
      for (const value of Object.values(material)) {
        if (!value?.isTexture || disposed.has(value)) continue;
        if (typeof ImageBitmap !== 'undefined' && value.image instanceof ImageBitmap && !disposed.has(value.image)) {
          disposed.add(value.image);
          value.image.close();
        }
        dispose(value);
      }
      dispose(material);
    }
  });
}

function preview(stage, model) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const display = renderer.domElement;
  display.tabIndex = 0;
  display.setAttribute('aria-label', '3D 模型预览，方向键平移');
  stage.append(display);
  const scene = new Scene();
  scene.background = new Color('#1c2724');
  scene.add(new HemisphereLight(0xf3f7ff, 0x54524d, 2.2));
  const key = new DirectionalLight(0xffebd1, 2.4);
  key.position.set(3, 4, 5);
  scene.add(key);
  const fill = new DirectionalLight(0xd7e9ff, 0.9);
  fill.position.set(-3, 1, -4);
  scene.add(fill);
  const root = new Group();
  const center = model.bounds.getCenter(new Vector3());
  root.add(model.object);
  root.scale.setScalar(2 / model.size);
  root.position.copy(center).multiplyScalar(-2 / model.size);
  scene.add(root);

  const camera = new PerspectiveCamera(40, 1, 0.005, 100);
  const controls = new OrbitControls(camera, display);
  controls.minDistance = 0.1;
  controls.maxDistance = 30;
  controls.listenToKeyEvents(display);
  const draw = () => { renderer.render(scene, camera); };
  const reset = () => {
    const ratio = Math.max(0.2, Math.min(1, camera.aspect));
    camera.position.set(2.5, 1.65, 3.1).multiplyScalar(1 / ratio);
    controls.target.set(0, 0, 0);
    controls.update();
    draw();
  };
  controls.addEventListener('change', draw);
  const resize = () => {
    const { width, height } = stage.getBoundingClientRect();
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    draw();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  resize();
  reset();
  return {
    reset,
    destroy() {
      observer.disconnect();
      controls.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      display.remove();
    },
  };
}

function readAsset(file) {
  const format = file.name.split('.').pop()?.toLowerCase();
  if (!modelFormats.includes(format) || !file.size || file.size > modelSizeLimit) {
    throw new Error('请选择不超过 20 MB 的 GLB、GLTF、FBX、OBJ、STL 或 PLY 文件。');
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name.slice(0, 255), format, data: reader.result.split(',')[1] });
    reader.onerror = () => reject(new Error('无法读取模型文件。'));
    reader.readAsDataURL(file);
  });
}

export function bindModelViewer(root, doc, ctx) {
  const file = root.querySelector('[data-model-file]');
  const stage = root.querySelector('[data-model-stage]');
  const status = root.querySelector('[data-model-status]');
  const reset = root.querySelector('[data-model-reset]');
  const download = root.querySelector('[data-model-download]');
  let loaded, viewport;
  const dispose = () => {
    viewport?.destroy();
    if (loaded) disposeObject(loaded.object);
    viewport = loaded = undefined;
  };
  ctx.signal.addEventListener('abort', dispose, { once: true });
  const show = model => {
    if (ctx.signal.aborted || !root.isConnected) { disposeObject(model.object); return; }
    dispose();
    loaded = model;
    reset.disabled = true;
    try {
      viewport = preview(stage, model);
      reset.disabled = false;
      status.textContent = model.missingTexture ? '已加载几何体，外部贴图未读取。' : '';
    } catch {
      status.textContent = '当前窗口无法启动 WebGL。原文件仍可下载。';
    }
    status.hidden = !status.textContent;
  };
  reset.disabled = true;
  reset.onclick = () => viewport?.reset();
  download.onclick = () => {
    const asset = doc.asset;
    if (!asset) return;
    const url = URL.createObjectURL(new Blob([readBytes(asset)], { type: mime[asset.format] }));
    const link = document.createElement('a');
    link.href = url;
    link.download = asset.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const initialAsset = doc.asset;
  if (initialAsset) void loadObject(initialAsset).then(model => {
    if (doc.asset === initialAsset) show(model);
    else disposeObject(model.object);
  }).catch(() => {
    if (doc.asset === initialAsset && root.isConnected) status.textContent = '无法预览这个文件，可下载原文件或更换模型。';
  });

  file.onchange = () => {
    const selected = file.files[0];
    file.value = '';
    if (!selected || file.disabled) return;
    const request = {};
    pendingImports.set(doc, request);
    file.disabled = true;
    status.hidden = false;
    status.textContent = '正在读取模型…';
    const save = async () => {
      try {
        const asset = await readAsset(selected);
        const model = await loadObject(asset);
        disposeObject(model.object);
        if (pendingImports.get(doc) !== request) return;
        doc.asset = asset;
        ctx.touch(doc);
        if (!ctx.signal.aborted) ctx.render();
      } catch (error) {
        if (!ctx.signal.aborted) {
          status.hidden = false;
          status.textContent = error.message === offlineError || error.message?.startsWith('请选择') ||
            error.message?.startsWith('这个文件') ? error.message : '无法读取这个模型，请检查文件格式或重新导出。';
        }
      } finally {
        if (pendingImports.get(doc) === request) pendingImports.delete(doc);
        file.disabled = false;
      }
    };
    void ctx.track(save());
  };
  file.disabled = false;
}
