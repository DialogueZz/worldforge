export const mapLimits = { layers:24, features:1500, points:512, minZoom:.5, maxZoom:6, maxWidthKm:100_000_000 };
export const defaultMapLayer = 'default';
export const mapTemplates = { 'terrain-island':'海岛', 'terrain-plains':'平原', 'terrain-mountains':'山脉' };
export const routeSpeed = { 步行:4.5, 骑马:8, 马车:6, 乘船:10 };
export const routePace = { 轻松:.8, 常速:1, 艰难:.55 };
export const mapBiomes = {
  water:['海洋与湖泊','#4d879f'], grass:['草原','#a8af68'], farm:['农田','#c5ac67'],
  desert:['沙漠','#d9b87e'], cracked:['裂隙之地','#ba885e'], forest:['森林','#64884e'],
  pine:['松树林','#3e7061'], jungle:['丛林','#416e3c'], marsh:['沼泽','#829472'],
  tundra:['苔原','#b8bdb0'], mountain:['山脉','#8e8276'],
};
export const mapElevationTools = { raise:'升高', lower:'降低', smooth:'平滑', volcano:'火山' };
export const mapRiverTools = { points:'点绘制', freehand:'徒手', spring:'泉水', lake:'湖泊' };
export const mapTerrainDefaults = {
  seaLevel:0, snowline:2800, mountains:'painted', height:40, contours:false, vegetation:true, clouds:false,
};
export const mapPinIcons = { pin:'图钉', home:'聚落', building:'建筑', flag:'据点', star:'地标' };

const mapKinds = new Set(['road', 'river', 'region', 'route', 'label', 'biome', 'elevation', 'lake', 'erase']);
const safeId = (value: unknown) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const between = (value: unknown, min: number, max: number) => finite(value) && value >= min && value <= max;
const shortText = (value: unknown, limit: number) => typeof value === 'string' && value.length <= limit;
const own = (object: object, key: unknown) => typeof key === 'string' && Object.prototype.hasOwnProperty.call(object, key);

export function validMapWorkspace(doc: any) {
  const layerIds = new Set([defaultMapLayer]);
  if (doc.mapLayers != null) {
    if (!Array.isArray(doc.mapLayers) || doc.mapLayers.length > mapLimits.layers) return false;
    layerIds.clear();
    for (const layer of doc.mapLayers) {
      if (!layer || !safeId(layer.id) || layerIds.has(layer.id) || !shortText(layer.name, 100) || !layer.name.trim() || typeof layer.hidden !== 'boolean') return false;
      layerIds.add(layer.id);
    }
    if (!layerIds.has(defaultMapLayer)) return false;
  }
  if (doc.mapActiveLayerId != null && !layerIds.has(doc.mapActiveLayerId)) return false;
  if (doc.mapMode != null && !['edit', 'travel'].includes(doc.mapMode)) return false;
  if (doc.mapWidthKm != null && !between(doc.mapWidthKm, .001, mapLimits.maxWidthKm)) return false;
  if (doc.mapView != null && (!finite(doc.mapView.x) || !finite(doc.mapView.y) ||
      !between(doc.mapView.zoom, mapLimits.minZoom, mapLimits.maxZoom) || typeof doc.mapView.tilted !== 'boolean')) return false;
  if (doc.mapTerrain != null) {
    const settings = doc.mapTerrain;
    if (!between(settings.seaLevel, -1000, 3000) || !between(settings.snowline, 0, 8000) ||
        !between(settings.height, 0, 100) || !['painted', 'natural', 'hidden'].includes(settings.mountains) ||
        !['contours', 'vegetation', 'clouds'].every(key => typeof settings[key] === 'boolean')) return false;
  }
  if (doc.markers.some((marker: any) => !layerIds.has(marker.layerId ?? defaultMapLayer) ||
      (marker.cardId != null && !safeId(marker.cardId)) ||
      (marker.icon != null && !own(mapPinIcons, marker.icon)) ||
      (marker.locked != null && typeof marker.locked !== 'boolean'))) return false;
  if (doc.mapFeatures == null) return true;
  if (!Array.isArray(doc.mapFeatures) || doc.mapFeatures.length > mapLimits.features) return false;
  const ids = new Set<string>();
  for (const feature of doc.mapFeatures) {
    if (!feature || !safeId(feature.id) || ids.has(feature.id) || !mapKinds.has(feature.kind) || !layerIds.has(feature.layerId) ||
        !shortText(feature.title, 100) || !shortText(feature.description, 1000) ||
        typeof feature.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(feature.color) ||
        !Array.isArray(feature.points) || feature.points.length > mapLimits.points ||
        !feature.points.every((point: any) => point && between(point.x, 0, 100) && between(point.y, 0, 100))) return false;
    ids.add(feature.id);
    const minimum = feature.kind === 'region' ? 3 : ['river', 'road', 'route'].includes(feature.kind) ? 2 : 1;
    if (feature.points.length < minimum || (feature.kind === 'label' && feature.points.length !== 1)) return false;
    if (['biome', 'elevation', 'erase'].includes(feature.kind) && !between(feature.width, 1, 18)) return false;
    if (feature.kind === 'erase' && feature.layerId !== defaultMapLayer) return false;
    if (feature.shapeIds != null && (feature.kind !== 'erase' || !Array.isArray(feature.shapeIds) ||
        feature.shapeIds.length > mapLimits.features || !feature.shapeIds.every(safeId))) return false;
    if (feature.shapeIds != null && (feature.kind !== 'erase' || !Array.isArray(feature.shapeIds) ||
        feature.shapeIds.length > mapLimits.features || !feature.shapeIds.every(safeId))) return false;
    if (feature.biome != null && (feature.kind !== 'biome' || !own(mapBiomes, feature.biome) ||
        typeof feature.preserveShape !== 'boolean')) return false;
    if (feature.elevationTool != null && (feature.kind !== 'elevation' || !own(mapElevationTools, feature.elevationTool) ||
        !between(feature.strength, 1, 100))) return false;
    if (feature.kind === 'river' && feature.style != null &&
        !['points', 'freehand', 'spring'].includes(feature.style)) return false;
    if (feature.kind === 'lake' && (feature.points.length !== 1 || !between(feature.width, 1, 18))) return false;
    if (feature.kind === 'region' && feature.strength != null && !between(feature.strength, 5, 100)) return false;
    if (feature.kind === 'road' && !['road', 'trail'].includes(feature.style)) return false;
    if (feature.kind === 'route' && (!Array.isArray(feature.legs) || feature.legs.length !== feature.points.length - 1 ||
        !feature.legs.every((leg: any) => leg && own(routeSpeed, leg.transport) && own(routePace, leg.pace)))) return false;
  }
  return true;
}
