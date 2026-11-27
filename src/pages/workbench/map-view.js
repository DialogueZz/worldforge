import { mapLimits } from '../../../electron/map-model';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const angle = 32 * Math.PI / 180;
export const mapZoomLimit = { min:mapLimits.minZoom, max:mapLimits.maxZoom };

export function createMapView(stage, plane, doc, signal, paint) {
  const image = plane.querySelector('.map-image');
  const camera = { x:0, y:0, zoom:1, tilted:false, ...doc.mapView };
  if (doc.mode === 'image') camera.tilted = false;
  let baseWidth = 1, baseHeight = 1;
  const dimensions = () => ({ w:baseWidth * camera.zoom, h:baseHeight * camera.zoom });
  const perspective = () => Math.max(900, dimensions().h * 2);

  function repaint() {
    const { w, h } = dimensions();
    plane.style.width = `${w}px`;
    plane.style.height = `${h}px`;
    plane.style.transform = `translate(${camera.x * baseWidth - w / 2}px, ${camera.y * baseHeight - h / 2}px)` +
      (camera.tilted ? ` perspective(${perspective()}px) rotateX(32deg)` : '');
    paint(camera, baseWidth, baseHeight);
  }

  function resize() {
    const { clientWidth:width, clientHeight:height } = stage;
    if (!width || !height) return;
    const ratio = image?.naturalWidth && image.naturalHeight ? image.naturalWidth / image.naturalHeight : 4 / 3;
    const padding = Math.min(24, width * .06, height * .06);
    baseWidth = Math.max(1, Math.min(width - padding * 2, (height - padding * 2) * ratio));
    baseHeight = baseWidth / ratio;
    repaint();
  }

  function relative(clientX, clientY) {
    const bounds = stage.getBoundingClientRect();
    return { x:clientX - bounds.left - stage.clientWidth / 2, y:clientY - bounds.top - stage.clientHeight / 2 };
  }

  function point(clientX, clientY, constrain = false) {
    const { w, h } = dimensions();
    const relativePoint = relative(clientX, clientY);
    let x = relativePoint.x - camera.x * baseWidth;
    let y = relativePoint.y - camera.y * baseHeight;
    if (camera.tilted) {
      const depth = perspective();
      y /= Math.cos(angle) + y * Math.sin(angle) / depth;
      x *= 1 - y * Math.sin(angle) / depth;
    }
    x = 50 + x / w * 100;
    y = 50 + y / h * 100;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    if (constrain) return { x:clamp(x, 0, 100), y:clamp(y, 0, 100) };
    return x >= 0 && x <= 100 && y >= 0 && y <= 100 ? { x, y } : null;
  }

  function move(x, y) {
    const { w, h } = dimensions();
    const maxX = Math.max(0, (w + stage.clientWidth) / 2 - 30) / baseWidth;
    const maxY = Math.max(0, (h + stage.clientHeight) / 2 - 30) / baseHeight;
    camera.x = clamp(x, -maxX, maxX);
    camera.y = clamp(y, -maxY, maxY);
    repaint();
  }

  function zoom(value, cursor) {
    const anchor = cursor && point(cursor.clientX, cursor.clientY);
    camera.zoom = clamp(value, mapZoomLimit.min, mapZoomLimit.max);
    if (anchor) {
      const { w, h } = dimensions();
      let x = (anchor.x - 50) / 100 * w, y = (anchor.y - 50) / 100 * h;
      if (camera.tilted) {
        const factor = 1 / (1 - y * Math.sin(angle) / perspective());
        x *= factor;
        y *= factor * Math.cos(angle);
      }
      const target = relative(cursor.clientX, cursor.clientY);
      move((target.x - x) / baseWidth, (target.y - y) / baseHeight);
    } else move(camera.x, camera.y);
  }

  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  image?.addEventListener('load', resize, { signal });
  signal.addEventListener('abort', () => observer.disconnect(), { once:true });
  resize();
  return {
    camera, point, zoom,
    pan(from, dx, dy) { move(from.x + dx / baseWidth, from.y + dy / baseHeight); },
    fit() { camera.zoom = 1; move(0, 0); },
    tilt() { camera.tilted = !camera.tilted; repaint(); },
    aspect() { return baseHeight / baseWidth; },
  };
}

export function mapLegDistance(from, to, widthKm, aspect) {
  return Math.hypot(to.x - from.x, (to.y - from.y) * aspect) * widthKm / 100;
}
