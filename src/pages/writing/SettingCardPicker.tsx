import { useState, type ReactNode } from 'react';
import { Modal } from '../../ui';
import { cardCover, cardPropertyRows, type CardPreviewState, type SettingCard } from '../workbench/editors.js';

export default function SettingCardPicker({ title, state, error, onSelect, onClose, actions }: {
  title: string;
  state: CardPreviewState;
  error?: string;
  onSelect(card: SettingCard): void;
  onClose(): void;
  actions?: ReactNode;
}) {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const matches = state.docs.filter((doc): doc is SettingCard => doc.kind === 'card').filter(card => !card.isTemplate &&
    [card.title, card.category, card.aliases, card.summary, card.body].some(value => value?.toLowerCase().includes(needle))).slice(0, 100);

  return <Modal title={title} onClose={onClose}>
    <div className="writing-form">
      <label>搜索设定<input data-initial-focus value={query} onChange={e => setQuery(e.target.value)} placeholder="名称、类型或正文" /></label>
      {error ? <p role="alert">{error}</p> : !matches.length && <p className="writing-muted">没有匹配的设定文档。</p>}
      <ul className="reference-list search-results">{matches.map(item => <li key={item.id}>
        <button type="button" className="reference-picker-card" onClick={() => onSelect(item)}>
          <img src={cardCover(item)} alt="" loading="lazy" />
          <span><strong>{item.title}</strong><small>{item.category}</small>
            {cardPropertyRows(item, state.docs).slice(0, 3).map((field, index) => <small key={index}>{field.key} · {field.value}</small>)}
          </span>
        </button>
      </li>)}</ul>
      {actions}
    </div>
  </Modal>;
}
