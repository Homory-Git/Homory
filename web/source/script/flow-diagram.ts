interface Point { x: number; y: number }
interface Rect { x: number; y: number; w: number; h: number }
type Side = 'left' | 'right' | 'top' | 'bottom';
interface FlowNode { id: string; note: string }
interface FlowLink {
  from: string;
  to: string;
  label?: string;
  bidir?: boolean;
  fs?: [Side, number];
  ts?: [Side, number];
  route?: 'h' | 'v';
  lane?: number;
  ldx?: number;
  ldy?: number;
  lt?: number;
}
interface FlowData { nodes: FlowNode[]; flows: FlowLink[] }
interface RouteSpec { route?: 'h' | 'v'; lane?: number }
interface Edge {
  flow: FlowLink;
  index: number;
  fromRect: Rect;
  toRect: Rect;
  mKind?: 'h' | 'v' | 'gap' | 'outer';
  mFromSide?: Side;
  mToSide?: Side;
  mFromOffset: number;
  mToOffset: number;
  mLaneX?: number;
  points?: Point[];
}
interface LabelItem {
  x: number;
  y: number;
  rectX: number;
  rectY: number;
  w: number;
  h: number;
  group: SVGGElement;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const FLOW_ARROW = { d: 'M1.4 1.8 L8.6 5 L1.4 8.2', size: '6.5', refX: '8.5' };
const FLOW_LABEL_BOX = { px: 5, py: 2.6, rx: 3.5 };
const FLOW_LABEL_BOX_MOBILE = { px: 4, py: 2, rx: 3 };
const FLOW_LABEL_GAP = { node: 5, label: 4, edge: 3 };
const FLOW_PULSE_DASH_RATIO = 0.08;
const FLOW_PULSE_DASH_MIN = 4;
const FLOW_PULSE_DASH_MAX = 24;
const FLOW_PULSE_BASE_SPEED = 20;
const FLOW_PULSE_LENGTH_GAIN = 0.16;
const FLOW_PULSE_MAX_SPEED = 150;
const FLOW_EMIT_ANIM_MS = 600;
const MOBILE_QUERY = window.matchMedia ? window.matchMedia('(max-width: 1119px)') : null;
const REDUCED_MOTION_QUERY = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
const emitTimers: number[] = [];
const emitCleanupTimers = new WeakMap<HTMLElement, number>();

let flowLabelOffsets: Array<{ dx: number; dy: number; dist: number; diagonal: number }> | null = null;
let flowLabelOffsetsMobile: Array<{ dx: number; dy: number; dist: number; diagonal: number }> | null = null;

function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs?: Record<string, string>): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  }
  return el;
}

