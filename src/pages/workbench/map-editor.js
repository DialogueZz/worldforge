import { icon } from './icons.js';
import { uid } from './store.js';
import { createMapView, mapLegDistance, mapZoomLimit } from './map-view.js';
import { createMapTerrain } from './map-terrain.js';
import { paintBiomeSwatches } from './map-materials.js';
import { erasedAt, hitsErasedObject } from './map-erase.js';
import { defaultMapLayer as defaultLayer, mapBiomes, mapElevationTools, mapLimits, mapPinIcons, mapRiverTools,
  mapTemplates, mapTerrainDefaults, routePace as travelPaces, routeSpeed as travelSpeeds } from '../../../electron/map-model';

const { features:maxFeatures, points:maxPoints } = mapLimits;
const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));
const label = (name, preset) => `<option value="${escape(name)}"${preset === name ? ' selected' : ''}>${escape(name)}</option>`;
const button = (command, title, extra = '') => `<button type="button" data-map-action="${command}" ${extra}>${title}</button>`;
const modes = { select:['选择','V','cursor'], pan:['平移','H','hand'], place:['地点','S','pin'], label:['标签','T','text'],
  road:['路径','L','path'], river:['河流','R','water'], region:['区域','Z','region'], biome:['生物群落','B','leaf'],
  elevation:['海拔','E','mountains'], erase:['擦除','X','eraser'], route:['旅行路线','D','path'], measure:['测距','M','ruler'] };
const navigationTools = ['select', 'pan'];
const editTools = ['erase', 'biome', 'elevation', 'river', 'road', 'place', 'region', 'label'];
const imageTools = ['place', 'road', 'region', 'label'];
const imageShapes = ['road', 'region', 'label', 'route'];
const travelTools = ['route', 'measure'];
const paths = new Set(['road', 'river', 'region', 'route', 'measure']);
const brushes = new Set(['biome', 'elevation', 'erase']);
const regionColors = ['#cc6247','#4385c8','#378f77','#916ac2','#c8952d','#be5f87'];
const range = (title, key, value, min, max, suffix = '%', step = 1) => `<label class="map-range">${title}
  <input type="range" name="${key}" data-map-range="${key}" min="${min}" max="${max}" step="${step}" value="${value}">
  <output data-map-value-for="${key}" data-unit="${suffix}">${value}${suffix}</output></label>`;
const format = new Intl.NumberFormat('zh-CN', { maximumFractionDigits:1 });
const activeId = item => item.layerId ?? defaultLayer;

const templatePreviews = new Map();

function mapChoices() {
  return `<div class="map-options">
    <button type="button" data-map-mode="blank"><div class="map-thumbnail blank-thumbnail">${icon('plus')}</div><strong>创建地图</strong><small>从空白开始</small></button>
    <button type="button" data-map-template-toggle aria-expanded="false"><div class="map-thumbnail" data-map-template-preview="terrain-island"></div><strong>使用模板</strong><small>选择预设地形</small></button>
    <label><div class="map-thumbnail upload-thumbnail">${icon('image')}<span>JPG / PNG / WEBP</span></div><strong>使用图片</strong><input type="file" accept="image/*" data-map-image hidden></label>
  </div><div class="map-options map-template-options" data-map-templates aria-label="地图模板" role="group" hidden>
    ${Object.entries(mapTemplates).map(([id,name]) =>
      `<button type="button" data-map-mode="${id}"><div class="map-thumbnail" data-map-template-preview="${id}"></div><strong>${name}</strong></button>`).join('')}
  </div><p data-map-notice role="status"></p>`;
}

function paintTemplatePreviews(container, signal) {
  for (const thumbnail of container.querySelectorAll('[data-map-template-preview]:empty')) {
    const mode = thumbnail.dataset.mapTemplatePreview;
    if (!templatePreviews.has(mode)) {
      const canvas = document.createElement('canvas');
      thumbnail.append(canvas);
      const surface = createMapTerrain(canvas,thumbnail,{ mode },signal,() => {},176);
      surface.rebuild([]);
      templatePreviews.set(mode,canvas.toDataURL());
      canvas.remove();
    }
    const preview = new Image();
    preview.alt = '';
    preview.src = templatePreviews.get(mode);
    thumbnail.append(preview);
  }
}

export function renderMapEditor(doc, state, terrain) {
  if (!doc.mode) return `<div class="map-setup editor-setup"><div class="setup-symbol">${icon('map')}</div><h2>创建地图</h2>
    ${mapChoices()}<div class="setup-note">${icon('pin')}创建后可添加地点、路线和其他标注。</div></div>`;
  const imageMap = doc.mode === 'image';
  const otherMaps = state.docs.filter(item => item.kind === 'map' && item.id !== doc.id);
  const created = doc.mode === 'image' ? `<img class="map-image" src="${escape(doc.image)}" alt="地图底图" draggable="false">`
    : doc.mode === 'blank' || Object.hasOwn(mapTemplates,doc.mode) ? '' : terrain(doc.id, doc.mode);
  return `<div class="map-editor map-workspace${imageMap ? ' map-image-workspace' : ''}">
    ${imageMap ? '' : `<div class="map-top">
      <div class="map-mode-switch" role="group" aria-label="地图模式">
        ${button('edit','绘制地图',`aria-pressed="${doc.mapMode !== 'travel'}"`)}${button('travel','旅行规划',`aria-pressed="${doc.mapMode === 'travel'}"`)}
      </div>
      <div class="map-document-actions">
        ${otherMaps.length ? `<select data-map-switch aria-label="切换地图"><option value="">切换地图</option>${otherMaps.map(item => `<option value="${escape(item.id)}">${escape(item.title)}</option>`).join('')}</select>` : ''}
        ${button('base','更换底图')}${button('scale','比例设置')}${button('new-map',icon('plus') + '<span>新建地图</span>')}
      </div>
    </div>`}
    <div class="map-content">
      <div class="map-stage" data-map-stage tabindex="0" aria-label="地图画布">
        <div class="map-plane${doc.mode === 'blank' ? ' map-paper-grid' : ''}">
          ${created}
          ${imageMap ? '' : `<canvas class="map-terrain-surface" data-map-terrain aria-hidden="true"></canvas>
          <div class="map-cloud-overlay" aria-hidden="true"></div>`}
          <svg class="map-annotations" viewBox="0 0 100 100" preserveAspectRatio="none" aria-label="地图标注">
            <g data-map-geometry></g><g data-map-draft aria-hidden="true"></g>
          </svg>
          <div class="map-marker-layer" data-map-points></div>
        </div>
      </div>
      <aside class="map-layers" data-map-layers aria-label="地图图层" hidden></aside>
    </div>
    <div class="map-tool-area">
      <div class="map-tool-options" data-map-options></div>
      <div class="map-tools" data-map-tools role="group" aria-label="地图工具"></div>
    </div>
    <div class="map-bottom">
      <p data-map-status role="status" aria-live="polite"></p>
      <div class="map-view-controls" role="group" aria-label="地图视图">
        <span class="map-distance-scale" data-map-scale-bar hidden><i></i><span></span></span>
        ${imageMap ? '' : `${button('zoom-out','−','aria-label="缩小地图"')}
        <input type="range" min="${mapZoomLimit.min * 100}" max="${mapZoomLimit.max * 100}" step="1" value="100" aria-label="调整地图缩放" data-map-zoom-input>
        ${button('zoom-in','＋','aria-label="放大地图"')}`}
        <output data-map-zoom aria-label="地图缩放"></output>
        ${imageMap ? '' : button('fit','适应视口') + button('tilt','倾斜','aria-label="倾斜视角" aria-pressed="false"')}
      </div>
    </div>
  </div>`;
}

