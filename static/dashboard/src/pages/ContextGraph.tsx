import { ArrowRight, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from '../app/router';
import { useSnapshot } from '../app/store';
import { SeverityBadge, SourceIcon } from '../components/ui/badges';
import { Button, Card, CardHeader, PageHeader, Select } from '../components/ui/primitives';
import { EmptyState, NoSourcesState } from '../components/ui/states';
import { buildGraph, hasSources, isActive, type GraphEdge, type GraphNode, type GraphNodeKind } from '../domain/selectors';
import { cx } from '../lib/format';

const COLUMNS: { kind: GraphNodeKind; label: string }[] = [
  { kind: 'decision', label: 'Decisions' },
  { kind: 'page', label: 'Confluence pages' },
  { kind: 'requirement', label: 'Requirements' },
  { kind: 'issue', label: 'Jira issues' },
];
const NODE_W = 200;
const NODE_H = 44;
const COL_GAP = 64;
const ROW_GAP = 12;
const TOP = 36;
const LEFT = 8;
const ARC_ROOM = 64;

const trunc = (s: string, n = 27) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Ancestors + descendants of a node: the lineage of a change. */
function lineage(id: string, edges: GraphEdge[]): Set<string> {
  const out = new Set([id]);
  const walk = (start: string, dir: 'up' | 'down') => {
    const stack = [start];
    while (stack.length) {
      const cur = stack.pop()!;
      for (const e of edges) {
        const next = dir === 'down' ? (e.from === cur ? e.to : null) : e.to === cur ? e.from : null;
        if (next && !out.has(next)) { out.add(next); stack.push(next); }
      }
    }
  };
  walk(id, 'up');
  walk(id, 'down');
  return out;
}

export function ContextGraph({ focus }: { focus?: string }) {
  const s = useSnapshot();
  const focusProject = focus ? (focus.startsWith('page:') ? s.projects.find((p) => p.space === s.pages.find((pg) => `page:${pg.id}` === focus)?.space)?.key : focus.split('-')[0]) : undefined;
  const [project, setProject] = useState<string>(focusProject ?? 'PAY');
  const [driftOnly, setDriftOnly] = useState(false);
  const [selected, setSelected] = useState<string | null>(focus ?? null);
  const [hover, setHover] = useState<string | null>(null);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => { if (focus) { setSelected(focus); if (focusProject) setProject(focusProject); } }, [focus, focusProject]);

  const graph = useMemo(() => {
    const g = buildGraph(s, project === 'all' ? undefined : project);
    if (!driftOnly) return g;
    const keep = new Set<string>();
    for (const n of g.nodes.filter((x) => x.drifting)) lineage(n.id, g.edges.filter((e) => e.drifting || e.kind !== 'depends')).forEach((id) => keep.add(id));
    return { nodes: g.nodes.filter((n) => keep.has(n.id)), edges: g.edges.filter((e) => keep.has(e.from) && keep.has(e.to)) };
  }, [s, project, driftOnly]);

  const layout = useMemo(() => {
    const pos = new Map<string, { x: number; y: number }>();
    let maxRows = 0;
    COLUMNS.forEach((col, ci) => {
      const nodes = graph.nodes.filter((n) => n.kind === col.kind).sort((a, b) => a.project.localeCompare(b.project) || a.id.localeCompare(b.id));
      maxRows = Math.max(maxRows, nodes.length);
      nodes.forEach((n, ri) => pos.set(n.id, { x: LEFT + ci * (NODE_W + COL_GAP), y: TOP + ri * (NODE_H + ROW_GAP) }));
    });
    return { pos, width: LEFT + COLUMNS.length * (NODE_W + COL_GAP) - COL_GAP + ARC_ROOM, height: TOP + maxRows * (NODE_H + ROW_GAP) + 8 };
  }, [graph]);

  const active = hover ?? selected;
  const lit = useMemo(() => (active && layout.pos.has(active) ? lineage(active, graph.edges) : null), [active, graph.edges, layout.pos]);

  useEffect(() => {
    if (!selected || !wrap.current) return;
    const el = wrap.current.querySelector<SVGGElement>(`[data-id="${CSS.escape(selected)}"]`);
    el?.scrollIntoView?.({ block: 'center', inline: 'nearest', behavior: 'smooth' });
  }, [selected, layout]);

  const selNode = graph.nodes.find((n) => n.id === selected);

  return (
    <div className="page">
      <PageHeader
        eyebrow="SYNTRA Context"
        title="Context Graph"
        description="How decisions, documentation, requirements and delivery connect. Select any node to trace its lineage; red paths carry active drift."
        actions={
          <div className="toolbar__group">
            <Select label="Project" value={project} onChange={(v) => { setProject(v); setSelected(null); }} options={[{ value: 'all', label: 'All projects' }, ...s.projects.map((p) => ({ value: p.key, label: `${p.key} · ${p.name}` }))]} />
            <label className="toggle">
              <input type="checkbox" checked={driftOnly} onChange={(e) => setDriftOnly(e.target.checked)} />
              <span className="toggle__track" aria-hidden><span className="toggle__thumb" /></span>
              <span>Drift paths only</span>
            </label>
          </div>
        }
      />

      <div className="grid grid--graph">
        <Card className="card--flush graph-card">
          <div className="legend legend--graph" aria-hidden>
            {COLUMNS.map((c) => <span key={c.kind} className="legend__item"><i className={`legend__dot legend__dot--${c.kind}`} />{c.label}</span>)}
            <span className="legend__item"><i className="legend__line legend__line--drift" />Drift path</span>
            <span className="legend__item"><i className="legend__line legend__line--dep" />Depends on</span>
          </div>
          {!hasSources(s) ? (
            <NoSourcesState what="connections" />
          ) : graph.nodes.length === 0 ? (
            <EmptyState title="Nothing to show" description="No nodes match these filters." />
          ) : (
            <div className="graph" ref={wrap}>
              <svg viewBox={`0 0 ${layout.width} ${layout.height}`} role="group" aria-label="Context graph" className={cx('graph__svg', lit && 'has-focus')}>
                {COLUMNS.map((c, ci) => (
                  <text key={c.kind} x={LEFT + ci * (NODE_W + COL_GAP)} y={16} className="graph__col">{c.label.toUpperCase()}</text>
                ))}
                <g>
                  {graph.edges.map((e) => {
                    const a = layout.pos.get(e.from);
                    const b = layout.pos.get(e.to);
                    if (!a || !b) return null;
                    let d: string;
                    if (e.kind === 'depends') {
                      const x = a.x + NODE_W;
                      const y1 = a.y + NODE_H / 2;
                      const y2 = b.y + NODE_H / 2;
                      const bulge = Math.min(ARC_ROOM - 8, 18 + Math.abs(y2 - y1) / 10);
                      d = `M${x},${y1} C${x + bulge},${y1} ${x + bulge},${y2} ${x},${y2}`;
                    } else {
                      const x1 = a.x + NODE_W, y1 = a.y + NODE_H / 2, x2 = b.x, y2 = b.y + NODE_H / 2;
                      const mx = (x1 + x2) / 2;
                      d = `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
                    }
                    const on = lit ? lit.has(e.from) && lit.has(e.to) : false;
                    return <path key={`${e.from}-${e.to}-${e.kind}`} d={d} className={cx('edge', `edge--${e.kind}`, e.drifting && 'edge--drift', on && 'is-lit')} />;
                  })}
                </g>
                {graph.nodes.map((n) => {
                  const p = layout.pos.get(n.id)!;
                  return (
                    <NodeView
                      key={n.id}
                      node={n}
                      x={p.x}
                      y={p.y}
                      lit={lit ? lit.has(n.id) : false}
                      selected={selected === n.id}
                      onSelect={() => setSelected(selected === n.id ? null : n.id)}
                      onHover={(h) => setHover(h ? n.id : null)}
                    />
                  );
                })}
              </svg>
            </div>
          )}
        </Card>

        <Card aria-labelledby="node-h" className="graph-side">
          {selNode ? <NodeDetail node={selNode} edges={graph.edges} nodes={graph.nodes} onSelect={setSelected} /> : (
            <>
              <CardHeader id="node-h" title="Lineage" subtitle="Select a node to see what it connects to." />
              <dl className="kv">
                <div><dt>Nodes</dt><dd>{graph.nodes.length}</dd></div>
                <div><dt>Connections</dt><dd>{graph.edges.length}</dd></div>
                <div><dt>On drift paths</dt><dd className="t-critical">{graph.nodes.filter((n) => n.drifting).length}</dd></div>
              </dl>
              <p className="t-3 small">Tip: use Tab to move between nodes and Enter to select.</p>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}

function NodeView({ node, x, y, lit, selected, onSelect, onHover }: { node: GraphNode; x: number; y: number; lit: boolean; selected: boolean; onSelect: () => void; onHover: (h: boolean) => void }) {
  return (
    <g
      data-id={node.id}
      transform={`translate(${x},${y})`}
      className={cx('node', `node--${node.kind}`, node.drifting && 'is-drifting', lit && 'is-lit', selected && 'is-selected')}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`${node.kind} ${node.sub}: ${node.label}${node.drifting ? ', on an active drift path' : ''}`}
      onClick={onSelect}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(); } }}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
      onFocus={() => onHover(true)}
      onBlur={() => onHover(false)}
    >
      <rect className="node__box" width={NODE_W} height={NODE_H} rx={7} />
      <rect className="node__kind" x={0} y={8} width={3} height={NODE_H - 16} rx={1.5} />
      <text className="node__label" x={14} y={19}>{trunc(node.label)}</text>
      <text className="node__sub" x={14} y={34}>{trunc(node.sub, 34)}</text>
      {node.drifting && <circle className="node__alert" cx={NODE_W - 12} cy={12} r={4} />}
    </g>
  );
}

function NodeDetail({ node, edges, nodes, onSelect }: { node: GraphNode; edges: GraphEdge[]; nodes: GraphNode[]; onSelect: (id: string | null) => void }) {
  const s = useSnapshot();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const upstream = edges.filter((e) => e.to === node.id).map((e) => ({ n: byId.get(e.from)!, e }));
  const downstream = edges.filter((e) => e.from === node.id).map((e) => ({ n: byId.get(e.to)!, e }));
  const relatedDrifts = s.drifts.filter((d) => isActive(d) && (
    d.implementation.source.key === node.id || d.impactedIssueKeys.includes(node.id) || `page:${d.requirement.source.key}` === node.id || d.decisionIds.includes(node.id) ||
    (node.kind === 'requirement' && s.requirements.find((r) => r.id === node.id)?.linkedIssueKeys.includes(d.implementation.source.key) && s.requirements.find((r) => r.id === node.id)?.pageId === d.requirement.source.key)
  ));
  const kindToSource = { decision: 'decision', page: 'confluence', issue: 'jira', requirement: 'confluence' } as const;
  const VERB: Record<GraphEdge['kind'], [string, string]> = { records: ['Recorded in', 'Records'], defines: ['Defined by', 'Defines'], implements: ['Implements', 'Implemented by'], depends: ['Depends on', 'Blocks'] };

  const Rel = ({ items, dir }: { items: { n: GraphNode; e: GraphEdge }[]; dir: 0 | 1 }) => (
    <ul className="rel">
      {items.map(({ n, e }) => (
        <li key={n.id + e.kind}>
          <button className={cx('rel__item', e.drifting && 'is-drift')} onClick={() => onSelect(n.id)}>
            <span className="rel__verb">{VERB[e.kind][dir]}</span>
            <span className="rel__name">{n.label}</span>
            <span className="mono t-3 rel__id">{n.sub}</span>
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <div>
      <div className="node-detail__head">
        <span className="node-detail__kind"><SourceIcon kind={kindToSource[node.kind]} /> {node.kind}</span>
        <Button size="sm" variant="ghost" icon={<X size={14} />} onClick={() => onSelect(null)} aria-label="Clear selection" />
      </div>
      <h2 id="node-h" className="node-detail__title">{node.label}</h2>
      <p className="mono t-3 small">{node.sub}</p>
      {relatedDrifts.length > 0 && (
        <div className="node-detail__section">
          <h3 className="label">Active drift</h3>
          {relatedDrifts.map((d) => (
            <Link key={d.id} to={`/drifts/${d.id}`} className="rel__drift"><SeverityBadge severity={d.severity} compact /><span className="mono">{d.key}</span><span className="rel__name">{d.title}</span><ArrowRight size={12} aria-hidden /></Link>
          ))}
        </div>
      )}
      {upstream.length > 0 && <div className="node-detail__section"><h3 className="label">Upstream</h3><Rel items={upstream} dir={0} /></div>}
      {downstream.length > 0 && <div className="node-detail__section"><h3 className="label">Downstream</h3><Rel items={downstream} dir={1} /></div>}
      {upstream.length + downstream.length === 0 && <p className="t-3 small">No connections in the current view.</p>}
    </div>
  );
}