function flowAnchor(rect: Rect, spec?: [Side, number]): Point & { side: Side } {
  const side: Side = spec?.[0] ?? 'right';
  const off = typeof spec?.[1] === 'number' ? spec[1] : 0.5;
  let x = rect.x;
  let y = rect.y;
  if (side === 'left') y = rect.y + rect.h * off;
  else if (side === 'right') { x = rect.x + rect.w; y = rect.y + rect.h * off; }
  else if (side === 'top') x = rect.x + rect.w * off;
  else { x = rect.x + rect.w * off; y = rect.y + rect.h; }
  return { x, y, side };
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

function flowRoute(flow: RouteSpec, a: Point & { side: Side }, b: Point & { side: Side }): Point[] {
  const horizontalA = a.side === 'left' || a.side === 'right';
  const horizontalB = b.side === 'left' || b.side === 'right';
  const lane = typeof flow.lane === 'number' ? flow.lane : 0;

  if (flow.route === 'h' || (!flow.route && horizontalA && horizontalB)) {
    if (Math.abs(a.y - b.y) < 0.5) return [{ x: a.x, y: a.y }, { x: b.x, y: b.y }];
    const laneX = (a.x + b.x) / 2 + lane;
    return [{ x: a.x, y: a.y }, { x: laneX, y: a.y }, { x: laneX, y: b.y }, { x: b.x, y: b.y }];
  }
  if (flow.route === 'v' || (!flow.route && !horizontalA && !horizontalB)) {
    if (Math.abs(a.x - b.x) < 0.5) return [{ x: a.x, y: a.y }, { x: b.x, y: b.y }];
    const laneY = (a.y + b.y) / 2 + lane;
    return [{ x: a.x, y: a.y }, { x: a.x, y: laneY }, { x: b.x, y: laneY }, { x: b.x, y: b.y }];
  }
  if (horizontalA) return [{ x: a.x, y: a.y }, { x: b.x, y: a.y }, { x: b.x, y: b.y }];
  return [{ x: a.x, y: a.y }, { x: a.x, y: b.y }, { x: b.x, y: b.y }];
}

function mobileFlowSides(fromRect: Rect, toRect: Rect, width: number): {
  kind: 'h' | 'v' | 'gap' | 'outer'; fromSide: Side; toSide: Side;
} {
  const acx = fromRect.x + fromRect.w / 2;
  const acy = fromRect.y + fromRect.h / 2;
  const bcx = toRect.x + toRect.w / 2;
  const bcy = toRect.y + toRect.h / 2;
  if (Math.abs(acy - bcy) < 24) {
    const right = bcx > acx;
    return { kind: 'h', fromSide: right ? 'right' : 'left', toSide: right ? 'left' : 'right' };
  }
  if (Math.abs(acx - bcx) < 24) {
    const down = bcy > acy;
    const gap = down ? toRect.y - (fromRect.y + fromRect.h) : fromRect.y - (toRect.y + toRect.h);
    if (gap < 76) return { kind: 'v', fromSide: down ? 'bottom' : 'top', toSide: down ? 'top' : 'bottom' };
    const outer: Side = acx < width / 2 ? 'left' : 'right';
    return { kind: 'outer', fromSide: outer, toSide: outer };
  }
  const fromLeft = acx < bcx;
  return { kind: 'gap', fromSide: fromLeft ? 'right' : 'left', toSide: fromLeft ? 'left' : 'right' };
}

function mobileLanePositions(start: number, end: number, count: number, margin: number): number[] {
  if (!count) return [];
  let a = start + margin;
  let b = end - margin;
  if (b <= a) { a = start; b = end; }
  if (count === 1) return [(a + b) / 2];
  return Array.from({ length: count }, (_, i) => a + (b - a) * (i / (count - 1)));
}

function prepareMobileEdges(edges: Edge[], rects: Record<string, Rect>, width: number): void {
  const ports: Record<string, Array<{ edge: Edge; end: 'from' | 'to'; other: Rect }>> = {};
  const addPort = (nodeId: string, side: Side, edge: Edge, end: 'from' | 'to', other: Rect) => {
    const key = `${nodeId}|${side}`;
    if (!ports[key]) ports[key] = [];
    ports[key].push({ edge, end, other });
  };
  for (const edge of edges) {
    const sides = mobileFlowSides(edge.fromRect, edge.toRect, width);
    edge.mKind = sides.kind;
    edge.mFromSide = sides.fromSide;
    edge.mToSide = sides.toSide;
    addPort(edge.flow.from, sides.fromSide, edge, 'from', edge.toRect);
    addPort(edge.flow.to, sides.toSide, edge, 'to', edge.fromRect);
  }
  for (const list of Object.values(ports)) {
    const horizontal = list[0]!.edge.mFromSide === 'left' || list[0]!.edge.mFromSide === 'right';
    list.sort((a, b) => {
      const ca = horizontal ? a.other.y + a.other.h / 2 : a.other.x + a.other.w / 2;
      const cb = horizontal ? b.other.y + b.other.h / 2 : b.other.x + b.other.w / 2;
      return ca !== cb ? ca - cb : a.edge.index - b.edge.index;
    });
    list.forEach((item, i) => {
      const offset = (i + 1) / (list.length + 1);
      if (item.end === 'from') item.edge.mFromOffset = offset;
      else item.edge.mToOffset = offset;
    });
  }

  const gapEdges: Edge[] = [];
  const leftEdges: Edge[] = [];
  const rightEdges: Edge[] = [];
  for (const edge of edges) {
    if (edge.mKind === 'gap') gapEdges.push(edge);
    else if (edge.mKind === 'outer') {
      if (edge.mFromSide === 'left') leftEdges.push(edge);
      else rightEdges.push(edge);
    }
  }

  const mid = width / 2;
  let leftLeft = width;
  let leftRight = 0;
  let rightLeft = width;
  let rightRight = 0;
  for (const r of Object.values(rects)) {
    if (r.x + r.w / 2 < mid) {
      leftLeft = Math.min(leftLeft, r.x);
      leftRight = Math.max(leftRight, r.x + r.w);
    } else {
      rightLeft = Math.min(rightLeft, r.x);
      rightRight = Math.max(rightRight, r.x + r.w);
    }
  }
  mobileLanePositions(leftRight, rightLeft, gapEdges.length, 5).forEach((x, i) => { gapEdges[i]!.mLaneX = x; });
  mobileLanePositions(0, leftLeft, leftEdges.length, 4).forEach((x, i) => { leftEdges[i]!.mLaneX = x; });
  mobileLanePositions(rightRight, width, rightEdges.length, 4).forEach((x, i) => { rightEdges[i]!.mLaneX = x; });

  for (const edge of edges) {
    const a = flowAnchor(edge.fromRect, [edge.mFromSide ?? 'right', edge.mFromOffset]);
    const b = flowAnchor(edge.toRect, [edge.mToSide ?? 'left', edge.mToOffset]);
    edge.points = (edge.mKind === 'gap' || edge.mKind === 'outer')
      ? [{ x: a.x, y: a.y }, { x: edge.mLaneX ?? 0, y: a.y }, { x: edge.mLaneX ?? 0, y: b.y }, { x: b.x, y: b.y }]
      : flowRoute(edge.mKind === 'h' || edge.mKind === 'v' ? { route: edge.mKind } : {}, a, b);
  }
}

function pathD(points: Point[]): string {
  if (!points.length) return '';
  let d = `M${round(points[0]!.x)} ${round(points[0]!.y)}`;
  for (let i = 1; i < points.length; i++) d += ` L${round(points[i]!.x)} ${round(points[i]!.y)}`;
  return d;
}

function pathLength(points: Point[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const dx = points[i]!.x - points[i - 1]!.x;
    const dy = points[i]!.y - points[i - 1]!.y;
    total += Math.sqrt(dx * dx + dy * dy);
  }
  return total;
}

function pointAt(points: Point[], t: number): Point {
  const lengths: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const dx = points[i]!.x - points[i - 1]!.x;
    const dy = points[i]!.y - points[i - 1]!.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    lengths.push(len);
    total += len;
  }
  if (!total) return points[0]!;
  let target = total * Math.max(0, Math.min(1, t));
  for (let i = 0; i < lengths.length; i++) {
    if (target <= lengths[i]! || i === lengths.length - 1) {
      const ratio = lengths[i] ? Math.min(1, target / lengths[i]!) : 0;
      return {
        x: points[i]!.x + (points[i + 1]!.x - points[i]!.x) * ratio,
        y: points[i]!.y + (points[i + 1]!.y - points[i]!.y) * ratio,
      };
    }
    target -= lengths[i]!;
  }
  return points[points.length - 1]!;
}