function bindChoices(container, doc, ctx, imageData, close = () => {}) {
  const input = container.querySelector('[data-map-image]');
  const buttons = container.querySelectorAll('[data-map-mode], [data-map-template-toggle]');
  const template = container.querySelector('[data-map-template-toggle]');
  const previews = container.querySelector('[data-map-templates]');
  const notice = container.querySelector('[data-map-notice]');
  const apply = (mode, image = '') => {
    doc.mode = mode;
    doc.image = image;
    if (doc.mapView) doc.mapView = { ...doc.mapView, x:0, y:0, zoom:1 };
    ctx.touch(doc);
    close();
    ctx.render();
  };
  container.querySelectorAll('[data-map-mode]').forEach(control => { control.onclick = () => apply(control.dataset.mapMode); });
  if (template) {
    paintTemplatePreviews(template,ctx.signal);
    template.onclick = () => {
      previews.hidden = !previews.hidden;
      template.setAttribute('aria-expanded',String(!previews.hidden));
      if (!previews.hidden) paintTemplatePreviews(previews,ctx.signal);
    };
  }
  input.onchange = () => {
    const file = input.files[0];
    if (!file || input.disabled) return;
    input.disabled = true;
    buttons.forEach(control => { control.disabled = true; });
    notice.textContent = '正在读取底图…';
    void ctx.track((async () => {
      try {
        const image = await imageData(file);
        if (input.isConnected && !ctx.signal.aborted) apply('image', image);
      } catch {
        if (input.isConnected) notice.textContent = '无法读取底图。请选择 8 MB 以内的有效图片。';
      } finally {
        input.value = '';
        input.disabled = false;
        buttons.forEach(control => { control.disabled = false; });
      }
    })());
  };
}

function drawShape(feature, project, interactive = false, mask = '') {
  if (feature.biome || feature.elevationTool || feature.kind === 'erase') return '';
  const projected = feature.points.map(project);
  const points = projected.map(point => `${point.x},${point.y}`).join(' ');
  const name = escape(feature.title || modes[feature.kind]?.[0] || '湖泊');
  const data = interactive ? ` data-map-feature="${escape(feature.id)}" tabindex="0" role="button" aria-label="${name}"` : '';
  const shape = data + (mask ? ` mask="url(#${mask})"` : '');
  const title = mask ? '' : `<title>${name}</title>`;
  if (feature.kind === 'region' && feature.points.length >= 3) return `<polygon${shape} class="map-shape map-region" points="${points}" fill="${feature.color}" fill-opacity="${(feature.strength ?? 25)/100}" stroke="${feature.color}">${title}</polygon>`;
  if (feature.kind === 'lake') return `<ellipse${shape} class="map-shape map-lake" cx="${projected[0].x}" cy="${projected[0].y}" rx="${feature.width/2}" ry="${feature.width*.37}" fill="${feature.color}" stroke="#b0d4d7">${title}</ellipse>`;
  if (brushes.has(feature.kind)) {
    if (feature.points.length === 1) {
      const first = projected[0];
      return `<circle${shape} class="map-brush" cx="${first.x}" cy="${first.y}" r="${feature.width / 2}" fill="${feature.color}">${title}</circle>`;
    }
    return `<polyline${shape} class="map-brush" points="${points}" stroke="${feature.color}" stroke-width="${feature.width}" fill="none">${title}</polyline>`;
  }
  const line = `<polyline${shape} class="map-shape map-line map-${feature.kind}" points="${points}" stroke="${feature.color}" ${feature.style === 'trail' ? 'stroke-dasharray="5 4"' : ''} fill="none">${title}</polyline>`;
  const start = projected[0];
  return line + (feature.style === 'spring' ? `<circle ${mask ? `mask="url(#${mask})"` : ''} class="map-spring" cx="${start.x}" cy="${start.y}" r=".75" fill="${feature.color}"/>` : '');
}

