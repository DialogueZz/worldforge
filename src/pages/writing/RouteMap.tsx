import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { PlotBeat, PlotLine } from '../../../electron/writing-model';
import { plotLineKinds } from '../../../electron/writing-model';
import './route-map.css';

const nodeWidth = 158;
const nodeHeight = 60;
const laneHeight = 76;
const foldedHeight = 29;
const timelineMargin = 122;
const minZoom = .5;
const maxZoom = 3;

interface RouteNode { beat: PlotBeat; lineIds: string[] }
interface Position { x: number; y: number }
type PositionedNode = RouteNode & Position;

function routePath(y: number, stops: Position[], width: number) {
  let previous = {x:0,y};
  let path = `M 0 ${y}`;
  function curve(next: Position) {
    const mid = (previous.x + next.x) / 2;
    path += ` C ${mid} ${previous.y}, ${mid} ${next.y}, ${next.x} ${next.y}`;
    previous = next;
  }
  for (const stop of stops) {
    if (stop.x - previous.x > nodeWidth + 60 && previous.x > 0) {
      curve({x:previous.x + 76,y});
      curve({x:stop.x - 76,y});
    }
    curve(stop);
  }
  const right = Math.min(previous.x + 76,width);
  curve({x:right,y});
  return `${path} H ${width}`;
}

function routeLayout(nodes: RouteNode[], lines: PlotLine[], soloId: string | null, available: number, proportional: boolean) {
  const scheduled = nodes.filter(node => node.beat.date !== null).sort((a,b) => a.beat.date!.localeCompare(b.beat.date!));
  const unscheduled = nodes.filter(node => node.beat.date === null).filter(node => !soloId || node.lineIds.includes(soloId));
  const datedByLine = new Map<string, number>();
  const totals = new Map<string, number>();
  for (const node of nodes) for (const id of node.lineIds) {
    totals.set(id,(totals.get(id) ?? 0) + 1);
    if (node.beat.date) datedByLine.set(id,(datedByLine.get(id) ?? 0) + 1);
  }
  const active = lines.filter(line => datedByLine.has(line.id));
  const lanes = new Map(active.map((line,index) => [line.id,laneHeight * (index + .5)]));
  const drawn = scheduled.filter(node => !soloId || node.lineIds.includes(soloId));
  const dates = [...new Set(drawn.map(node => node.beat.date!))];
  const width = Math.max(available, dates.length ? timelineMargin * 2 + (dates.length - 1) * (proportional ? 132 : 204) : 360);
  const first = Date.parse(dates[0]), last = Date.parse(dates[dates.length - 1]);
  const ticks = new Map(dates.map((date,index) => {
    const fraction = dates.length < 2 ? .5 : proportional ? (Date.parse(date) - first) / (last - first) : index / (dates.length - 1);
    return [date,Math.round(timelineMargin + fraction * (width - timelineMargin * 2))];
  }));
  const positioned: PositionedNode[] = [];
  let firstRecent = 0;
  let bottom = active.length * laneHeight;
  for (const node of drawn) {
    const x = ticks.get(node.beat.date!)!;
    const lineIds = soloId ? [soloId] : node.lineIds;
    const center = Math.round(lineIds.reduce((sum,id) => sum + lanes.get(id)!,0) / lineIds.length);
    while (firstRecent < positioned.length && x - positioned[firstRecent].x >= nodeWidth + 10) firstRecent++;
    let y = center;
    for (const previous of positioned.slice(firstRecent).sort((a,b) => a.y - b.y)) {
      if (previous.y - y >= nodeHeight + 9) break;
      if (y - previous.y < nodeHeight + 9) y = previous.y + nodeHeight + 9;
    }
    positioned.push({...node,x,y});
    bottom = Math.max(bottom,y + nodeHeight / 2 + 9);
  }
  const stops = new Map<string,Position[]>();
  for (const node of positioned) for (const id of node.lineIds) {
    const points = stops.get(id) ?? [];
    points.push({x:node.x,y:node.y});
    stops.set(id,points);
  }
  return { active, lanes, ticks, width, positioned, bottom, stops, totals, datedByLine, unscheduled };
}

