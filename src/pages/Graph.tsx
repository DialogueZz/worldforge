import { useEffect, useRef, useState } from 'react';
import { TYPE_COLORS, type Entry, type Relation, type World } from '../types';
import { EmptyState, useTask } from '../ui';

interface Node { id: number; x: number; y: number; vx: number; vy: number; e: Entry }

export default function Graph({ world, onOpenEntries }: { world: World; onOpenEntries: () => void }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [rels, setRels] = useState<Relation[]>([]);
  const [types, setTypes] = useState<string[]>([]);
  const [hover, setHover] = useState<number | null>(null);
  const [ready, setReady] = useState(false);
  const task = useTask();
  const [, tick] = useState(0);
  const nodes = useRef<Map<number, Node>>(new Map());
  const drag = useRef<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const W = 1200, H = 800;

  const load = () => task.run(async () => {
      const where = { world_id: world.id };
      const [es, links] = await Promise.all([window.api.list<Entry>('entries', where), window.api.list<Relation>('relations', where)]);
      setEntries(es); setRels(links);
      setTypes([...new Set(es.map(e => e.type))]);
      nodes.current = new Map(es.map((e, i) => [e.id, {
        id: e.id, e, vx: 0, vy: 0,
        x: W / 2 + 300 * Math.cos(i / es.length * Math.PI * 2), y: H / 2 + 300 * Math.sin(i / es.length * Math.PI * 2) }]));
      setReady(true);
  }, '无法读取关系图。');
  useEffect(() => { void load(); }, []);

  // 简单力导向布局
  useEffect(() => {
    if (!entries.length || !types.length) return;
    let frame = 0, raf = 0;
    const step = () => {
      const ns = [...nodes.current.values()].filter(n => types.includes(n.e.type));
      for (const a of ns) for (const b of ns) if (a !== b) {
        const dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy + 0.01, f = 4000 / d2;
        a.vx += dx * f / Math.sqrt(d2); a.vy += dy * f / Math.sqrt(d2);
      }
      for (const r of rels) {
        const a = nodes.current.get(r.source_id), b = nodes.current.get(r.target_id);
        if (!a || !b || !types.includes(a.e.type) || !types.includes(b.e.type)) continue;
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.sqrt(dx * dx + dy * dy) || 1, f = (d - 160) * 0.01;
        a.vx += dx / d * f * d * 0.05; a.vy += dy / d * f * d * 0.05; b.vx -= dx / d * f * d * 0.05; b.vy -= dy / d * f * d * 0.05;
      }
      for (const n of ns) {
        n.vx += (W / 2 - n.x) * 0.002; n.vy += (H / 2 - n.y) * 0.002;
        if (drag.current !== n.id) { n.x += n.vx * 0.5; n.y += n.vy * 0.5; }
        n.vx *= 0.6; n.vy *= 0.6;
        n.x = Math.max(30, Math.min(W - 30, n.x)); n.y = Math.max(30, Math.min(H - 30, n.y));
      }
      tick(t => t + 1);
      if (frame++ < 300 || drag.current !== null) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [rels, types, entries]);

  const visible = [...nodes.current.values()].filter(n => types.includes(n.e.type));
  const related = (id: number) => hover === null || id === hover || rels.some(r => (r.source_id === hover && r.target_id === id) || (r.target_id === hover && r.source_id === id));

  if (task.error) return <EmptyState icon="graph" title={task.error}><button className="btn-ghost" onClick={load}>重试</button></EmptyState>;
  if (!ready) return <p className="loading" role="status">正在读取关系图…</p>;
  if (!entries.length) return <EmptyState icon="graph" title="关系图里还没有条目" detail="从条目页添加设定与关系，它们会出现在这里。"><button className="btn-ghost" onClick={onOpenEntries}>前往条目</button></EmptyState>;

  return (
    <div className="graph-view">
      <div className="graph-toolbar" role="group" aria-label="按条目类型筛选">
        {[...new Set(entries.map(e => e.type))].map(t => (
          <label key={t} className="check-label graph-filter">
            <input type="checkbox" checked={types.includes(t)} onChange={e => setTypes(e.target.checked ? [...types, t] : types.filter(x => x !== t))} />
            <span className="type-dot" style={{ backgroundColor: TYPE_COLORS[t] }} />{t}
          </label>))}
        <span className="graph-count">{entries.length} 个条目 · {rels.length} 条关系</span>
      </div>
      <div className="graph-canvas canvas-grid">
      {visible.length === 0 && <EmptyState icon="graph" title="没有显示的条目" detail="在上方选择至少一种条目类型。" />}
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="graph-svg" aria-label="条目关系图"
        onMouseMove={ev => {
          const node = drag.current === null ? undefined : nodes.current.get(drag.current);
          const matrix = svg.current?.getScreenCTM();
          if (!node || !matrix) return;
          const point = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(matrix.inverse());
          node.x = point.x;
          node.y = point.y;
          tick(t => t + 1);
        }}
        onMouseUp={() => (drag.current = null)} onMouseLeave={() => (drag.current = null)}>
        <defs><marker id="arr" viewBox="0 0 10 10" refX="26" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0L10,5L0,10z" className="graph-arrow" /></marker></defs>
        {rels.map(r => {
          const a = nodes.current.get(r.source_id), b = nodes.current.get(r.target_id);
          if (!a || !b || !types.includes(a.e.type) || !types.includes(b.e.type)) return null;
          const on = hover === null || hover === a.id || hover === b.id;
          return <g key={r.id} opacity={on ? 1 : 0.1}>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="graph-line" strokeWidth={1.6} markerEnd="url(#arr)" />
            <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 16} className="graph-link-label" fontSize="15" textAnchor="middle">{r.type}</text>
          </g>;
        })}
        {visible.map(n => (
          <g key={n.id} transform={`translate(${n.x},${n.y})`} opacity={related(n.id) ? 1 : 0.15} className="graph-node"
            onMouseDown={() => (drag.current = n.id)} onMouseEnter={() => setHover(n.id)} onMouseLeave={() => setHover(null)}>
            <title>{n.e.name}</title>
            <circle r={16} fill={TYPE_COLORS[n.e.type] || 'var(--accent)'} stroke="var(--paper)" strokeWidth={3} />
            <text y={39} fontSize="16" textAnchor="middle">{n.e.name.length > 20 ? n.e.name.slice(0, 20) + '…' : n.e.name}</text>
          </g>))}
      </svg>
      </div>
    </div>
  );
}
