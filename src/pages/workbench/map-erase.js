import { clamp } from './map-materials.js';

function pointDistance(point, from, to) {
  const dx = to.x-from.x, dy = to.y-from.y;
  const along = clamp(((point.x-from.x)*dx+(point.y-from.y)*dy)/(dx*dx+dy*dy || 1),0,1);
  return (point.x-from.x-dx*along)**2+(point.y-from.y-dy*along)**2;
}

const cross = (a,b,p) => (b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x);

export function erasedAt(stroke, point) {
  const radiusSquared = (stroke.width/2)**2;
  return stroke.points.some((end,index) =>
    pointDistance(point,stroke.points[index ? index-1 : 0],end) <= radiusSquared);
}

function segmentDistance(a,b,c,d) {
  if (cross(a,b,c)*cross(a,b,d) < 0 && cross(c,d,a)*cross(c,d,b) < 0) return 0;
  return Math.min(pointDistance(a,c,d),pointDistance(b,c,d),pointDistance(c,a,b),pointDistance(d,a,b));
}

function includesPoint(point, polygon) {
  let inside = false;
  for (let index = 0, previous = polygon.length-1; index < polygon.length; previous = index++) {
    const a = polygon[index], b = polygon[previous];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x-a.x)*(point.y-a.y)/(b.y-a.y)+a.x) inside = !inside;
  }
  return inside;
}

export function hitsErasedObject(stroke, object) {
  const points = object.points ?? [object];
  const radius = stroke.width/2 + (object.width ? object.width/2 : .7);
  const squared = radius*radius;
  const closed = object.kind === 'region' && points.length > 2;
  for (let index = 0; index < stroke.points.length; index++) {
    const a = stroke.points[index ? index-1 : 0], b = stroke.points[index];
    if (closed && includesPoint(b,points)) return true;
    for (let edge = 0; edge < points.length; edge++) {
      const start = points[edge ? edge-1 : closed ? points.length-1 : 0], end = points[edge];
      if (Math.max(a.x,b.x)+radius < Math.min(start.x,end.x) || Math.min(a.x,b.x)-radius > Math.max(start.x,end.x) ||
          Math.max(a.y,b.y)+radius < Math.min(start.y,end.y) || Math.min(a.y,b.y)-radius > Math.max(start.y,end.y)) continue;
      if (segmentDistance(a,b,start,end) <= squared) return true;
    }
  }
  return false;
}