export function bindMapEditor(el, doc, ctx, imageData) {
  if (!doc.mode) { bindChoices(el, doc, ctx, imageData); return; }
  const imageMap = doc.mode === 'image';
  const stage = el.querySelector('[data-map-stage]');
  const plane = stage.querySelector('.map-plane');
  const tools = el.querySelector('[data-map-tools]');
  const options = el.querySelector('[data-map-options]');
  const geometry = el.querySelector('[data-map-geometry]');
  const draftLayer = el.querySelector('[data-map-draft]');
  const pins = el.querySelector('[data-map-points]');
  const panel = el.querySelector('[data-map-layers]');
  const status = el.querySelector('[data-map-status]');
  const scaleBar = el.querySelector('[data-map-scale-bar]');
  doc.mapLayers ??= [{ id:defaultLayer, name:'默认图层', hidden:false }];
  doc.mapFeatures ??= [];
  let layerId = doc.mapActiveLayerId ?? doc.mapLayers.find(layer => !layer.hidden)?.id ?? defaultLayer;
  let mode = doc.mapMode ?? 'edit', tool = 'select', draft = null, gesture = null, suppressClick = false;
  const routeOptions = { transport:'步行', pace:'常速' };
  let roadStyle = 'road', riverStyle = 'points', biome = 'grass', elevationTool = 'raise', preserveShape = false;
  let brushWidth = 6, elevationStrength = 60, regionColor = regionColors[0], regionStrength = 30;
  let eraseWidth = 6;
  const eraseHistory = [];
  const shapeCuts = new Map();
  const control = name => el.querySelector(`[data-map-action="${name}"]`);
  const layer = () => doc.mapLayers.find(item => item.id === layerId);
  const project = point => surface ? surface.project(point) : point;
  const pointFor = (event, constrain = false) => {
    const point = view.point(event.clientX,event.clientY,constrain);
    return surface ? surface.unproject(point) : point;
  };
  const modeTools = () => mode === 'travel' ? travelTools : imageMap ? imageTools : editTools;
  const activeTools = () => [...navigationTools,...modeTools()];
  const visibleLayer = id => doc.mapLayers.some(item => item.id === id && !item.hidden);
  const persistView = () => { doc.mapView = { ...view.camera }; ctx.touch(doc); };
  const cards = ctx.state.docs.filter(item => item.kind === 'card' && !item.isTemplate);

  function paintViewport(camera, width) {
    const percent = Math.round(camera.zoom * 100);
    el.querySelector('[data-map-zoom]').textContent = `${percent}%`;
    const slider = el.querySelector('[data-map-zoom-input]');
    if (slider) {
      slider.value = percent;
      slider.setAttribute('aria-valuetext', `${percent}%`);
      control('tilt').setAttribute('aria-pressed', String(camera.tilted));
      control('zoom-in').disabled = camera.zoom >= mapZoomLimit.max;
      control('zoom-out').disabled = camera.zoom <= mapZoomLimit.min;
    }
    scaleBar.hidden = !doc.mapWidthKm;
    if (doc.mapWidthKm) {
      const perPixel = doc.mapWidthKm / (width * camera.zoom);
      const target = 78 * perPixel;
      const order = 10 ** Math.floor(Math.log10(target));
      const unit = (target / order >= 5 ? 5 : target / order >= 2 ? 2 : 1) * order;
      scaleBar.firstElementChild.style.width = `${unit / perPixel}px`;
      scaleBar.lastElementChild.textContent = unit >= 1 ? `${format.format(unit)} km` : `${format.format(unit * 1000)} m`;
    }
  }
  const view = createMapView(stage, plane, doc, ctx.signal, paintViewport);
  const surface = imageMap ? null : createMapTerrain(el.querySelector('[data-map-terrain]'), plane, doc, ctx.signal,
    () => { paintTerrain(); paintObjects(); });
  let previewFrame = 0;
  ctx.signal.addEventListener('abort', () => cancelAnimationFrame(previewFrame), { once:true });

  function paintTerrain(preview) {
    surface?.rebuild(doc.mapFeatures.filter(item => item.kind === 'erase' || visibleLayer(activeId(item))), preview);
  }

  function scheduleTerrain() {
    if (previewFrame) return;
    previewFrame = requestAnimationFrame(() => {
      previewFrame = 0;
      const brush = gesture?.brush;
      paintTerrain(brush?.kind === 'erase' ? undefined : brush);
    });
  }

  function distance(feature) {
    if (!doc.mapWidthKm) return '设置地图宽度后显示距离';
    let km = 0, hours = 0;
    for (let index = 1; index < feature.points.length; index++) {
      const leg = mapLegDistance(feature.points[index - 1], feature.points[index], doc.mapWidthKm, view.aspect());
      km += leg;
      const legOptions = feature.legs?.[index - 1];
      if (legOptions) hours += leg / (travelSpeeds[legOptions.transport] * travelPaces[legOptions.pace]);
    }
    return `${format.format(km)} 公里${feature.kind === 'route' && km ? ` · 约 ${format.format(hours)} 小时` : ''}`;
  }

  function paintObjects() {
    const visible = doc.mapFeatures.filter(item => item.kind !== 'erase' && !item.biome && !item.elevationTool &&
      (!imageMap || imageShapes.includes(item.kind)) &&
      visibleLayer(activeId(item)) && (item.kind !== 'route' || mode === 'travel'));
    const cuts = new Map();
    function addCut(stroke, index, ids) {
      if (!ids?.length) return;
      const cut = { index, projected:{ ...stroke, points:stroke.points.map(project) } };
      for (const id of new Set(ids)) {
        if (!cuts.has(id)) cuts.set(id,[]);
        cuts.get(id).push(cut);
      }
    }
    doc.mapFeatures.forEach((item,index) => { if (item.kind === 'erase') addCut(item,index,item.shapeIds); });
    shapeCuts.clear();
    const masks = new Map();
    const indexOf = new Map(doc.mapFeatures.map((item,index) => [item,index]));
    const shapes = doc.mapLayers.map(group => visible.filter(item => activeId(item) === group.id && item.kind !== 'label').map(item => {
      const erasures = cuts.get(item.id)?.filter(cut => cut.index > indexOf.get(item));
      if (!erasures?.length) return drawShape(item,project,true);
      shapeCuts.set(item.id,erasures.map(cut => cut.projected));
      const key = erasures.map(cut => cut.index).join(',');
      if (!masks.has(key)) masks.set(key,{ id:`map-cut-${doc.id}-${masks.size}`, erasures });
      return drawShape(item,project,true,masks.get(key).id);
    }).join('')).join('');
    const definitions = Array.from(masks.values(),({ id,erasures }) =>
      `<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100"><rect width="100" height="100" fill="white"/>` +
      erasures.map(({ projected }) => {
        const [first] = projected.points;
        return projected.points.length === 1
          ? `<circle cx="${first.x}" cy="${first.y}" r="${projected.width/2}" fill="black"/>`
          : `<polyline points="${projected.points.map(({ x,y }) => `${x},${y}`).join(' ')}" fill="none" stroke="black" stroke-width="${projected.width}" stroke-linecap="round" stroke-linejoin="round"/>`;
      }).join('') + '</mask>').join('');
    geometry.innerHTML = (definitions ? `<defs>${definitions}</defs>` : '') + shapes;
    pins.innerHTML = visible.filter(item => item.kind === 'label').map(item => {
      const point = project(item.points[0]);
      return `<button type="button" class="map-text-label" data-map-feature="${escape(item.id)}" style="left:${point.x}%;top:${point.y}%" title="${escape(item.title)}">${escape(item.title)}</button>`;
    }).join('') + doc.markers.filter(item => visibleLayer(activeId(item))).map(item => {
      const card = cards.find(card => card.id === item.cardId);
      const point = project(item);
      return `<button type="button" class="map-marker" data-marker="${escape(item.id)}" style="left:${point.x}%;top:${point.y}%" title="${escape(item.description || card?.title || item.title)}" aria-label="${escape(item.title)}${item.locked ? '（已锁定）' : ''}">${icon(item.icon ?? 'pin')}<span>${escape(item.title)}</span></button>`;
    }).join('');
  }

  function paintTools() {
    const iconButton = (action,text,symbol,extra = '') =>
      button(action,icon(symbol),`aria-label="${text}" title="${text}" ${extra}`);
    const group = groupTools => `<span class="map-tool-group">${groupTools.map(name => {
      const [text, key, symbol] = modes[name];
      if (imageMap) return iconButton(name,text,symbol,`aria-pressed="${tool === name}" aria-keyshortcuts="${key}"`);
      return button(name, icon(symbol) + `<span>${text}</span>`, `aria-pressed="${tool === name}" title="${text} (${key})" aria-keyshortcuts="${key}"`);
    }).join('')}</span>`;
    tools.innerHTML = imageMap ? group(navigationTools) + group(modeTools()) +
      `<span class="map-tool-group">${iconButton('layers','图层','layers',`aria-expanded="${!panel.hidden}"`)}
        ${iconButton('image-settings','地图设置','sliders')}</span>
      <span class="map-tool-group">${iconButton('edit','地图标注','map',`aria-pressed="${mode === 'edit'}"`)}
        ${iconButton('travel','旅行规划','compass',`aria-pressed="${mode === 'travel'}"`)}
        ${iconButton('new-map','新建地图','plus')}</span>`
      : group(navigationTools) + (mode === 'edit' ? group(editTools.slice(0,4)) + group(editTools.slice(4)) : group(travelTools)) +
      `<span class="map-tool-group">${button('layers', icon('layers') + '<span>图层</span>', `aria-expanded="${!panel.hidden}"`)}
        ${button('terrain', icon('sliders') + '<span>地形设置</span>')}</span>`;
    stage.dataset.tool = tool;
    let fields = '';
    if (tool === 'place' && !imageMap) fields = button('coordinates', '输入坐标');
    if (tool === 'erase') fields = range('橡皮擦宽度','eraseWidth',eraseWidth,1,18) +
      button('undo-erase','撤销擦除',eraseHistory.length ? '' : 'disabled') +
      button('clear-map-elements','清除全部元素');
    if (tool === 'road') fields = choices('road', { road:'道路', trail:'小径' }, roadStyle);
    if (tool === 'river') fields = choices('river', mapRiverTools, riverStyle) +
      (riverStyle === 'lake' ? range('湖泊宽度', 'brushWidth', brushWidth, 1, 18) : '');
    if (tool === 'biome') fields = `<div class="map-biome-palette" role="group" aria-label="生物群落类型">${Object.entries(mapBiomes).map(([id, [name]]) =>
      button('biome-choice', `<canvas width="64" height="38" data-material-preview="${id}" aria-hidden="true"></canvas><span>${name}</span>`, `data-value="${id}" aria-pressed="${biome === id}"`)).join('')}</div>
      <label><input type="checkbox" data-map-preserve ${preserveShape ? 'checked' : ''}>保持形状</label>` + range('笔宽','brushWidth',brushWidth,1,18);
    if (tool === 'elevation') fields = choices('elevation', mapElevationTools, elevationTool) +
      range('强度','elevationStrength',elevationStrength,1,100) + range('笔宽','brushWidth',brushWidth,1,18);
    if (tool === 'region') fields = `<div class="map-region-palette" role="group" aria-label="区域预设颜色">${regionColors.map(color =>
      button('region-choice', '', `data-value="${color}" style="--swatch:${color}" aria-label="区域颜色 ${color}" aria-pressed="${color === regionColor}"`)).join('')}</div>
      <label>自选颜色 <input type="color" data-map-region-color value="${regionColor}"></label>` + range('强度','regionStrength',regionStrength,5,100);
    if (tool === 'route') fields = `<label>下一段<select data-map-transport>${Object.keys(travelSpeeds).map(name => label(name, routeOptions.transport)).join('')}</select></label>
      <label>行进速度<select data-map-pace>${Object.keys(travelPaces).map(name => label(name, routeOptions.pace)).join('')}</select></label>`;
    if (usesPoints()) fields += button('finish', tool === 'measure' ? '完成测距' : '完成绘制', 'disabled') + button('back-point','撤回一点','disabled') + button('clear-draft','清除','disabled');
    options.innerHTML = fields;
    options.hidden = !fields;
    if (tool === 'biome') paintBiomeSwatches(options);
  }
  function choices(type, entries, selected) {
    return `<div class="map-tool-group" role="group" aria-label="${modes[type][0]}方式">${Object.entries(entries).map(([id, name]) =>
      button(type + '-choice', name, `data-value="${id}" aria-pressed="${selected === id}"`)).join('')}</div>`;
  }
  function usesPoints() { return paths.has(tool) && (tool !== 'river' || riverStyle === 'points'); }

  function paintLayers() {
    panel.innerHTML = `<header><h3>地图图层</h3>${button('add-layer','新建',doc.mapLayers.length >= mapLimits.layers ? 'disabled' : '')}</header><ul>${doc.mapLayers.map(item =>
      `<li><button type="button" data-map-layer="${escape(item.id)}" aria-pressed="${layerId === item.id}" title="${escape(item.name)}">${escape(item.name)}</button>
        <button type="button" data-map-layer-visibility="${escape(item.id)}" aria-label="${item.hidden ? '显示' : '隐藏'} ${escape(item.name)}">${item.hidden ? '显示' : '隐藏'}</button>
        <button type="button" data-map-layer-settings="${escape(item.id)}" aria-label="管理 ${escape(item.name)}">管理</button></li>`).join('')}</ul>`;
  }

  function paintDraft() {
    const feature = gesture?.brush || draft;
    draftLayer.innerHTML = feature ? drawShape(feature,project) + (gesture || brushes.has(feature.kind) ? '' : feature.points.map(project).map(point =>
      `<circle cx="${point.x}" cy="${point.y}" r=".8" class="map-draft-point"></circle>`).join('')) : '';
    const finish = control('finish');
    if (finish) {
      finish.disabled = !draft || draft.done || draft.points.length < (tool === 'region' ? 3 : 2);
      control('back-point').disabled = !draft || draft.done;
      control('clear-draft').disabled = !draft;
    }
    const undo = control('undo-erase');
    if (undo) undo.disabled = !eraseHistory.length;
    const clear = control('clear-map-elements');
    if (clear) clear.disabled = !doc.mapFeatures.length && !doc.markers.length;
    const usage = tool === 'select' ? `${doc.markers.length} 个地点 · 滚轮缩放，点击标注编辑`
      : tool === 'pan' ? '拖动地图平移' : tool === 'erase' ? '点击或拖动移除触及的元素。'
      : brushes.has(tool) ? '在地图上拖动画笔' : usesPoints() ? '点击地图添加拐点，按 Enter 完成'
      : tool === 'river' ? { freehand:'拖动绘制河道', spring:'选择有坡度的源头，生成下坡河道', lake:'点击放置湖泊' }[riverStyle]
      : '点击地图放置，按 Esc 取消';
    status.textContent = feature && (feature.kind === 'route' || feature.kind === 'measure')
      ? `${feature.points.length} 个点 · ${distance(feature)}` : usage;
  }

  function switchTool(name) {
    const focusCanvas = tools.contains(ctx.scope.activeElement) || options.contains(ctx.scope.activeElement);
    tool = name;
    draft = null;
    paintTools();
    paintDraft();
    if (focusCanvas) stage.focus({ preventScroll:true });
  }

  function afterDraft(action) {
    if (!draft || draft.done) return action();
    ctx.formModal('放弃未完成的绘制？', '<p>当前线条或区域还有未保存的拐点。</p>', action, '放弃绘制');
  }

  function switchMode(name) {
    if (mode === name) return;
    mode = name;
    doc.mapMode = name;
    ctx.touch(doc);
    control('edit').setAttribute('aria-pressed', String(mode === 'edit'));
    control('travel').setAttribute('aria-pressed', String(mode === 'travel'));
    switchTool('select');
    paintObjects();
  }

  function saveChange() {
    ctx.touch(doc);
    paintTerrain();
    paintObjects();
    paintDraft();
  }

  function confirmRemove(item, array) {
    ctx.confirmDelete('移除地图标注', `「${item.title || modes[item.kind]?.[0] || '地点'}」会从地图中移除。`, () => {
      array.splice(array.indexOf(item), 1);
      saveChange();
    });
  }

  function makeEraser(point) {
    return { kind:'erase', points:[point], width:eraseWidth };
  }

  function eraseStroke(stroke) {
    removeElements(item => item.kind !== 'erase' && (item.kind !== 'route' || mode === 'travel') &&
      visibleLayer(activeId(item)) && hitsErasedObject(stroke,item));
  }

  function clearMapElements() {
    if (!doc.mapFeatures.length && !doc.markers.length) return;
    ctx.confirmDelete('清除全部元素', '本地图各图层中的绘制笔迹、路径和标注都会被清除，包括隐藏的元素。底图和地形设置会保留。', () => {
      removeElements(() => true);
      stage.focus({ preventScroll:true });
    });
  }

  function removeElements(matches) {
    const removed = array => array.flatMap((item,index) => matches(item) ? [{ item,index }] : []);
    const markers = removed(doc.markers);
    const features = removed(doc.mapFeatures);
    if (!markers.length && !features.length) return;
    const remove = (array, deleted) => {
      const ids = new Set(deleted.map(record => record.item));
      return array.filter(item => !ids.has(item));
    };
    doc.markers = remove(doc.markers,markers);
    doc.mapFeatures = remove(doc.mapFeatures,features);
    eraseHistory.push({ markers, features });
    if (eraseHistory.length > 20) eraseHistory.shift();
    saveChange();
  }

  function undoErase() {
    const last = eraseHistory.at(-1);
    if (!last) return;
    const layerExists = ({ item }) => doc.mapLayers.some(layer => layer.id === activeId(item));
    const features = last.features.filter(layerExists);
    const remaining = doc.mapFeatures;
    if (remaining.length + features.length > maxFeatures) { ctx.toast('请先移除一些标注，再撤销擦除。'); return; }
    for (const { item,index } of features) remaining.splice(index,0,item);
    for (const { item,index } of last.markers.filter(layerExists)) doc.markers.splice(index,0,item);
    eraseHistory.pop();
    saveChange();
  }

  const coordinates = '<div class="form-two-col"><label>横向位置（%）<input name="x" type="number" min="0" max="100" step="any" required></label><label>纵向位置（%）<input name="y" type="number" min="0" max="100" step="any" required></label></div>';
  const description = '<label>说明<textarea name="description" rows="3" maxlength="1000"></textarea></label>';
  const layerSelect = id => `<label>图层<select name="mapLayer">${doc.mapLayers.map(item => `<option value="${escape(item.id)}"${item.id === id ? ' selected' : ''}>${escape(item.name)}</option>`).join('')}</select></label>`;
  const auxiliary = '<button type="button" class="button danger" data-map-remove>移除标注</button>';

  function markerForm(marker, point = { x:50, y:50 }, copy = null) {
    const initial = marker ?? copy;
    const id = initial ? activeId(initial) : layerId;
    const cardId = initial?.cardId;
    const connected = cards.find(card => card.id === cardId);
    const cardOptions = cards.map(card => `<option value="${escape(card.id)}">${escape(card.title)}</option>`).join('');
    const missing = cardId && !connected ? `<option value="${escape(cardId)}">原设定卡不可用</option>` : '';
    ctx.formModal(marker ? '编辑地图地点' : '添加地图地点', ctx.labelField('地点名称', 'title') + coordinates + description +
      `<label>关联设定卡<select name="mapCard"><option value="">不关联</option>${cardOptions}${missing}</select></label>` + layerSelect(id) +
      `<div class="form-two-col"><label>地点图标<select name="pinIcon">${Object.entries(mapPinIcons).map(([key,name]) => `<option value="${key}">${name}</option>`).join('')}</select></label>
      <label>位置状态<select name="positionLock"><option value="no">可移动</option><option value="yes">锁定位置</option></select></label></div>` +
      (connected ? '<button type="button" class="button" data-map-open-card>打开关联设定卡</button>' : '') +
      (marker ? '<button type="button" class="button" data-map-copy-pin>复制地点</button>' + auxiliary : ''), values => {
      const next = { title:values.title.trim(), description:values.description,
        x:marker?.locked ? marker.x : Number(values.x), y:marker?.locked ? marker.y : Number(values.y), layerId:values.mapLayer,
        cardId:values.mapCard || null, icon:values.pinIcon, locked:values.positionLock === 'yes' };
      if (!next.title) return false;
      if (marker) Object.assign(marker, next);
      else doc.markers.push({ id:uid(), ...next });
      saveChange();
    }, '保存地点', { ...initial, ...point, title:copy ? `${copy.title.slice(0,95)}（副本）` : initial?.title || '',
      mapCard:cardId || '', mapLayer:id, pinIcon:initial?.icon || 'pin', positionLock:marker?.locked ? 'yes' : 'no' });
    const open = ctx.scope.querySelector('[data-map-open-card]');
    if (open) open.onclick = () => { ctx.closeModal(); ctx.openCard(connected.id, true); };
    if (marker) {
      ctx.scope.querySelector('[data-map-remove]').onclick = () => confirmRemove(marker, doc.markers);
      ctx.scope.querySelector('[data-map-copy-pin]').onclick = () => markerForm(null,
        { x:Math.min(100, marker.x+2), y:Math.min(100, marker.y+2) }, marker);
      if (marker.locked) for (const input of ctx.scope.querySelectorAll('.dialog-form input[name="x"], .dialog-form input[name="y"]')) input.readOnly = true;
    }
  }

  function featureForm(feature, existing = false) {
    const title = feature.kind === 'lake' ? '湖泊' : modes[feature.kind][0];
    const areaFields = feature.kind === 'region' ? `<label>区域颜色<input type="color" name="regionColor" value="${feature.color}"></label>` +
      range('填充强度','regionStrength',feature.strength ?? 25,5,100) : '';
    ctx.formModal(existing ? `编辑${title}` : `保存${title}`, ctx.labelField(title + '名称', 'title') + description +
      layerSelect(feature.layerId) + areaFields + (feature.kind === 'route' ? `<p class="field-hint">${escape(distance(feature))}</p>` : '') +
      (existing ? auxiliary : ''), values => {
      if (!values.title.trim()) return false;
      Object.assign(feature,{ title:values.title.trim(), description:values.description, layerId:values.mapLayer });
      if (feature.kind === 'region') Object.assign(feature, { color:values.regionColor, strength:Number(values.regionStrength) });
      if (!existing) {
        doc.mapFeatures.push(feature);
        if (draft === feature) draft = null;
      }
      saveChange();
    }, '保存标注', { title:feature.title || '', description:feature.description || '', mapLayer:feature.layerId });
    if (existing) ctx.scope.querySelector('[data-map-remove]').onclick = () => confirmRemove(feature, doc.mapFeatures);
    if (areaFields) ctx.scope.querySelector('.dialog-form').oninput = event => showRangeValue(event.target);
  }

  function configureTerrain() {
    const settings = { ...mapTerrainDefaults, ...doc.mapTerrain };
    const terrainRange = (title, key, min, max, unit, step) => range(title,key,settings[key],min,max,unit,step);
    const fields = terrainRange('海平面','seaLevel',-1000,3000,' 米',10) +
      terrainRange('雪线','snowline',0,8000,' 米',50) +
      `<label>山脉<select name="mountains"><option value="painted">绘制地形</option><option value="natural">生成山脉</option><option value="hidden">隐藏起伏</option></select></label>` +
      terrainRange('3D 高度','height',0,100,'%',1) +
      `<div class="map-terrain-toggles">${Object.entries({ contours:'等高线', vegetation:'树木、芦苇和沙丘', clouds:'云' }).map(([key,name]) =>
        `<label><input type="checkbox" name="${key}" ${settings[key] ? 'checked' : ''}> ${name}</label>`).join('')}</div>
      <p class="field-hint">3D 高度在倾斜视角下生效。</p><button type="button" class="button" data-map-reset-terrain>恢复默认地形设置</button>`;
    ctx.formModal('地形设置',fields,values => {
      doc.mapTerrain = { seaLevel:Number(values.seaLevel), snowline:Number(values.snowline), mountains:values.mountains,
        height:Number(values.height), contours:!!values.contours, vegetation:!!values.vegetation, clouds:!!values.clouds };
      saveChange();
    }, '应用地形设置', { mountains:settings.mountains });
    const form = ctx.scope.querySelector('.dialog-form');
    form.oninput = event => showRangeValue(event.target);
    form.querySelector('[data-map-reset-terrain]').onclick = () => {
      for (const [name,value] of Object.entries(mapTerrainDefaults)) {
        const input = form.elements[name];
        if (input.type === 'checkbox') input.checked = value;
        else { input.value = value; showRangeValue(input); }
      }
    };
  }

  function configureMapSettings() {
    const others = ctx.state.docs.filter(item => item.kind === 'map' && item.id !== doc.id);
    const imageFields = imageMap ? `<div data-map-image-picker>
      <label class="button">更换图片<input type="file" accept="image/*" data-map-image hidden></label>
      <p data-map-notice role="status"></p></div>
      <button type="button" class="button" data-map-fit-image>适应视口</button>
      ${others.length ? `<label>切换地图<select data-map-switch-image><option value="">选择地图</option>${others.map(item =>
        `<option value="${escape(item.id)}">${escape(item.title)}</option>`).join('')}</select></label>` : ''}` : '';
    ctx.formModal(imageMap ? '图片地图设置' : '设置地图比例',
      `<label>整幅地图宽度（公里）<input type="number" name="width" min=".001" max="${mapLimits.maxWidthKm}"
        step="any" ${imageMap ? '' : 'required'}></label><p class="field-hint">测距按地图宽高比例换算。旅行时间按交通方式和速度估算。</p>` + imageFields,
      values => {
        doc.mapWidthKm = values.width === '' ? null : Number(values.width);
        view.zoom(view.camera.zoom);
        ctx.touch(doc);
        paintDraft();
      }, '保存比例', { width:doc.mapWidthKm ?? '' });
    if (!imageMap) return;
    bindChoices(ctx.scope.querySelector('[data-map-image-picker]'),doc,ctx,imageData,ctx.closeModal);
    ctx.scope.querySelector('[data-map-fit-image]').onclick = () => {
      view.fit();
      persistView();
      ctx.closeModal();
    };
    const maps = ctx.scope.querySelector('[data-map-switch-image]');
    if (maps) maps.onchange = () => {
      const id = maps.value;
      if (id) afterDraft(() => { ctx.closeModal(); ctx.openDocument(id,true); });
    };
  }

  function showRangeValue(input) {
    const output = input.nextElementSibling;
    if (input.dataset.mapRange && output) output.textContent = input.value + output.dataset.unit;
  }

  function configureLayer(existing) {
    const detail = existing && existing.id !== defaultLayer ? '<button type="button" class="button danger" data-map-remove-layer>删除图层</button>' : '';
    ctx.formModal(existing ? '管理图层' : '新建地图图层', ctx.labelField('图层名称','name') + detail, values => {
      const name = values.name.trim().slice(0, 100);
      if (!name || doc.mapLayers.some(item => item !== existing && item.name === name)) { ctx.toast('请输入未使用的图层名称。'); return false; }
      if (existing) existing.name = name;
      else { layerId = uid(); doc.mapActiveLayerId = layerId; doc.mapLayers.push({ id:layerId, name, hidden:false }); }
      ctx.touch(doc);
      paintLayers();
    }, '保存图层', { name:existing?.name || '' });
    const deleteLayer = ctx.scope.querySelector('[data-map-remove-layer]');
    if (deleteLayer) deleteLayer.onclick = () => {
      const count = [...doc.markers, ...doc.mapFeatures].filter(item => activeId(item) === existing.id).length;
      ctx.confirmDelete('删除地图图层', `「${existing.name}」及其中的 ${count} 项标注会被移除。`, () => {
        doc.markers = doc.markers.filter(item => activeId(item) !== existing.id);
        doc.mapFeatures = doc.mapFeatures.filter(item => activeId(item) !== existing.id);
        doc.mapLayers = doc.mapLayers.filter(item => item !== existing);
        if (layerId === existing.id) { layerId = defaultLayer; doc.mapActiveLayerId = layerId; }
        draft = null;
        paintLayers();
        saveChange();
      });
    };
  }

  function layerReady() {
    if (layer()?.hidden) { ctx.toast('当前图层已隐藏。请先显示图层。'); return false; }
    return true;
  }

  function makeFeature(kind, point) {
    return { id:uid(), kind, layerId, points:[point], title:modes[kind][0], description:'',
      color:kind === 'river' ? '#7cbed3' : kind === 'road' ? '#f0ca89' : kind === 'route' ? '#e8af7c' : '#afda97' };
  }

  function featureReady() {
    if (!layerReady()) return false;
    if (doc.mapFeatures.length < maxFeatures) return true;
    ctx.toast('本地图的标注数量已达上限。');
    return false;
  }

  function addPoint(point) {
    if (tool !== 'measure' && !featureReady()) return;
    if (tool === 'label') return featureForm(makeFeature('label', point));
    if (!draft || draft.done) {
      draft = makeFeature(tool, point);
      if (tool === 'road') draft.style = roadStyle;
      if (tool === 'river') draft.style = 'points';
      if (tool === 'region') Object.assign(draft, { color:regionColor, strength:regionStrength });
      if (tool === 'route') draft.legs = [];
    } else if (draft.points.length < maxPoints) {
      draft.points.push(point);
      if (draft.legs) draft.legs.push({ ...routeOptions });
    }
    paintDraft();
  }

  function finish() {
    if (!draft || draft.done || draft.points.length < (tool === 'region' ? 3 : 2)) return;
    if (tool === 'measure') { draft.done = true; paintDraft(); return; }
    if (!layerReady()) return;
    featureForm(draft);
  }

  function addWater(point) {
    if (!featureReady()) return;
    const feature = makeFeature('river', point);
    if (riverStyle === 'lake') {
      return featureForm({ ...feature, kind:'lake', title:'湖泊', width:brushWidth });
    }
    const points = surface.spring(point);
    if (points.length < 2) {
      ctx.toast('源头附近没有下坡。请在有高差的位置放置泉水，或先调整海拔。');
      return;
    }
    featureForm({ ...feature, title:'泉水河道', style:'spring', points });
  }

  function changeZoom(value, event) { view.zoom(value, event); persistView(); }

  el.addEventListener('click', event => {
    const action = event.target.closest('[data-map-action]')?.dataset.mapAction;
    if (action === 'edit' || action === 'travel') { if (mode !== action) afterDraft(() => switchMode(action)); return; }
    if (Object.hasOwn(modes, action)) {
      if (tool !== action && activeTools().includes(action)) afterDraft(() => switchTool(action));
      return;
    }
    if (action === 'terrain' && !imageMap) return configureTerrain();
    if (action === 'image-settings' || action === 'scale') return configureMapSettings();
    if (action === 'new-map') return afterDraft(() => ctx.createMap());
    if (action?.endsWith('-choice')) {
      const selected = event.target.closest('[data-map-action]');
      const value = selected.dataset.value;
      if (action === 'biome-choice') biome = value;
      if (action === 'elevation-choice') elevationTool = value;
      if (action === 'road-choice') {
        roadStyle = value;
        if (draft) draft.style = value;
      }
      if (action === 'region-choice') {
        regionColor = value;
        options.querySelector('[data-map-region-color]').value = value;
        if (draft) draft.color = value;
      }
      if (action === 'river-choice' && riverStyle !== value) {
        return afterDraft(() => {
          riverStyle = value;
          draft = null;
          paintTools();
          paintDraft();
          options.querySelector(`[data-map-action="river-choice"][data-value="${value}"]`).focus();
        });
      } else {
        options.querySelectorAll(`[data-map-action="${action}"]`).forEach(choice =>
          choice.setAttribute('aria-pressed', String(choice === selected)));
      }
      return paintDraft();
    }
    if (action === 'zoom-in' || action === 'zoom-out') return changeZoom(view.camera.zoom * (action === 'zoom-in' ? 1.2 : 1 / 1.2));
    if (action === 'fit') { view.fit(); return persistView(); }
    if (action === 'tilt' && surface) {
      view.tilt();
      surface.paint(view.camera.tilted);
      paintObjects();
      paintDraft();
      return persistView();
    }
    if (action === 'coordinates' && layerReady()) return markerForm(null);
    if (action === 'undo-erase') return undoErase();
    if (action === 'clear-map-elements') return clearMapElements();
    if (action === 'finish') return finish();
    if (action === 'clear-draft') { draft = null; return paintDraft(); }
    if (action === 'back-point' && draft) {
      draft.points.pop(); draft.legs?.pop();
      if (!draft.points.length) draft = null;
      return paintDraft();
    }
    if (action === 'layers') {
      panel.hidden = !panel.hidden;
      control('layers').setAttribute('aria-expanded', String(!panel.hidden));
      if (!panel.hidden) paintLayers();
    }
    if (action === 'add-layer') return configureLayer();
    if (action === 'base' && !imageMap) {
      ctx.showModal(`<header class="modal-header"><div>${icon('map')}<h2>更换底图</h2></div><button type="button" class="icon-button" data-close aria-label="关闭">${icon('close')}</button></header><div data-map-picker>${mapChoices()}<footer class="map-picker-actions"><button type="button" class="button subtle" data-map-cancel>取消</button></footer></div>`, 'map-picker-modal');
      const picker = ctx.scope.querySelector('[data-map-picker]');
      bindChoices(picker, doc, ctx, imageData, ctx.closeModal);
      picker.querySelector('[data-map-cancel]').onclick = ctx.closeModal;
    }
    const layerButton = event.target.closest('[data-map-layer],[data-map-layer-visibility],[data-map-layer-settings]');
    if (!layerButton) return;
    const { mapLayer, mapLayerVisibility, mapLayerSettings } = layerButton.dataset;
    const row = doc.mapLayers.find(item => item.id === (mapLayer || mapLayerVisibility || mapLayerSettings));
    if (mapLayerSettings) return configureLayer(row);
    if (mapLayer) { layerId = row.id; doc.mapActiveLayerId = layerId; row.hidden = false; draft = null; }
    else row.hidden = !row.hidden;
    ctx.touch(doc);
    paintLayers();
    paintTerrain();
    paintObjects();
    paintDraft();
    panel.querySelector(`[data-map-${mapLayer ? 'layer' : 'layer-visibility'}="${row.id}"]`)?.focus();
  }, { signal:ctx.signal });

  el.addEventListener('change', event => {
    const input = event.target;
    if (input.hasAttribute('data-map-switch') && input.value) {
      const documentId = input.value;
      input.value = '';
      afterDraft(() => ctx.openDocument(documentId, true));
    }
    if (input.hasAttribute('data-map-transport')) routeOptions.transport = input.value;
    if (input.hasAttribute('data-map-pace')) routeOptions.pace = input.value;
    if (input.hasAttribute('data-map-preserve')) preserveShape = input.checked;
  }, { signal:ctx.signal });
  options.addEventListener('input', event => {
    const input = event.target;
    showRangeValue(input);
    if (input.dataset.mapRange === 'brushWidth') brushWidth = Number(input.value);
    if (input.dataset.mapRange === 'eraseWidth') eraseWidth = Number(input.value);
    if (input.dataset.mapRange === 'elevationStrength') elevationStrength = Number(input.value);
    if (input.dataset.mapRange === 'regionStrength') {
      regionStrength = Number(input.value);
      if (draft) draft.strength = regionStrength;
    }
    if (input.hasAttribute('data-map-region-color')) {
      regionColor = input.value;
      if (draft) draft.color = regionColor;
      options.querySelectorAll('[data-map-action="region-choice"]').forEach(choice =>
        choice.setAttribute('aria-pressed', String(choice.dataset.value === regionColor)));
    }
    paintDraft();
  }, { signal:ctx.signal });
  el.querySelector('[data-map-zoom-input]')?.addEventListener('input', event => {
    changeZoom(Number(event.target.value) / 100);
  }, { signal:ctx.signal });

  stage.addEventListener('wheel', event => {
    event.preventDefault();
    changeZoom(view.camera.zoom * Math.exp(-event.deltaY * .0014), event);
  }, { passive:false, signal:ctx.signal });

  stage.onpointerdown = event => {
    if (![0, 1].includes(event.button) || gesture) return;
    suppressClick = false;
    const start = { x:event.clientX, y:event.clientY };
    const hit = event.target.closest('[data-marker]');
    if (tool === 'pan' || event.button === 1) gesture = { start, camera:{ ...view.camera } };
    else if (hit && tool === 'select') gesture = { start, hit, marker:doc.markers.find(item => item.id === hit.dataset.marker) };
    else if ((brushes.has(tool) || (tool === 'river' && riverStyle === 'freehand')) && event.button === 0) {
      const point = pointFor(event);
      if (!point || (tool !== 'erase' && !featureReady())) return;
      const brush = tool === 'erase' ? makeEraser(point) : makeFeature(tool, point);
      if (tool === 'biome') Object.assign(brush, { biome, preserveShape, title:mapBiomes[biome][0], color:mapBiomes[biome][1], width:brushWidth });
      if (tool === 'elevation') Object.assign(brush, { elevationTool, strength:elevationStrength, width:brushWidth, title:mapElevationTools[elevationTool] });
      if (tool === 'river') brush.style = 'freehand';
      gesture = { start, brush };
      paintDraft();
      if (brushes.has(tool) && tool !== 'erase') scheduleTerrain();
    }
    if (gesture) { gesture.pointer = event.pointerId; stage.setPointerCapture(event.pointerId); }
  };
  stage.onpointermove = event => {
    if (!gesture || gesture.pointer !== event.pointerId) return;
    const dx = event.clientX - gesture.start.x, dy = event.clientY - gesture.start.y;
    if (!gesture.moved && Math.hypot(dx, dy) < 3) return;
    gesture.moved = true;
    if (gesture.camera) view.pan(gesture.camera, dx, dy);
    else if (gesture.marker && !gesture.marker.locked) {
      const point = pointFor(event, true);
      if (point) {
        gesture.point = point;
        const projected = project(point);
        Object.assign(gesture.hit.style, { left:`${projected.x}%`, top:`${projected.y}%` });
      }
    } else if (gesture.brush && gesture.brush.points.length < maxPoints) {
      const point = pointFor(event);
      const last = gesture.brush.points.at(-1);
      if (point && Math.hypot(point.x - last.x, point.y - last.y) >= .25) {
        gesture.brush.points.push(point);
        paintDraft();
        if (brushes.has(gesture.brush.kind) && gesture.brush.kind !== 'erase') scheduleTerrain();
      }
    }
  };
  stage.onpointerup = event => {
    if (!gesture || gesture.pointer !== event.pointerId) return;
    const completed = gesture;
    gesture = null;
    suppressClick = Boolean(completed.camera || completed.brush || completed.moved || completed.marker);
    if (completed.camera && completed.moved) persistView();
    if (completed.brush?.style === 'freehand') {
      if (completed.brush.points.length >= 2) featureForm(completed.brush);
      paintDraft();
    } else if (completed.brush?.kind === 'erase') eraseStroke(completed.brush);
    else if (completed.brush) { doc.mapFeatures.push(completed.brush); saveChange(); }
    if (completed.marker && completed.point) { Object.assign(completed.marker, completed.point); saveChange(); }
    if (completed.marker && !completed.moved) markerForm(completed.marker, completed.marker);
    if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
  };
  stage.onpointercancel = event => {
    if (!gesture || gesture.pointer !== event.pointerId) return;
    if (gesture?.camera) view.pan(gesture.camera, 0, 0);
    gesture = null;
    paintTerrain();
    paintObjects();
    paintDraft();
  };
  stage.onclick = event => {
    if (suppressClick && event.detail !== 0) { suppressClick = false; return; }
    const hit = event.target.closest('[data-marker],[data-map-feature]');
    if (hit && (tool === 'select' || tool === 'erase')) {
      const marker = doc.markers.find(item => item.id === hit.dataset.marker);
      const item = marker || doc.mapFeatures.find(item => item.id === hit.dataset.mapFeature);
      if (item && tool === 'erase' && event.detail === 0) eraseStroke(makeEraser(marker ?? item.points[0]));
      else if (marker) markerForm(marker, marker);
      else if (item) {
        const point = event.detail > 0 && view.point(event.clientX,event.clientY);
        if (!point || !shapeCuts.get(item.id)?.some(cut => erasedAt(cut,point))) featureForm(item, true);
      }
      return;
    }
    const point = pointFor(event);
    if (!point) return;
    if (tool === 'place' && layerReady()) markerForm(null, point);
    if (tool === 'river' && ['spring', 'lake'].includes(riverStyle)) addWater(point);
    if (tool === 'label' || usesPoints()) addPoint(point);
  };

  el.addEventListener('keydown', event => {
    if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey ||
        event.target.matches('input,textarea,select,[contenteditable]')) return;
    const key = event.key.toUpperCase();
    const hit = event.target.closest('[data-map-feature]');
    if (hit?.namespaceURI === 'http://www.w3.org/2000/svg' && (key === 'ENTER' || key === ' ')) {
      event.preventDefault();
      hit.dispatchEvent(new MouseEvent('click', { bubbles:true }));
      return;
    }
    if (key === 'ENTER' && draft && !event.target.closest('button')) { event.preventDefault(); finish(); return; }
    if (key === 'ESCAPE' && (tool !== 'select' || draft)) { event.preventDefault(); switchTool('select'); return; }
    if (key === '0') { event.preventDefault(); view.fit(); persistView(); return; }
    if (key === '+' || key === '=' || key === '-') { event.preventDefault(); changeZoom(view.camera.zoom * (key === '-' ? 1 / 1.2 : 1.2)); return; }
    if (event.target === stage) {
      const direction = { ARROWLEFT:[40,0], ARROWRIGHT:[-40,0], ARROWUP:[0,40], ARROWDOWN:[0,-40] }[key];
      if (direction) { event.preventDefault(); view.pan(view.camera, ...direction); persistView(); return; }
    }
    const next = activeTools().find(name => modes[name][1] === key);
    if (next && next !== tool) { event.preventDefault(); afterDraft(() => switchTool(next)); }
  }, { signal:ctx.signal });

  surface?.paint(view.camera.tilted);
  paintTerrain();
  paintTools();
  paintObjects();
  paintDraft();
}

