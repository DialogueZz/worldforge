export interface SettingDocument {
  id: string;
  kind: string;
  title: string;
}

export interface SettingCard extends SettingDocument {
  kind: 'card';
  category: string;
  aliases?: string;
  image?: string;
  isTemplate?: boolean;
  body?: string;
  summary?: string;
  properties?: { key: string; value: string; type?: string }[];
}

export interface CardPreviewState {
  docs: SettingDocument[];
  categories: { name: string; icon: string }[];
}

export function cardCover(card: SettingCard): string;
export function cardPropertyRows(card: SettingCard, docs: SettingDocument[]): { key: string; value: string }[];
export function bindPoolDetails(el: HTMLElement, signal: AbortSignal): void;
export function renderCardPreview(card: SettingCard, state: CardPreviewState, options?: { includePools?: boolean }): string;