function labelCandidates(mobile: boolean): Array<{ dx: number; dy: number; dist: number; diagonal: number }> {
  const rangeX = 64;
  const rangeY = mobile ? 120 : 64;
  const list: Array<{ dx: number; dy: number; dist: number; diagonal: number }> = [];
  for (let dy = -rangeY; dy <= rangeY; dy += 8) {
    for (let dx = -rangeX; dx <= rangeX; dx += 8) {
      list.push({ dx, dy, dist: dx * dx + dy * dy, diagonal: dx !== 0 && dy !== 0 ? 1 : 0 });
    }
  }
  list.sort((a, b) => {
    if (a.dist !== b.dist) return a.dist - b.dist;
    if (a.diagonal !== b.diagonal) return a.diagonal - b.diagonal;
    if (Math.abs(a.dy) !== Math.abs(b.dy)) return Math.abs(b.dy) - Math.abs(a.dy);
    return a.dx - b.dx;
  });
  return list;
}

function boxOverlap(a: Rect, b: Rect, gap: number): boolean {
  return a.x < b.x + b.w + gap && a.x + a.w + gap > b.x && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y;
}

function findLabelPosition(
  item: LabelItem, width: number, height: number, nodeBoxes: Rect[], placed: Rect[], mobile: boolean,
): { x: number; y: number; box: Rect } | null {
  if (mobile) flowLabelOffsetsMobile ??= labelCandidates(true);
  else flowLabelOffsets ??= labelCandidates(false);
  const candidates = mobile ? flowLabelOffsetsMobile! : flowLabelOffsets!;
  const edgeGap = FLOW_LABEL_GAP.edge;
  const nodeGap = mobile ? 3 : FLOW_LABEL_GAP.node;
  const labelGap = mobile ? 3 : FLOW_LABEL_GAP.label;
  let best: { x: number; y: number; box: Rect } | null = null;
  let bestScore = Infinity;
  for (const c of candidates) {
    const x = item.x + c.dx;
    const y = item.y + c.dy;
    const box: Rect = { x: x + item.rectX, y: y + item.rectY, w: item.w, h: item.h };
    let score = 0;
    if (box.x < edgeGap || box.y < edgeGap || box.x + box.w > width - edgeGap || box.y + box.h > height - edgeGap) score += 1000;
    if (nodeBoxes.some((nb) => boxOverlap(box, nb, nodeGap))) score += 100;
    if (placed.some((pb) => boxOverlap(box, pb, labelGap))) score += 10;
    if (!score) return { x, y, box };
    if (score < bestScore) { bestScore = score; best = { x, y, box }; }
  }
  return best;
}

