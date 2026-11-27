import { mapTemplates, mapTerrainDefaults } from '../../../electron/map-model';
import { clamp, ease, field, lerp, materialColor, materialIds, mixColor, packColor } from './map-materials.js';
import { makeTemplateTerrain } from './map-templates.js';
// Each pair controls edge irregularity and the width of the transition into nearby terrain.
const edgeProfiles = [
  [.23,.095], [.20,.36], [.16,.13], [.26,.28], [.19,.13], [.31,.21],
  [.26,.17], [.29,.25], [.31,.37], [.23,.32], [.25,.27],
];
const rock = materialIds.indexOf('mountain');
const textureDepth = [-17,13,16,17,21,19,20,23,19,15,13];
const groundRise = [0,28,12,140,74,31,44,39,-72,32,0];

function ridges(x,y) {
  const u = x+(field(x+94,y-53,63)-.5)*27;
  const v = y+(field(x-37,y+129,58)-.5)*31;
  const massif = field(u,v,91);
  const summit = field(u+77,v-166,42)**1.7;
  const crest = 1-Math.abs(field(u+v*.52,v-u*.33,36)*2-1);
  const branch = 1-Math.abs(field(u-v*.61+151,v+u*.46,20)*2-1);
  const cleft = 1-ease(.012,.12,Math.abs(field(u+98,v-63,23)-.5));
  const scree = field(u+83,v+90,5);
  return 270 + massif*535 + summit*780 + (crest**3*270+branch**3*210)*(.35+summit*.9) -
    cleft*(70+massif*105) + scree*76;
}

function deepenColor(color, material, depth, x, y) {
  if (depth <= 1) return color;
  const buildup = Math.min((depth-1)*.24,1);
  const detail = (field(x+material*63,y-41,11)-.5)*2;
  const tone = buildup*textureDepth[material]*(material === 0 ? .7+detail*.3 : detail-.2);
  return packColor((color&255)+tone,(color>>>8&255)+tone,(color>>>16&255)+tone*.8);
}

function brushPath(points) {
  if (points.length < 3) return points;
  const path = [points[0]];
  for (let index = 1; index < points.length-1; index++) {
    const [previous,point,next] = [points[index-1],points[index],points[index+1]];
    const incoming = Math.min(.25,.65/(Math.hypot(point.x-previous.x,point.y-previous.y) || 1));
    const outgoing = Math.min(.25,.65/(Math.hypot(point.x-next.x,point.y-next.y) || 1));
    path.push({ x:lerp(point.x,previous.x,incoming),y:lerp(point.y,previous.y,incoming) },
      { x:lerp(point.x,next.x,outgoing),y:lerp(point.y,next.y,outgoing) });
  }
  return [...path,points.at(-1)];
}

