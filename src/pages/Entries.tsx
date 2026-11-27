import { useEffect, useMemo, useState } from 'react';
import { ENTRY_TYPES, FIELD_TEMPLATES, TYPE_COLORS, type Entry, type Relation, type World } from '../types';
import { EmptyState, Icon, Modal, TaskNotice, useDraftStatus, useTask, type DraftNavigation } from '../ui';

export default function Entries({ world, navigation }: { world: World; navigation: DraftNavigation }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [relations, setRelations] = useState<Relation[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');
  const [newType, setNewType] = useState(ENTRY_TYPES[0]);
  const [creating, setCreating] = useState(false);
  const [ready, setReady] = useState(false);
  const loadTask = useTask();
  const createTask = useTask();

  const load = () => loadTask.run(async () => {
    const where = { world_id: world.id };
    const [rows, links] = await Promise.all([
      window.api.list<Entry>('entries', where),
      window.api.list<Relation>('relations', where),
    ]);
    setEntries(rows);
    setRelations(links);
    setReady(true);
  }, '无法读取条目。');
  useEffect(() => { void load(); }, []);

  const shown = useMemo(() => {
    const term = query.trim().toLowerCase();
    return entries.filter(entry => (!filter || entry.type === filter) &&
      (!term || [entry.name, entry.summary, entry.tags, entry.content].some(value => value?.toLowerCase().includes(term))));
  }, [entries, query, filter]);
  const selected = entries.find(entry => entry.id === selectedId);

  const openCreate = () => navigation.beforeLeave(() => { createTask.clear(); setNewType(filter || ENTRY_TYPES[0]); setCreating(true); });
  const add = () => createTask.run(async () => {
    const fields = Object.fromEntries((FIELD_TEMPLATES[newType] || []).map(key => [key, '']));
    const entry = await window.api.create<Entry>('entries', { world_id: world.id, type: newType, name: '未命名' + newType, fields: JSON.stringify(fields) });
    setEntries(previous => [...previous, entry]);
    setQuery('');
    setFilter('');
    setSelectedId(entry.id);
    setCreating(false);
  }, '未能新建条目，请重试。');

  return <div className={`split-view entry-view ${selected ? 'has-selection' : ''}`}>
    <aside className="collection" aria-label="条目列表">
      <div className="collection-tools">
        <button className="btn full-width" onClick={openCreate} disabled={!ready}><Icon name="plus" />新建条目</button>
        <label className="search-field">
          <Icon name="search" size={16} />
          <input className="input" type="search" placeholder="搜索条目" aria-label="搜索条目名称、标签和正文" value={query} onChange={e => setQuery(e.target.value)} />
        </label>
        <div className="collection-filter">
          <span aria-live="polite">{ready ? `${shown.length} 个条目` : '正在读取…'}</span>
          <select className="input compact" aria-label="按类型筛选条目" value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="">全部类型</option>
            {ENTRY_TYPES.map(type => <option key={type}>{type}</option>)}
          </select>
        </div>
      </div>
      <ul className="collection-list">
        {shown.map(entry => <li key={entry.id}>
          <button className="collection-item" aria-current={selectedId === entry.id ? 'true' : undefined} onClick={() => {
            if (selectedId !== entry.id) navigation.beforeLeave(() => setSelectedId(entry.id));
          }}>
            <span className="type-dot" style={{ backgroundColor: TYPE_COLORS[entry.type] }} />
            <span className="item-copy"><strong>{entry.name}</strong><small>{entry.type}{entry.summary && ` · ${entry.summary}`}</small></span>
          </button>
        </li>)}
      </ul>
      {ready && !shown.length && entries.length > 0 && <p className="collection-empty">没有匹配的条目。</p>}
      {loadTask.error && <div className="collection-feedback"><TaskNotice error={loadTask.error} /><button className="btn-ghost" onClick={load}>重试</button></div>}
    </aside>
    <section className="work-area">
      {selected ? <Editor key={selected.id} entry={selected} entries={entries} relations={relations} markDirty={navigation.markDirty}
        onBack={() => navigation.beforeLeave(() => setSelectedId(null))}
        onSaved={entry => setEntries(previous => previous.map(row => row.id === entry.id ? entry : row))}
        onDeleted={() => {
          setSelectedId(null);
          setEntries(previous => previous.filter(entry => entry.id !== selectedId));
          setRelations(previous => previous.filter(link => link.source_id !== selectedId && link.target_id !== selectedId));
        }}
        onRelationAdded={link => setRelations(previous => [...previous, link])}
        onRelationRemoved={id => setRelations(previous => previous.filter(link => link.id !== id))}
      /> : ready && <EmptyState icon="entries" title={entries.length ? '选择一个条目' : '还没有条目'}
        detail={entries.length ? '从列表打开条目，继续编辑。' : '新建角色、地点或其他设定，开始整理这个世界。'} />}
    </section>
    {creating && <Modal title="新建条目" onClose={() => { if (!createTask.pending) setCreating(false); }}>
      <form className="form-stack" onSubmit={e => { e.preventDefault(); void add(); }}>
        <label className="field"><span>条目类型</span><select data-initial-focus className="input" value={newType} onChange={e => setNewType(e.target.value)}>
          {ENTRY_TYPES.map(type => <option key={type}>{type}</option>)}
        </select></label>
        <TaskNotice error={createTask.error} />
        <div className="modal-actions"><button type="button" className="btn-ghost" disabled={createTask.pending} onClick={() => setCreating(false)}>取消</button><button className="btn" disabled={createTask.pending}>{createTask.pending ? '正在创建…' : '创建条目'}</button></div>
      </form>
    </Modal>}
  </div>;
}

function Editor({ entry, entries, relations, markDirty, onBack, onSaved, onDeleted, onRelationAdded, onRelationRemoved }: {
  entry: Entry; entries: Entry[]; relations: Relation[]; onBack: () => void;
  markDirty: DraftNavigation['markDirty'];
  onSaved: (entry: Entry) => void; onDeleted: () => void;
  onRelationAdded: (relation: Relation) => void; onRelationRemoved: (id: number) => void;
}) {
  const [draft, setDraft] = useState(entry);
  const [fields, setFields] = useState<Record<string, string>>(() => JSON.parse(entry.fields || '{}'));
  const [newKey, setNewKey] = useState('');
  const [relTarget, setRelTarget] = useState('');
  const [relType, setRelType] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const saveTask = useTask();
  const relationTask = useTask();
  const deleteTask = useTask();
  const encodedFields = JSON.stringify(fields);
  const dirty = JSON.stringify(draft) !== JSON.stringify(entry) || encodedFields !== JSON.stringify(JSON.parse(entry.fields || '{}'));
  useDraftStatus(dirty, markDirty);
  const fieldName = newKey.trim();
  const fieldExists = Object.prototype.hasOwnProperty.call(fields, fieldName);

  const save = () => saveTask.run(async () => {
    const saved = await window.api.update<Entry>('entries', entry.id, { ...draft, name: draft.name.trim(), fields: encodedFields });
    setDraft(saved);
    onSaved(saved);
    return '条目已保存';
  }, '未能保存条目。编辑内容已保留，请重试。');
  const remove = () => deleteTask.run(async () => {
    await window.api.remove('entries', entry.id);
    onDeleted();
  }, '未能删除条目，请重试。');
  const addRelation = () => relationTask.run(async () => {
    const relation = await window.api.create<Relation>('relations', { world_id: entry.world_id, source_id: entry.id, target_id: Number(relTarget), type: relType.trim() });
    setRelTarget('');
    setRelType('');
    onRelationAdded(relation);
    return '关系已添加';
  }, '未能添加关系，请重试。');
  const removeRelation = (id: number) => relationTask.run(async () => {
    await window.api.remove('relations', id);
    onRelationRemoved(id);
  }, '未能移除关系，请重试。');
  const name = (id: number) => entries.find(row => row.id === id)?.name ?? '未知条目';
  const links = relations.filter(link => link.source_id === entry.id || link.target_id === entry.id);
  const backlinks = entries.filter(row => row.id !== entry.id && row.content?.includes(`[[${entry.name}]]`));

  return <>
    <div className="editor-toolbar">
      <button className="btn-ghost editor-back" onClick={onBack}><Icon name="back" size={16} />列表</button>
      <span className="save-state" role="status">{dirty ? '有未保存的更改' : '所有更改已保存'}</span>
      <button className="icon-button" aria-label="删除条目" title="删除条目" disabled={saveTask.pending} onClick={() => { deleteTask.clear(); setConfirmDelete(true); }}><Icon name="trash" size={17} /></button>
      <button className="btn" disabled={!dirty || !draft.name.trim() || saveTask.pending} onClick={save}>{saveTask.pending ? '正在保存…' : '保存条目'}</button>
    </div>
    <fieldset className="entry-editor" disabled={saveTask.pending}>
      <div className="editor-name">
        <label className="field name-field"><span>名称</span><input className="input title-input" value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
        <label className="field type-field"><span>类型</span><select className="input" value={draft.type} onChange={e => setDraft({ ...draft, type: e.target.value })}>
          {!ENTRY_TYPES.includes(draft.type) && <option>{draft.type}</option>}
          {ENTRY_TYPES.map(type => <option key={type}>{type}</option>)}
        </select></label>
      </div>
      <TaskNotice error={saveTask.error} />
      <label className="field"><span>简介</span><input className="input" placeholder="用一句话概括这个条目" value={draft.summary ?? ''} onChange={e => setDraft({ ...draft, summary: e.target.value })} /></label>
      <div className="editor-meta">
        <label className="field"><span>标签</span><input className="input" placeholder="用逗号分隔" value={draft.tags ?? ''} onChange={e => setDraft({ ...draft, tags: e.target.value })} /></label>
      </div>
      <label className="field editor-content"><span>正文 <small>使用 [[条目名]] 添加引用</small></span>
        <textarea className="input" rows={7} value={draft.content ?? ''} onChange={e => setDraft({ ...draft, content: e.target.value })} />
      </label>
      <section className="editor-section">
        <h2>属性字段</h2>
        <div className="field-grid">
          {Object.entries(fields).map(([key, value]) => <div className="field-with-action" key={key}>
            <label className="field"><span>{key}</span><input className="input" value={value} onChange={e => setFields({ ...fields, [key]: e.target.value })} /></label>
            <button className="icon-button" aria-label={`移除字段 ${key}`} title="移除字段" onClick={() => { const next = { ...fields }; delete next[key]; setFields(next); }}><Icon name="close" size={16} /></button>
          </div>)}
        </div>
        <div className="form-row">
          <input className="input short-input" aria-label="新字段名称" placeholder="新字段名称" value={newKey} onChange={e => setNewKey(e.target.value)} />
          <button className="btn-ghost" disabled={!fieldName || fieldExists} onClick={() => { setFields({ ...fields, [fieldName]: '' }); setNewKey(''); }}>添加字段</button>
        </div>
      </section>
      <section className="editor-section">
        <h2>关系</h2>
        {links.length === 0 ? <p className="muted">暂无关系</p> : <ul className="relation-list">{links.map(link => <li key={link.id}>
          <span>{name(link.source_id)} <strong>—{link.type}→</strong> {name(link.target_id)}</span>
          <button className="text-button danger-text" disabled={relationTask.pending} onClick={() => removeRelation(link.id)}>移除</button>
        </li>)}</ul>}
        <div className="form-row relation-form">
          <input className="input" aria-label="关系类型" placeholder="关系类型，例如：盟友" value={relType} onChange={e => setRelType(e.target.value)} />
          <select className="input" aria-label="目标条目" value={relTarget} onChange={e => setRelTarget(e.target.value)}>
            <option value="">选择目标条目</option>
            {entries.filter(row => row.id !== entry.id).map(row => <option key={row.id} value={row.id}>{row.type} · {row.name}</option>)}
          </select>
          <button className="btn-ghost" disabled={relationTask.pending || !relTarget || !relType.trim()} onClick={addRelation}>添加关系</button>
        </div>
        <TaskNotice error={relationTask.error} message={relationTask.message} />
      </section>
      {(backlinks.length > 0 || entry.updated_at) && <footer className="entry-footer">
        {backlinks.length > 0 && <p>被引用于：{backlinks.map(row => row.name).join('、')}</p>}
        {entry.updated_at && <p>最后更新：{entry.updated_at}</p>}
      </footer>}
    </fieldset>
    {confirmDelete && <Modal title="删除条目" onClose={() => { if (!deleteTask.pending) setConfirmDelete(false); }}>
      <p className="modal-copy">「{entry.name}」及与它关联的关系将被删除。</p>
      <TaskNotice error={deleteTask.error} />
      <div className="modal-actions"><button data-initial-focus className="btn-ghost" disabled={deleteTask.pending} onClick={() => setConfirmDelete(false)}>取消</button><button className="btn-danger" disabled={deleteTask.pending} onClick={remove}>删除条目</button></div>
    </Modal>}
  </>;
}