function clearEmitTimers(): void {
  for (const timer of emitTimers) {
    window.clearTimeout(timer);
    window.clearInterval(timer);
  }
  emitTimers.length = 0;
}

function triggerNodeEmit(nodeEl: HTMLElement): void {
  nodeEl.classList.remove('is-emitting');
  void nodeEl.offsetWidth;
  nodeEl.classList.add('is-emitting');
  const previous = emitCleanupTimers.get(nodeEl);
  if (previous) window.clearTimeout(previous);
  const cleanup = window.setTimeout(() => {
    nodeEl.classList.remove('is-emitting');
    emitCleanupTimers.delete(nodeEl);
  }, FLOW_EMIT_ANIM_MS);
  emitCleanupTimers.set(nodeEl, cleanup);
}

function scheduleNodeEmit(nodeEl: HTMLElement, durationSeconds: number, delaySeconds: number): void {
  if (REDUCED_MOTION_QUERY?.matches) return;
  const period = durationSeconds * 1000;
  if (!period || period <= 0) return;
  const phase = ((delaySeconds * 1000 % period) + period) % period;
  const wait = phase === 0 ? 0 : period - phase;
  const fire = () => triggerNodeEmit(nodeEl);
  const first = window.setTimeout(() => {
    fire();
    const interval = window.setInterval(fire, period);
    emitTimers.push(interval);
  }, wait);
  emitTimers.push(first);
}

function appendPulse(svg: SVGSVGElement, points: Point[], delay: number, nodeEl: HTMLElement | null): void {
  const total = pathLength(points);
  const dash = Math.min(FLOW_PULSE_DASH_MAX, Math.max(FLOW_PULSE_DASH_MIN, total * FLOW_PULSE_DASH_RATIO));
  const travel = total + dash;
  const speed = Math.min(FLOW_PULSE_MAX_SPEED, FLOW_PULSE_BASE_SPEED + total * FLOW_PULSE_LENGTH_GAIN);
  const durationSeconds = Number((travel / speed).toFixed(2));
  const delaySeconds = Number(delay.toFixed(2));
  const pulse = svgEl('path', { d: pathD(points), class: 'flow-link-pulse' });
  pulse.style.strokeDasharray = `${round(dash)} ${Math.max(1, round(total))}`;
  pulse.style.setProperty('--flow-dash-from', String(round(travel)));
  pulse.style.animationDuration = `${durationSeconds.toFixed(2)}s`;
  pulse.style.animationDelay = `-${delaySeconds.toFixed(2)}s`;
  svg.appendChild(pulse);
  if (nodeEl) scheduleNodeEmit(nodeEl, durationSeconds, delaySeconds);
}

