export const embeddedTools = {
  radar: { label: '雷达图', icon: 'radar', title: '新雷达图' },
  dialogue: { label: '对话列表', icon: 'dialogue', title: '新对话列表' },
  table: { label: '表格', icon: 'table', title: '新表格' },
  model: { label: '3D 模型查看器', icon: 'cube', title: '新 3D 模型' },
} as const;

export const embeddedKinds = Object.keys(embeddedTools);
export const modelFormats = ['glb', 'gltf', 'fbx', 'obj', 'stl', 'ply'];
export const modelSizeLimit = 20 * 1024 * 1024;
export const timelineZoom = { min: .15, max: 16 };
export const radarAxisLimit = 12;
export const radarPresetLimit = 30;
export const dialogueLineLimit = 300;
export const tableColumnLimit = 20;
export const tableRowLimit = 300;
export const tableFilterLimit = 240;
export const tableColumnTypes = { text: '文本', number: '数字', date: '日期' } as const;

const id = (value: unknown) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value);
const text = (value: unknown, max: number) => typeof value === 'string' && value.length <= max;
const uniqueItems = (items: unknown, min: number, max: number, check: (item: any) => boolean) =>
  Array.isArray(items) && items.length >= min && items.length <= max &&
  items.every(item => item && id(item.id) && check(item)) && new Set(items.map(item => item.id)).size === items.length;

const validRadarAxes = (axes: unknown) => uniqueItems(axes, 3, radarAxisLimit, axis =>
  text(axis.label, 60) && typeof axis.color === 'string' && /^#[a-f0-9]{6}$/i.test(axis.color) &&
  Number.isSafeInteger(axis.max) && axis.max >= 1 && axis.max <= 9999 &&
  Number.isSafeInteger(axis.value) && axis.value >= 0 && axis.value <= axis.max);

export function validRadarPresets(value: unknown): boolean {
  return value == null || uniqueItems(value, 0, radarPresetLimit, preset =>
    text(preset.name,100) && preset.name.trim() && validRadarAxes(preset.axes));
}

export function validTableValue(value: unknown, type: keyof typeof tableColumnTypes): boolean {
  if (typeof value !== 'string' || value.length > 1000) return false;
  if (value === '' || type === 'text') return true;
  if (type === 'number') return /^-?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value) && Number.isFinite(Number(value));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validTableView(view: any, columns: { id: string }[]): boolean {
  if (view == null) return true;
  const column = (value: unknown) => value === null || columns.some(item => item.id === value);
  return typeof view === 'object' && text(view.query, tableFilterLimit) &&
    column(view.filterBy) && column(view.groupBy) && column(view.sortBy) &&
    (view.direction === 'asc' || view.direction === 'desc');
}

export function validEmbeddedDocument(doc: any): boolean {
  switch (doc.kind) {
    case 'radar':
      return validRadarAxes(doc.axes) && (doc.radarPresetId == null || id(doc.radarPresetId)) &&
        (doc.radarControlsHidden == null || typeof doc.radarControlsHidden === 'boolean');
    case 'dialogue':
      return uniqueItems(doc.lines, 0, dialogueLineLimit, line =>
        (line.mode === 'dialogue' || line.mode === 'narration') && (line.speakerId === null || id(line.speakerId)) &&
        text(line.speakerName, 120) && text(line.text, 4000));
    case 'table':
      return uniqueItems(doc.columns, 1, tableColumnLimit, column =>
        text(column.label, 80) && typeof column.type === 'string' && Object.prototype.hasOwnProperty.call(tableColumnTypes, column.type)) &&
        uniqueItems(doc.rows, 0, tableRowLimit, row => Array.isArray(row.cells) &&
          row.cells.length === doc.columns.length && row.cells.every((value: unknown, index: number) =>
            validTableValue(value, doc.columns[index].type))) && validTableView(doc.tableView, doc.columns);
    case 'model': {
      const asset = doc.asset;
      return asset === null || Boolean(asset && text(asset.name, 255) && asset.name.trim() &&
        modelFormats.includes(asset.format) && typeof asset.data === 'string' && asset.data.length > 0 &&
        asset.data.length % 4 === 0 && asset.data.length * 3 / 4 - (asset.data.endsWith('==') ? 2 : Number(asset.data.endsWith('='))) <= modelSizeLimit &&
        /^[A-Za-z0-9+/]+={0,2}$/.test(asset.data));
    }
    default:
      return false;
  }
}