export function createMapTerrain(canvas, plane, doc, signal, repaint, columns = 640) {
  const rows = columns * 3 / 4;
  const indexAt = (x,y) => clamp(y,0,rows-1)*columns+clamp(x,0,columns-1);
  canvas.width = columns;
  canvas.height = rows;
  const ctx = canvas.getContext('2d');
  const source = document.createElement('canvas');
  source.width = columns;
  source.height = rows;
  const sourceCtx = source.getContext('2d', { willReadFrequently:true });
  let settings = { ...mapTerrainDefaults, ...doc.mapTerrain };
  const builtin = Object.hasOwn(mapTemplates,doc.mode);
  let preset = builtin ? makeTemplateTerrain(doc.mode,columns,rows,ridges,settings.vegetation) : null;
  const base = preset?.height ?? new Float32Array(columns * rows).fill(120);
  let sourcePixels, relief, painted, waterCover, modified, planar, cachedGrid, deposits;
  let hasRelief = false, tilted = false;
  const authored = feature => feature.biome || feature.elevationTool || feature.kind === 'erase';
  let textureCache = [];
  const rockHeights = new Float32Array(base.length);

  function loadBase(image, template) {
    if (signal.aborted || !image.naturalWidth) return;
    sourceCtx.drawImage(image, 0, 0, columns, rows);
    sourcePixels = sourceCtx.getImageData(0, 0, columns, rows).data;
    if (template) {
      for (let i = 0; i < base.length; i++) {
        const r = sourcePixels[4*i], g = sourcePixels[4*i+1], b = sourcePixels[4*i+2];
        base[i] = g > b + 11 && r > b + 9 ? 280 + Math.max(0, 156 - r) * 15 : -240;
      }
    }
    cachedGrid = null;
    queueMicrotask(() => { if (!signal.aborted) repaint(); });
  }
  const photo = plane.querySelector('img.map-image');
  if (photo?.complete) loadBase(photo, false);
  else photo?.addEventListener('load', () => loadBase(photo, false), { signal });
  const template = plane.querySelector('.terrain-svg');
  if (template) {
    const image = new Image();
    image.addEventListener('load', () => loadBase(image, true), { once:true, signal });
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(template));
  }

  function texel(material,i,x,y) {
    const pixels = textureCache[material] ??= new Uint32Array(base.length);
    return pixels[i] ||= materialColor(material,Math.round(x*640/columns),Math.round(y*480/rows),settings.vegetation);
  }

  function applyStroke(feature) {
    const erasing = feature.kind === 'erase';
    const volcano = feature.elevationTool === 'volcano';
    const material = materialIds.indexOf(feature.biome);
    const mountain = material === rock && !feature.preserveShape;
    const [roughness,feather] = erasing ? [.16,.17] : volcano ? [.13,0] : edgeProfiles[material] ?? [0,0];
    const reach = feature.width/2*(1+roughness);
    const bounds = new Float32Array(base.length);
    const path = material >= 0 ? brushPath(feature.points) : feature.points;
    let minX = columns, minY = rows, maxX = 0, maxY = 0;

    function reachAt(point) {
      if (!volcano && !mountain) return reach;
      const i = sample(point);
      const level = volcano ? deposits.vents[i] : deposits.kinds[i] === rock ? deposits.depth[i] : 0;
      return reach*(1+Math.min(level*(volcano ? .22 : .12),volcano ? .78 : .42));
    }

    function stamp(from,to) {
      const fromReach = reachAt(from), toReach = reachAt(to);
      const maximum = Math.max(fromReach,toReach);
      const left = clamp(Math.floor((Math.min(from.x,to.x)-maximum)*columns/100),0,columns-1);
      const right = clamp(Math.ceil((Math.max(from.x,to.x)+maximum)*columns/100),0,columns-1);
      const top = clamp(Math.floor((Math.min(from.y,to.y)-maximum)*rows/100),0,rows-1);
      const bottom = clamp(Math.ceil((Math.max(from.y,to.y)+maximum)*rows/100),0,rows-1);
      minX = Math.min(minX,left); maxX = Math.max(maxX,right);
      minY = Math.min(minY,top); maxY = Math.max(maxY,bottom);
      const dx = to.x-from.x, dy = to.y-from.y;
      const inverseLength = 1/(dx*dx+dy*dy || 1);
      for (let gy = top; gy <= bottom; gy++) for (let gx = left; gx <= right; gx++) {
        const x = gx*100/columns-from.x, y = gy*100/rows-from.y;
        const along = clamp((x*dx+y*dy)*inverseLength,0,1);
        const vx = x-dx*along, vy = y-dy*along;
        const squared = vx*vx+vy*vy, reachSquared = lerp(fromReach,toReach,along)**2;
        if (squared >= reachSquared) continue;
        const i = gy*columns+gx;
        bounds[i] = Math.max(bounds[i], 1-squared/reachSquared);
      }
    }

    if (path.length === 1) stamp(path[0],path[0]);
    for (let index = 1; index < path.length; index++) {
      const from = path[index-1], to = path[index];
      // Short bounding boxes keep long diagonal segments from revisiting most of the grid.
      const pieces = Math.min(32,Math.max(1,Math.ceil(Math.hypot(to.x-from.x,to.y-from.y)/(reach*2))));
      let start = from;
      for (let step = 1; step <= pieces; step++) {
        const end = { x:lerp(from.x,to.x,step/pieces),y:lerp(from.y,to.y,step/pieces) };
        stamp(start,end);
        start = end;
      }
    }
    const before = feature.elevationTool === 'smooth' ? relief.slice() : relief;
    for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
      const i = y*columns+x;
      if (!bounds[i]) continue;
      const distance = Math.sqrt(1-bounds[i])*(1+roughness);
      if (erasing) {
        const rough = (field(x+649,y-35,11)-.5)*.22;
        const coverage = 1-ease(1-feather,1.01,distance+rough);
        if (coverage < .006) continue;
        relief[i] = lerp(relief[i],-2250,coverage);
        painted[i] = mixColor(painted[i],texel(0,i,x,y),coverage);
        waterCover[i] = Math.round(lerp(waterCover[i],255,coverage));
        deposits.depth[i] *= 1-coverage;
        deposits.vents[i] *= 1-coverage;
        deposits.stone[i] *= 1-coverage;
        modified[i] = Math.max(modified[i],Math.round(coverage*255));
      } else if (material >= 0) {
        const uneven = (field(x,y,14)*1.3+field(x+material*73,y-31,4)*.7-1)*roughness;
        const coverage = 1-ease(1-feather,1.02,distance+uneven);
        if (coverage < .006) continue;
        const previousDepth = deposits.kinds[i] === material ? deposits.depth[i] : 0;
        const total = Math.min(6,previousDepth + coverage);
        if (previousDepth || coverage > .3) {
          deposits.kinds[i] = material;
          deposits.depth[i] = total;
        }
        const color = deepenColor(texel(material,i,x,y),material,total,x,y);
        painted[i] = mixColor(painted[i],color,coverage);
        waterCover[i] = Math.round(lerp(waterCover[i],material === 0 ? 255 : 0,coverage));
        if (feature.preserveShape) continue;
        const ground = relief[i];
        let next;
        if (material === 0) {
          next = lerp(ground,Math.min(ground-Math.max(22,130/(1+previousDepth*.25)),-140),coverage);
        } else if (mountain) {
          const network = rockHeights[i] ||= ridges(x,y);
          const shoulder = 1-ease(.49,1.03,distance+uneven*.5);
          const rise = network*shoulder*coverage/(1+previousDepth*.24);
          next = lerp(ground,Math.max(ground,55),coverage)+rise;
          deposits.stone[i] = Math.max(deposits.stone[i],Math.round(coverage*255));
        } else {
          const character = groundRise[material]*(.35+field(x+71*material,y-100,material === 3 ? 22 : 37));
          next = lerp(ground,Math.max(ground+character/(1+previousDepth*.4),45),coverage);
          deposits.stone[i] *= 1-coverage;
        }
        if (Math.abs(next-ground) < 1) continue;
        relief[i] = clamp(next,-2500,9000);
        modified[i] = Math.max(modified[i],Math.round(coverage*255));
      } else {
        const weight = Math.max(0,1-distance)**2;
        const force = feature.strength / 100;
        let shift = 0;
        if (feature.elevationTool === 'raise') shift = 1800 * force * weight;
        if (feature.elevationTool === 'lower') shift = -1800 * force * weight;
        if (volcano) {
          const flankDistance = clamp(distance+(field(x+53,y-43,28)-.5)*.22*ease(.26,.78,distance),0,1);
          const flanks = (1-flankDistance)**1.6;
          const crater = (1-ease(.06,.27,flankDistance))*.74;
          const channels = (field(x-78,y+50,21)-.5)*.18;
          shift = 3200*force*Math.max(0,flanks*(1+channels)-crater);
          deposits.vents[i] = Math.min(5,deposits.vents[i] + force*(1-ease(.38,.95,flankDistance)));
          const rockWeight = clamp(flanks*force*2.3,0,1);
          painted[i] = mixColor(painted[i],texel(rock,i,x,y),rockWeight);
          deposits.stone[i] = Math.max(deposits.stone[i],Math.round(rockWeight*255));
          waterCover[i] *= 1-rockWeight;
        }
        if (feature.elevationTool === 'smooth') {
          const near = before[indexAt(x-6,y)]+before[indexAt(x+6,y)]+before[indexAt(x,y-6)]+before[indexAt(x,y+6)];
          shift = (near/4-before[i])*force*weight;
        }
        const ground = relief[i];
        relief[i] = clamp(ground + shift, -2500, 9000);
        if (feature.elevationTool === 'raise' && relief[i] > 0 && waterCover[i]) {
          waterCover[i] *= 1-ease(0,400,Math.min(shift,relief[i]));
        }
        modified[i] = Math.max(modified[i],Math.round(ease(0,.25,weight)*255));
      }
    }
  }

  function rebuild(features, preview) {
    const next = { ...mapTerrainDefaults, ...doc.mapTerrain };
    if (next.vegetation !== settings.vegetation) {
      textureCache = [];
      cachedGrid = null;
      if (builtin) preset = makeTemplateTerrain(doc.mode,columns,rows,ridges,next.vegetation);
    }
    settings = next;
    const strokes = features.filter(authored);
    let start = 0;
    if (cachedGrid?.mountains === settings.mountains && cachedGrid.strokes.every((item,index) => item === strokes[index])) {
      ({ relief, painted, waterCover, modified, deposits } = cachedGrid);
      start = cachedGrid.strokes.length;
    } else {
      relief = base.slice();
      painted = new Uint32Array(base.length);
      waterCover = new Uint8Array(base.length);
      modified = new Uint8Array(base.length);
      deposits = { kinds:new Int8Array(base.length).fill(-1), depth:new Float32Array(base.length),
        vents:new Float32Array(base.length), stone:preset?.stone.slice() ?? new Uint8Array(base.length) };
      if (settings.mountains === 'natural') {
        for (let i = 0; i < relief.length; i++) {
          if (base[i] <= 0) continue;
          const x = i % columns, y = Math.floor(i / columns);
          const foundation = field(x+84,y-274,112);
          const ridge = 1 - Math.abs(field(x+y*.46,y-x*.24,48)*2 - 1);
          const detail = field(x-160,y+126,18);
          relief[i] += Math.max(0,foundation-.25) * (1300 + 4500*ridge**3) + detail*120;
          modified[i] = 255;
        }
      }
    }
    for (let index = start; index < strokes.length; index++) applyStroke(strokes[index]);
    cachedGrid = { mountains:settings.mountains, strokes, relief, painted, waterCover, modified, deposits };
    if (preview && authored(preview)) {
      relief = relief.slice();
      painted = painted.slice();
      waterCover = waterCover.slice();
      modified = modified.slice();
      deposits = Object.fromEntries(Object.entries(deposits).map(([name,grid]) => [name,grid.slice()]));
      applyStroke(preview);
    }
    planar = ctx.createImageData(columns, rows);
    hasRelief = builtin || modified.some(Boolean);
    const pixels = new Uint32Array(planar.data.buffer);
    const sea = settings.seaLevel;
    const wet = i => relief[i] < sea || waterCover[i] > 127;
    const nearLand = (x,y,step) => !wet(indexAt(x-step,y)) || !wet(indexAt(x+step,y)) ||
      !wet(indexAt(x,y-step)) || !wet(indexAt(x,y+step));
    for (let i = 0; i < base.length; i++) {
      const x = i % columns, y = Math.floor(i / columns), height = relief[i];
      const below = height < sea, water = below || waterCover[i] > 127;
      const flooded = below !== (base[i] < 0);
      const snow = !water && height > settings.snowline;
      if (!builtin && !painted[i] && !modified[i] && !flooded && !settings.contours && !snow) continue;
      if (water) {
        const alpha = builtin || below && (flooded || modified[i]) ? 255 : below ? waterCover[i] : painted[i]>>>24;
        if (!alpha) continue;
        const color = texel(0,i,x,y);
        const shallow = nearLand(x,y,3) ? 22 : nearLand(x,y,7) ? 13 : nearLand(x,y,13) ? 5 : 0;
        const coast = nearLand(x,y,1) ? 9 : 0;
        const depth = deposits.kinds[i] === 0 ? deposits.depth[i] : 0;
        const offset = shallow-coast - Math.min(Math.max(0,depth-1)*7,24);
        pixels[i] = packColor((color&255)+offset*.86,(color>>>8&255)+offset*1.2,(color>>>16&255)+offset,alpha);
        continue;
      }
      const west = relief[indexAt(x-2,y)], east = relief[indexAt(x+2,y)];
      const north = relief[indexAt(x,y-2)], south = relief[indexAt(x,y+2)];
      const stone = deposits.stone[i]/255;
      let shade = 0;
      if (settings.mountains !== 'hidden') {
        shade = clamp((west-east+north-south)*.23,-41,42);
        if (stone) {
          const slopeX = (west-east)*.73;
          const slopeY = (north-south)*.86;
          const normal = (slopeX*.43+slopeY*.51+75)/Math.hypot(slopeX,slopeY,112);
          const occlusion = Math.max(0,relief[indexAt(x-7,y-8)]-height-120,relief[indexAt(x-13,y-15)]-height-260);
          const ruggedShade = clamp((normal-.65)*85,-59,39)-Math.min(occlusion*.038,23);
          shade = lerp(shade,ruggedShade,stone);
        }
      }
      const step = Math.floor(height/300);
      const contour = settings.contours && (Math.floor(relief[indexAt(x+1,y)]/300) !== step ||
        Math.floor(relief[indexAt(x,y+1)]/300) !== step) ? -34 : 0;
      const baseColor = flooded ? texel(1,i,x,y) : preset?.colors[i] ?? (sourcePixels?.[4*i+3]
        ? packColor(sourcePixels[4*i],sourcePixels[4*i+1],sourcePixels[4*i+2]) : packColor(86,106,78));
      const color = mixColor((baseColor&0xffffff) | ((builtin || flooded || contour ? 255 : modified[i])<<24),painted[i],(painted[i]>>>24)/255);
      const steepness = Math.hypot(west-east,north-south);
      const snowy = snow ? mixColor(color,packColor(227,233,229),
        ease(0,620,height-settings.snowline)*(1-stone*ease(80,520,steepness)*.8)) : color;
      const tone = shade+contour;
      pixels[i] = packColor((snowy&255)+tone,(snowy>>>8&255)+tone,(snowy>>>16&255)+tone,snowy>>>24);
    }
    paint(tilted);
  }

  function offset(i) {
    if (!tilted || !hasRelief || settings.mountains === 'hidden' || (!builtin && !modified[i]) ||
        relief[i] < settings.seaLevel || waterCover[i] > 127) return 0;
    const ground = builtin ? settings.seaLevel : Math.max(settings.seaLevel,base[i]);
    return clamp((relief[i] - ground) / 8500, -.4, 1) * settings.height * .14;
  }

  function paint(nextTilt) {
    tilted = nextTilt;
    if (!planar) return;
    canvas.parentElement.classList.toggle('map-show-clouds', settings.clouds);
    if (!tilted || !hasRelief || !settings.height || settings.mountains === 'hidden') {
      ctx.putImageData(planar, 0, 0);
      return;
    }
    const projected = ctx.createImageData(columns, rows);
    const source = new Uint32Array(planar.data.buffer);
    const pixels = new Uint32Array(projected.data.buffer);
    for (let x = 0; x < columns; x++) {
      let previous = -1;
      for (let y = 0; y < rows; y++) {
        const i = indexAt(x,y);
        const next = Math.round(y - offset(i)*rows/100);
        if (source[i] >>> 24) {
          for (let target = Math.max(0, Math.min(previous+1,next)); target <= Math.min(rows-1,next); target++) {
            pixels[target*columns+x] = source[i];
          }
        }
        previous = next;
      }
    }
    ctx.putImageData(projected, 0, 0);
  }

  const sample = point => indexAt(Math.round(point.x*columns/100), Math.round(point.y*rows/100));
  function project(point) { return { x:point.x, y:point.y-offset(sample(point)) }; }
  function unproject(point) {
    if (!point || !tilted || !hasRelief) return point;
    for (let y = Math.min(100, point.y + 14); y >= Math.max(0, point.y - 6); y -= 100/rows) {
      if (Math.abs(project({ x:point.x, y }).y-point.y) <= 100/rows) return { x:point.x, y };
    }
    return point;
  }
  function spring(point) {
    const path = [point];
    let x = Math.round(point.x * (columns-1) / 100), y = Math.round(point.y * (rows-1) / 100);
    for (let step = 0; step < 220; step++) {
      const height = relief[indexAt(x,y)];
      if (height < settings.seaLevel) break;
      let best, lowest = height - 2;
      for (const dx of [-4,0,4]) for (const dy of [-4,0,4]) {
        const gx = x+dx, gy = y+dy;
        if (gx < 0 || gx >= columns || gy < 0 || gy >= rows) continue;
        const next = relief[indexAt(gx,gy)];
        if (next < lowest) { lowest = next; best = [gx,gy]; }
      }
      if (!best) break;
      [x,y] = best;
      path.push({ x:x*100/(columns-1), y:y*100/(rows-1) });
    }
    return path;
  }
  return { rebuild, paint, project, unproject, spring };
}