function drawFlows(flow: FlowData, nodeEls: Record<string, HTMLElement>): void {
  const canvas = document.getElementById('flow-canvas');
  const svg = document.getElementById('flow-links') as SVGSVGElement | null;
  if (!canvas || !svg) return;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;

  clearEmitTimers();
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));

  const defs = svgEl('defs');
  const marker = svgEl('marker', {
    id: 'flow-arrow', viewBox: '0 0 10 10', refX: FLOW_ARROW.refX, refY: '5',
    markerWidth: FLOW_ARROW.size, markerHeight: FLOW_ARROW.size,
    orient: 'auto-start-reverse', markerUnits: 'userSpaceOnUse',
  });
  marker.appendChild(svgEl('path', { d: FLOW_ARROW.d, class: 'flow-arrow' }));
  defs.appendChild(marker);
  svg.appendChild(defs);

  const canvasRect = canvas.getBoundingClientRect();
  const rects: Record<string, Rect> = {};
  for (const node of flow.nodes) {
    const el = nodeEls[node.id];
    if (!el) continue;
    const r = el.getBoundingClientRect();
    rects[node.id] = { x: r.left - canvasRect.left, y: r.top - canvasRect.top, w: r.width, h: r.height };
  }

  const mobile = !!(MOBILE_QUERY && MOBILE_QUERY.matches);
  const edges: Edge[] = [];
  flow.flows.forEach((item, index) => {
    const fromRect = rects[item.from];
    const toRect = rects[item.to];
    if (!fromRect || !toRect) return;
    edges.push({ flow: item, index, fromRect, toRect, mFromOffset: 0.5, mToOffset: 0.5 });
  });
  if (mobile) prepareMobileEdges(edges, rects, width);

  const labels: Array<{ text: string; x: number; y: number }> = [];
  for (const edge of edges) {
    const item = edge.flow;
    const points = mobile
      ? edge.points ?? []
      : flowRoute(item, flowAnchor(edge.fromRect, item.fs), flowAnchor(edge.toRect, item.ts));
    if (!points.length) continue;
    const base = svgEl('path', { d: pathD(points), class: 'flow-link-base' });
    base.setAttribute('marker-end', 'url(#flow-arrow)');
    if (item.bidir) base.setAttribute('marker-start', 'url(#flow-arrow)');
    svg.appendChild(base);

    appendPulse(svg, points, (edge.index * 0.53) % 3.3, nodeEls[item.from] ?? null);
    if (item.bidir) {
      appendPulse(svg, [...points].reverse(), (edge.index * 0.53 + 1.65) % 3.3, nodeEls[item.to] ?? null);
    }

    if (item.label) {
      if (mobile) {
        const anchor = pointAt(points, 0.5);
        labels.push({ text: item.label, x: anchor.x, y: anchor.y });
      } else {
        const anchor = pointAt(points, typeof item.lt === 'number' ? item.lt : 0.5);
        labels.push({ text: item.label, x: anchor.x + (item.ldx ?? 0), y: anchor.y + (item.ldy ?? 0) });
      }
    }
  }

  const nodeBoxes = Object.values(rects);
  const boxCfg = mobile ? FLOW_LABEL_BOX_MOBILE : FLOW_LABEL_BOX;
  const labelItems: LabelItem[] = [];
  for (const item of labels) {
    const group = svgEl('g', { class: 'flow-label' });
    const text = svgEl('text', { 'text-anchor': 'middle', x: '0', y: '0' });
    text.textContent = item.text;
    group.appendChild(text);
    svg.appendChild(group);

    const bbox = text.getBBox();
    const rectX = bbox.x - boxCfg.px;
    const rectY = bbox.y - boxCfg.py;
    const w = bbox.width + boxCfg.px * 2;
    const h = bbox.height + boxCfg.py * 2;
    group.insertBefore(svgEl('rect', {
      x: String(round(rectX)), y: String(round(rectY)),
      width: String(round(w)), height: String(round(h)), rx: String(boxCfg.rx),
    }), text);
    labelItems.push({ x: item.x, y: item.y, rectX, rectY, w, h, group });
  }

  const placed: Rect[] = [];
  const ordered = mobile ? [...labelItems].sort((a, b) => b.w - a.w) : labelItems;
  for (const item of ordered) {
    const spot = findLabelPosition(item, width, height, nodeBoxes, placed, mobile);
    if (!spot) continue;
    item.group.setAttribute('transform', `translate(${round(spot.x)} ${round(spot.y)})`);
    placed.push(spot.box);
  }
}

const dataEl = document.querySelector<HTMLScriptElement>('[data-flow-data]');
const canvas = document.getElementById('flow-canvas');
if (dataEl && canvas) {
  let flow: FlowData | null = null;
  try { flow = JSON.parse(dataEl.textContent ?? '') as FlowData; } catch { flow = null; }
  if (flow) {
    const nodeEls: Record<string, HTMLElement> = {};
    for (const node of flow.nodes) {
      const el = document.querySelector<HTMLElement>(`.flow-node[data-node="${CSS.escape(node.id)}"]`);
      if (el) nodeEls[node.id] = el;
    }
    let frame = 0;
    const schedule = () => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => { frame = 0; drawFlows(flow!, nodeEls); });
    };
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(schedule).observe(canvas);
    window.addEventListener('resize', schedule);
    window.addEventListener('load', schedule);
    schedule();
  }
}