export function RouteMap({ lines, beats, kinds, proportional, hideEmpty, zoom, onZoom, onSelect }: {
  lines: PlotLine[];
  beats: PlotBeat[];
  kinds: PlotLine['kind'][];
  proportional: boolean;
  hideEmpty: boolean;
  zoom: number;
  onZoom(zoom: number): void;
  onSelect(id: string): void;
}) {
  const [solo, setSolo] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [available, setAvailable] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const caption = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(zoom);
  const pendingScroll = useRef<Position|null>(null);
  const changeZoom = useCallback((amount: number, point?: Position) => {
    const scroll = scroller.current;
    const label = caption.current;
    if (!scroll || !label) return;
    const old = zoomRef.current;
    const next = Math.max(minZoom,Math.min(maxZoom,old * amount));
    if (old === next) return;
    const x = Math.max(0,(point?.x ?? (scroll.clientWidth + label.offsetWidth) / 2) - label.offsetWidth);
    const y = Math.max(0,(point?.y ?? (scroll.clientHeight + label.offsetHeight) / 2) - label.offsetHeight);
    const left = pendingScroll.current?.x ?? scroll.scrollLeft;
    const top = pendingScroll.current?.y ?? scroll.scrollTop;
    const ratio = next / old;
    pendingScroll.current = {x:(left + x) * ratio - x,y:(top + y) * ratio - y};
    zoomRef.current = next;
    onZoom(next);
  },[onZoom]);
  useLayoutEffect(() => {
    const scroll = scroller.current;
    const point = pendingScroll.current;
    pendingScroll.current = null;
    if (scroll && point) scroll.scrollTo(point.x,point.y);
  },[zoom]);

  useEffect(() => {
    const scroll = scroller.current;
    if (!scroll) return;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const rect = scroll.getBoundingClientRect();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? scroll.clientHeight : 1);
      changeZoom(Math.exp(-Math.max(-125,Math.min(125,delta)) * .002),{x:event.clientX - rect.left,y:event.clientY - rect.top});
    };
    scroll.addEventListener('wheel',wheel,{passive:false});
    return () => scroll.removeEventListener('wheel',wheel);
  },[changeZoom]);

  useEffect(() => {
    const scroll = scroller.current;
    const label = caption.current;
    if (!scroll || !label) return;
    const measure = () => setAvailable(Math.max(0,scroll.clientWidth - label.offsetWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroll);
    observer.observe(label);
    return () => observer.disconnect();
  },[]);

  const { byId, nodes, filtered, duplicates, duplicateIds } = useMemo(() => {
    const byId = new Map(lines.map(line => [line.id,line]));
    const filtered = lines.filter(line => kinds.includes(line.kind));
    const permitted = new Set(filtered.map(line => line.id));
    const nodes = beats.map(beat => ({beat,lineIds:[beat.lineId,...beat.relatedLineIds].filter(id => permitted.has(id))}))
      .filter(node => node.lineIds.length > 0);
    const names = new Map<string,PlotLine[]>();
    for (const line of lines) {
      const key = line.name.trim().normalize('NFKC').toLowerCase();
      const group = names.get(key) ?? [];
      group.push(line);
      names.set(key,group);
    }
    const duplicates = [...names.values()].filter(group => group.length > 1);
    const duplicateIds = new Set(duplicates.flatMap(group => group.map(line => line.id)));
    return { byId, nodes, filtered, duplicates, duplicateIds };
  },[lines,beats,kinds]);

  const soloId = solo && filtered.some(line => line.id === solo) &&
    (!hideEmpty || nodes.some(node => node.beat.date && node.lineIds.includes(solo))) ? solo : null;
  const layout = useMemo(() => routeLayout(nodes,filtered,soloId,available,proportional),[nodes,filtered,soloId,available,proportional]);
  const folded = hideEmpty ? [] : filtered.filter(line => !layout.datedByLine.has(line.id));
  const drawnLines = [...layout.active,...folded];
  const width = layout.width * zoom;
  const height = Math.max(215 * zoom,layout.bottom * zoom + folded.length * foldedHeight);
  const shownNodes = [...layout.positioned,...layout.unscheduled];
  const emphasized = shownNodes.find(node => node.beat.id === (hovered ?? focused));
  const emphasizedLines = new Set(emphasized?.lineIds);
  const isDimmed = (ids: string[]) => emphasizedLines.size > 0 && !ids.some(id => emphasizedLines.has(id));

  function nodeButton(node: RouteNode, position?: Position) {
    const { beat, lineIds } = node;
    const name = beat.title || '未命名情节';
    const activeLines = soloId ? lineIds.filter(id => id === soloId) : lineIds;
    const lineNames = activeLines.map(id => byId.get(id)?.name).join('、');
    return <button key={beat.id} type="button" className="route-node" data-route-node={beat.id} data-timed={Boolean(position)}
      data-dim={isDimmed(lineIds) || undefined} style={position ? {left:position.x * zoom,top:position.y * zoom} : undefined}
      aria-haspopup="dialog" aria-label={`${name} · ${beat.date ?? '时间未定'} · ${lineNames}`} title={name}
      onMouseEnter={() => setHovered(beat.id)} onMouseLeave={() => setHovered(null)}
      onFocus={event => {if (event.currentTarget.matches(':focus-visible')) setFocused(beat.id);}} onBlur={() => setFocused(null)}
      onClick={() => onSelect(beat.id)}>
      <span className="route-node-colors" aria-hidden="true">
        {activeLines.map(id => <i key={id} data-plot-color={byId.get(id)?.color} />)}
      </span>
      <strong>{name}</strong><small>{beat.date ?? '时间未定'} · {activeLines.length} 条线</small>
    </button>;
  }

  let lastLabel = -Infinity;
  return <div className="route-layout" aria-label="故事线路图" style={{'--route-zoom':zoom} as CSSProperties}>
    <div className="route-main">
      <div className="route-viewport">
        <div className="route-scroll" ref={scroller} tabIndex={0} aria-label="故事线与时间刻度，Ctrl 加滚轮或加减键缩放"
          onKeyDown={event => {
            const factors: Record<string,number> = {'+':1.2,'=':1.2,'-':1 / 1.2,'0':1 / zoom};
            const factor = factors[event.key];
            if (!factor || event.ctrlKey || event.metaKey || event.altKey) return;
            event.preventDefault();
            changeZoom(factor);
          }}>
          <div className="route-ruler">
            <div className="route-ruler-caption" ref={caption}>故事线</div>
            <div className="route-ruler-track" style={{width}}>
              {[...layout.ticks].map(([date,base]) => {
                const x = base * zoom;
                const labeled = x - lastLabel >= 94;
                if (labeled) lastLabel = x;
                return <time key={date} dateTime={date} title={date} style={{left:x}}>{labeled ? date : ''}</time>;
              })}
            </div>
          </div>
          <div className="route-surface">
            <div className="route-lanes" role="group" aria-label="故事线泳道">
              {drawnLines.map((line,index) => {
                const empty = !layout.datedByLine.has(line.id);
                const y = empty ? layout.bottom * zoom + (index - layout.active.length + .5) * foldedHeight : layout.lanes.get(line.id)! * zoom;
                const duplicate = duplicateIds.has(line.id);
                return <button type="button" className="route-lane" key={line.id} data-plot-color={line.color} data-empty={empty}
                  data-dim={(soloId ? soloId !== line.id : isDimmed([line.id])) || undefined} style={{top:y}}
                  aria-pressed={soloId === line.id} aria-label={`${line.name} · ${plotLineKinds[line.kind]}${duplicate ? ' · 重名' : ''}`}
                  title={`${line.name} · ${plotLineKinds[line.kind]}`} onClick={() => {
                    setSolo(current => current === line.id ? null : line.id);
                    setHovered(null);
                    if (scroller.current) scroller.current.scrollLeft = 0;
                  }}>
                  <strong>{line.name}</strong>{duplicate && <span className="route-duplicate">重名</span>}
                  <small>{layout.totals.get(line.id) ?? 0}</small>
                </button>;
              })}
            </div>
            <div className="route-drawing" style={{width,height}}>
              <svg width={width} height={height} aria-hidden="true" focusable="false">
                {[...layout.ticks].map(([date,x]) => <line key={date} className="route-guide" x1={x * zoom} x2={x * zoom} y1={0} y2={height} />)}
                <g transform={`scale(${zoom})`}>
                  {layout.active.filter(line => !soloId || line.id === soloId).map(line => <path key={line.id} className="route-path"
                    data-plot-color={line.color} data-dim={isDimmed([line.id]) || undefined}
                    d={routePath(layout.lanes.get(line.id)!,layout.stops.get(line.id) ?? [],layout.width)} />)}
                </g>
                {folded.map((line,index) => {
                  const y = layout.bottom * zoom + (index + .5) * foldedHeight;
                  return !soloId || soloId === line.id ? <line key={line.id} className="route-folded" data-dim={isDimmed([line.id]) || undefined}
                    data-plot-color={line.color} x1={0} x2={width} y1={y} y2={y} /> : null;
                })}
              </svg>
              {!layout.positioned.length && <p className="route-no-dates">{filtered.length ? '没有已定时间的情节' : '选择故事线类型后查看线路'}</p>}
              {layout.positioned.map(node => nodeButton(node,node))}
            </div>
          </div>
        </div>
        <div className="route-zoom" role="group" aria-label="线路图缩放" title="Ctrl + 滚轮缩放">
          <button type="button" aria-label="缩小线路图" disabled={zoom <= minZoom} onClick={() => changeZoom(1 / 1.2)}>−</button>
          <button type="button" aria-label={`重置线路图缩放，当前 ${Math.round(zoom * 100)}%`} onClick={() => changeZoom(1 / zoom)}>{Math.round(zoom * 100)}%</button>
          <button type="button" aria-label="放大线路图" disabled={zoom >= maxZoom} onClick={() => changeZoom(1.2)}>＋</button>
        </div>
      </div>
      <section className="route-unscheduled" aria-label="待安排">
        <h2>待安排 <small>{layout.unscheduled.length}</small></h2>
        {layout.unscheduled.length ? <div className="route-unscheduled-list">{layout.unscheduled.map(node => nodeButton(node))}</div> : <p>没有待安排的情节</p>}
      </section>
    </div>
    <aside className="route-summary" aria-label="线路图概况">
      <h2>未选中节点</h2>
      <p>选择节点可查看故事线、人物、地点与关联正文。</p>
      <p>{drawnLines.length} 条故事线 · {layout.positioned.length} 个已定时间节点 · {layout.unscheduled.length} 个待安排</p>
      {duplicates.map(group => <p className="route-duplicate-note" key={group[0].id}><span className="route-duplicate">重名</span>
        {group.length} 条故事线都叫「{group[0].name}」。</p>)}
    </aside>
  </div>;
}
