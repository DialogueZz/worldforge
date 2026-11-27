import { useEffect, useState, type MouseEvent } from 'react';
import type { Entry, MapRow, Marker, World } from '../types';
import { EmptyState, Icon, Modal, TaskNotice, useDraftStatus, useTask, type DraftNavigation } from '../ui';

const fileUrl = (path: string) => {
  if (/^data:image\/(png|jpeg|webp|gif);base64,/.test(path)) return path;
  const normalized = path.replace(/\\/g, '/');
  const url = normalized.startsWith('/') ? 'file://' + normalized : 'file:///' + normalized;
  return encodeURI(url).replace(/#/g, '%23').replace(/\?/g, '%3F');
};

export default function Maps({ world, navigation }: { world: World; navigation: DraftNavigation }) {
  const [maps, setMaps] = useState<MapRow[]>([]);
  const [mapId, setMapId] = useState<number | null>(null);
  const [markers, setMarkers] = useState<Marker[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [placing, setPlacing] = useState(false);
  const [selected, setSelected] = useState<Marker | null>(null);
  const [zoom, setZoom] = useState(1);
  const [imageFailed, setImageFailed] = useState(false);
  const [markersFailed, setMarkersFailed] = useState(false);
  const [markersReady, setMarkersReady] = useState(false);
  const [ready, setReady] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [mapName, setMapName] = useState('');
  const [deleting, setDeleting] = useState<'map' | 'marker' | null>(null);
  const loadTask = useTask();
  const markerTask = useTask();
  const dialogTask = useTask();
  const map = maps.find(row => row.id === mapId);
  const savedMarker = markers.find(row => row.id === selected?.id);
  const linkedSummary = entries.find(entry => entry.id === selected?.entry_id)?.summary;
  const dirty = selected !== null && savedMarker !== undefined && (
    selected.label !== savedMarker.label || selected.color !== savedMarker.color || selected.entry_id !== savedMarker.entry_id
  );
  useDraftStatus(dirty, navigation.markDirty);

  const load = () => loadTask.run(async () => {
    const where = { world_id: world.id };
    const [rows, linkedEntries] = await Promise.all([
      window.api.list<MapRow>('maps', where), window.api.list<Entry>('entries', where),
    ]);
    setMaps(rows);
    setEntries(linkedEntries);
    setMapId(rows[0]?.id ?? null);
    setReady(true);
  }, '无法读取地图。');
  useEffect(() => { void load(); }, []);

  useEffect(() => {
    if (mapId === null) return;
    let active = true;
    window.api.list<Marker>('markers', { map_id: mapId }).then(rows => {
      if (active) { setMarkers(rows); setMarkersReady(true); }
    }, () => {
      if (active) setMarkersFailed(true);
    });
    return () => { active = false; };
  }, [mapId]);

  const chooseMap = (id: number | null) => {
    if (mapId === id) return;
    setMapId(id);
    setMarkers([]);
    setSelected(null);
    setZoom(1);
    setPlacing(false);
    setImageFailed(false);
    setMarkersFailed(false);
    setMarkersReady(false);
    markerTask.clear();
  };
  const openUpload = () => navigation.beforeLeave(() => { dialogTask.clear(); setMapName(''); setUploading(true); });
  const upload = () => dialogTask.run(async () => {
    const image = await window.api.pickMapImage();
    if (!image) return;
    const row = await window.api.create<MapRow>('maps', { world_id: world.id, name: mapName.trim(), image });
    setMaps(previous => [...previous, row]);
    chooseMap(row.id);
    setUploading(false);
  }, '未能导入地图，请检查图片文件后重试。');
  const place = (event: MouseEvent<HTMLImageElement>) => {
    if (!placing || !map || !event.currentTarget.naturalWidth) return;
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - left) / width * 100;
    const y = (event.clientY - top) / height * 100;
    void markerTask.run(async () => {
      const marker = await window.api.create<Marker>('markers', { map_id: map.id, x, y, label: '新标记' });
      setMarkers(previous => [...previous, marker]);
      setSelected(marker);
      setPlacing(false);
    }, '未能添加标记，请重试。');
  };
  const save = () => markerTask.run(async () => {
    if (!selected) return;
    const saved = await window.api.update<Marker>('markers', selected.id, { ...selected, label: selected.label.trim() });
    setSelected(saved);
    setMarkers(previous => previous.map(row => row.id === saved.id ? saved : row));
    return '标记已保存';
  }, '未能保存标记。编辑内容已保留，请重试。');
  const openDelete = (kind: 'map' | 'marker') => { dialogTask.clear(); setDeleting(kind); };
  const remove = () => dialogTask.run(async () => {
    if (deleting === 'map' && map) {
      await window.api.remove('maps', map.id);
      const remaining = maps.filter(row => row.id !== map.id);
      setMaps(remaining);
      chooseMap(remaining[0]?.id ?? null);
    }
    if (deleting === 'marker' && selected) {
      await window.api.remove('markers', selected.id);
      setMarkers(previous => previous.filter(row => row.id !== selected.id));
      setSelected(null);
    }
    setDeleting(null);
  }, '未能删除，请重试。');

  return <div className="split-view map-view">
    <aside className="collection" aria-label="地图列表">
      <div className="collection-tools">
        <button className="btn full-width" disabled={!ready || markerTask.pending} onClick={openUpload}><Icon name="upload" />导入地图</button>
        <p className="collection-count">{ready ? `${maps.length} 张地图` : '正在读取…'}</p>
      </div>
      <ul className="collection-list">
        {maps.map(row => <li key={row.id}><button className="collection-item" aria-current={mapId === row.id ? 'true' : undefined} disabled={markerTask.pending}
          onClick={() => { if (mapId !== row.id) navigation.beforeLeave(() => chooseMap(row.id)); }}><Icon name="map" size={17} /><span className="item-copy"><strong>{row.name}</strong></span></button></li>)}
      </ul>
      {loadTask.error && <div className="collection-feedback"><TaskNotice error={loadTask.error} /><button className="btn-ghost" onClick={load}>重试</button></div>}
    </aside>
    <section className="map-work-area">
      {map ? <>
        <div className="canvas-toolbar">
          <h2 title={map.name}>{map.name}</h2>
          <div className="canvas-actions">
            <button className={placing ? 'btn' : 'btn-ghost'} aria-pressed={placing} disabled={!markersReady || imageFailed || markerTask.pending} onClick={() => navigation.beforeLeave(() => { setPlacing(!placing); setSelected(null); })}>
              <Icon name="pin" size={17} />{placing ? '取消标记' : '添加标记'}
            </button>
            <div className="zoom-controls" aria-label="地图缩放">
              <button className="icon-button" disabled={zoom <= 0.25} aria-label="缩小" onClick={() => setZoom(zoom - 0.25)}><Icon name="minus" size={16} /></button>
              <button className="text-button zoom-value" aria-label="重置缩放" title="重置缩放" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
              <button className="icon-button" disabled={zoom >= 4} aria-label="放大" onClick={() => setZoom(zoom + 0.25)}><Icon name="plus" size={16} /></button>
            </div>
            <button className="icon-button" aria-label="删除地图" title="删除地图" disabled={markerTask.pending} onClick={() => openDelete('map')}><Icon name="trash" size={17} /></button>
          </div>
        </div>
        {placing && <p className="canvas-hint" role="status">点击地图上的位置放置标记。</p>}
        {markersFailed && <p className="notice notice-error" role="alert">无法读取标记。请切换页面后重试。</p>}
        {!selected && <TaskNotice error={markerTask.error} />}
        <div className="map-workspace">
          <div className="map-canvas canvas-grid">
            {imageFailed ? <EmptyState icon="map" title="地图图片无法打开" detail="请检查原图文件，或重新导入图片。" /> :
              <div className="map-image" style={{ width: `${zoom * 100}%` }}>
                <img key={map.id} src={fileUrl(map.image)} alt={map.name} className={placing ? 'placing' : ''} draggable={false} onClick={place} onError={() => setImageFailed(true)} />
                {markers.map(marker => <button className="map-pin" key={marker.id} aria-label={`编辑标记 ${marker.label}`}
                  disabled={markerTask.pending} style={{ left: `${marker.x}%`, top: `${marker.y}%`, color: marker.color }}
                  onClick={() => { if (selected?.id !== marker.id) navigation.beforeLeave(() => { setSelected(marker); setPlacing(false); markerTask.clear(); }); }}><Icon name="pin" size={28} /><span>{marker.label}</span></button>)}
              </div>}
          </div>
          {selected && <aside className="marker-panel form-stack" aria-label="标记属性">
            <div className="panel-heading"><h2>标记属性</h2><button className="icon-button" aria-label="关闭标记属性" disabled={markerTask.pending} onClick={() => navigation.beforeLeave(() => setSelected(null))}><Icon name="close" size={16} /></button></div>
            <fieldset className="form-stack marker-fields" disabled={markerTask.pending}>
              <label className="field"><span>名称</span><input className="input" value={selected.label} onChange={e => setSelected({ ...selected, label: e.target.value })} /></label>
              <label className="color-field"><span>标记颜色</span><input type="color" value={selected.color} onChange={e => setSelected({ ...selected, color: e.target.value })} /></label>
              <label className="field"><span>关联条目</span><select className="input" value={selected.entry_id ?? ''} onChange={e => setSelected({ ...selected, entry_id: e.target.value ? Number(e.target.value) : null })}>
                <option value="">不关联</option>
                {entries.map(entry => <option key={entry.id} value={entry.id}>{entry.type} · {entry.name}</option>)}
              </select></label>
              {linkedSummary && <p className="muted">{linkedSummary}</p>}
            </fieldset>
            <div className="marker-actions">
              <div className="form-row"><button className="btn" disabled={markerTask.pending || !selected.label.trim()} onClick={save}>{markerTask.pending ? '正在保存…' : '保存标记'}</button><button className="icon-button" disabled={markerTask.pending} aria-label="删除标记" title="删除标记" onClick={() => openDelete('marker')}><Icon name="trash" size={17} /></button></div>
              <TaskNotice error={markerTask.error} message={markerTask.message} />
            </div>
          </aside>}
        </div>
      </> : ready && <EmptyState icon="map" title="还没有地图" detail="导入地图图片，在图上标注地点并关联条目。" />}
    </section>
    {uploading && <Modal title="导入地图" onClose={() => { if (!dialogTask.pending) setUploading(false); }}>
      <form className="form-stack" onSubmit={e => { e.preventDefault(); if (mapName.trim()) void upload(); }}>
        <label className="field"><span>地图名称</span><input data-initial-focus className="input" value={mapName} onChange={e => setMapName(e.target.value)} required /></label>
        <p className="muted">支持 PNG、JPEG、WebP 和 GIF。</p>
        <TaskNotice error={dialogTask.error} />
        <div className="modal-actions"><button type="button" className="btn-ghost" disabled={dialogTask.pending} onClick={() => setUploading(false)}>取消</button><button className="btn" disabled={!mapName.trim() || dialogTask.pending}>{dialogTask.pending ? '正在导入…' : '选择图片'}</button></div>
      </form>
    </Modal>}
    {deleting && <Modal title={deleting === 'map' ? '删除地图' : '删除标记'} onClose={() => { if (!dialogTask.pending) setDeleting(null); }}>
      <p className="modal-copy">{deleting === 'map' ? `「${map?.name}」及其标记将被删除。` : `标记「${selected?.label}」将被删除。`}</p>
      <TaskNotice error={dialogTask.error} />
      <div className="modal-actions"><button data-initial-focus className="btn-ghost" disabled={dialogTask.pending} onClick={() => setDeleting(null)}>取消</button><button className="btn-danger" disabled={dialogTask.pending} onClick={remove}>{deleting === 'map' ? '删除地图' : '删除标记'}</button></div>
    </Modal>}
  </div>;
}
