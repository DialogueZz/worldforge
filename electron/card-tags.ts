export const cardTagSeparator = /[#＃,，、]/;

export function splitCardTags(value: string) {
  return value.split(cardTagSeparator).map(name => name.trim()).filter(Boolean);
}

export function uniqueCardTags(names: string[]) {
  const byName = new Map<string, string>();
  for (const name of names) {
    const key = name.toLocaleLowerCase();
    if (!byName.has(key)) byName.set(key, name);
  }
  return [...byName.values()];
}

export function formatCardTags(names: string[]) {
  return names.map(name => '#' + name).join(' ');
}
