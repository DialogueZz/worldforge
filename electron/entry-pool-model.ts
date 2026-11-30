
export const poolLimits = { types: 100, grades: 100, entries: 2000, name: 100, summary: 500, description: 12000 };

export interface PoolGrade { id: string; name: string; color: string }
export interface PoolEntry { id: string; gradeId: string; name: string; summary: string; description: string }
export interface PoolType { id: string; name: string; grades: PoolGrade[]; entries: PoolEntry[] }
export interface PoolDocument { kind: 'entry-pool'; id: string; title: string; activeTypeId: string; poolTypes: PoolType[] }
export interface PoolReference { poolId: string; poolTypeId: string; entryIds: string[] }

const safeId = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value);
const text = (value: unknown, limit: number): value is string => typeof value === 'string' && value.length <= limit;
const name = (value: unknown): value is string => text(value, poolLimits.name) && !!value.trim();
const list = (value: unknown, limit: number, check: (item: any) => boolean): value is { id: string }[] =>
  Array.isArray(value) && value.length <= limit && value.every(item => item && safeId(item.id) && check(item)) &&
  new Set(value.map(item => item.id)).size === value.length;

export function validPoolDocument(doc: any) {
  return (doc.activeTypeId === '' || safeId(doc.activeTypeId)) &&
    list(doc.poolTypes, poolLimits.types, type => {
      if (!name(type.name) || !list(type.grades, poolLimits.grades, grade =>
        name(grade.name) && typeof grade.color === 'string' && /^#[0-9a-f]{6}$/i.test(grade.color))) return false;
      const grades = new Set(type.grades.map((grade: {id: string}) => grade.id));
      return list(type.entries, poolLimits.entries, entry =>
        grades.has(entry.gradeId) && name(entry.name) && text(entry.summary, poolLimits.summary) &&
        text(entry.description, poolLimits.description));
    });
}

export function validPoolReference(property: any) {
  const pair = (property.poolId === '' && property.poolTypeId === '') || (safeId(property.poolId) && safeId(property.poolTypeId));
  return pair && Array.isArray(property.entryIds) && property.entryIds.length <= poolLimits.entries &&
    property.entryIds.every(safeId) && new Set(property.entryIds).size === property.entryIds.length;
}

export function resolvePoolType(property: PoolReference, pools: ReadonlyMap<string, PoolDocument>) {
  return pools.get(property.poolId)?.poolTypes.find(type => type.id === property.poolTypeId);
}

export function poolDocuments(docs: readonly any[]): Map<string, PoolDocument> {
  return new Map(docs.filter(doc => doc.kind === 'entry-pool').map(doc => [doc.id, doc]));
}

export function selectedPoolEntries(type: PoolType, ids: string[]) {
  const entries = new Map(type.entries.map(entry => [entry.id, entry]));
  return ids.flatMap(id => {
    const entry = entries.get(id);
    return entry ? [entry] : [];
  });
}

export function prunePoolReferences(docs: any[]) {
  const pools = poolDocuments(docs);
  for (const pool of pools.values()) {
    if (!pool.poolTypes.some(type => type.id === pool.activeTypeId)) pool.activeTypeId = pool.poolTypes[0]?.id ?? '';
  }
  for (const doc of docs) {
    if (doc.kind !== 'card') continue;
    for (const property of doc.properties) {
      if (property.type !== 'entry-pool') continue;
      const type = resolvePoolType(property, pools);
      if (!type) {
        property.poolId = '';
        property.poolTypeId = '';
        property.entryIds = [];
        continue;
      }
      property.entryIds = selectedPoolEntries(type, property.entryIds).map(entry => entry.id);
    }
  }
}
