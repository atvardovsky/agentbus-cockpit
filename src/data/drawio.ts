const maxPageBytes = 4 << 20;
const maxCells = 3000;

export interface Point { x: number; y: number }
export interface DiagramNode extends Point {
  id: string;
  width: number;
  height: number;
  label: string;
  style: Map<string, string>;
}
export interface DiagramEdge {
  points: Point[];
  label: string;
  style: Map<string, string>;
}
export interface DiagramPage {
  name: string;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}

function documentOf(text: string): Element {
  if (/<\!DOCTYPE\s/i.test(text)) throw new Error('The diagram XML is not valid.');
  const tree = new DOMParser().parseFromString(text, 'application/xml');
  if (tree.querySelector('parsererror') || tree.doctype) throw new Error('The diagram XML is not valid.');
  return tree.documentElement;
}

async function inflatePage(text: string): Promise<Element> {
  const bytes = Uint8Array.from(atob(text.replace(/\s/g, '')), (char) => char.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let encoded = '';
  let size = 0;
  try {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      size += chunk.value.byteLength;
      if (size > maxPageBytes) throw new Error('This diagram page is too large to preview.');
      encoded += decoder.decode(chunk.value, { stream: true });
    }
  } finally {
    await reader.cancel();
  }
  return documentOf(decodeURIComponent(encoded + decoder.decode()));
}

const number = (el: Element, key: string) => {
  const value = Number(el.getAttribute(key));
  return Number.isFinite(value) ? Math.min(1e6, Math.max(-1e6, value)) : 0;
};
const point = (el: Element): Point => ({ x: number(el, 'x'), y: number(el, 'y') });
const mid = (node: DiagramNode): Point => ({ x: node.x + node.width / 2, y: node.y + node.height / 2 });
const child = (el: Element, tag: string) => Array.from(el.children).find((element) => element.tagName === tag);

function labelOf(cell: Element): string {
  return (cell.getAttribute('value') ?? cell.parentElement?.getAttribute('label') ?? '')
    .slice(0, 1000).replace(/<br\s*\/?\s*>|<\/(?:div|p)>/gi, '\n')
    .replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ');
}

function styleOf(cell: Element): Map<string, string> {
  const values = new Map<string, string>();
  for (const token of (cell.getAttribute('style') ?? '').split(';')) {
    const equals = token.indexOf('=');
    if (equals > 0) values.set(token.slice(0, equals), token.slice(equals + 1));
    else if (token) values.set(token, '1');
  }
  return values;
}

function edgeEnd(node: DiagramNode, toward: Point): Point {
  const center = mid(node);
  const dx = toward.x - center.x;
  const dy = toward.y - center.y;
  const scale = 1 / Math.max(Math.abs(dx) / Math.max(node.width / 2, 1), Math.abs(dy) / Math.max(node.height / 2, 1));
  return Number.isFinite(scale) ? { x: center.x + dx * scale, y: center.y + dy * scale } : center;
}

function readPage(name: string, model: Element): DiagramPage {
  const root = child(model, 'root');
  if (model.tagName !== 'mxGraphModel' || !root) throw new Error('This file has no draw.io graph.');
  const cells = Array.from(root.querySelectorAll('mxCell'));
  if (cells.length > maxCells) throw new Error('This diagram has too many shapes to preview.');
  const nodes = new Map<string, DiagramNode>();
  const placements = new Map<string, { parent: string; offset?: Point }>();
  for (const cell of cells) {
    if (cell.getAttribute('vertex') !== '1') continue;
    const geometry = child(cell, 'mxGeometry');
    const id = cell.getAttribute('id') ?? cell.parentElement?.getAttribute('id');
    if (!geometry || !id) continue;
    const node = { id, ...point(geometry), width: Math.max(0, number(geometry, 'width')),
      height: Math.max(0, number(geometry, 'height')), label: labelOf(cell), style: styleOf(cell) };
    nodes.set(id, node);
    const relative = geometry.getAttribute('relative') === '1';
    const offset = geometry.querySelector('mxPoint[as="offset"]');
    placements.set(id, {
      parent: cell.getAttribute('parent') ?? '',
      offset: relative ? (offset ? point(offset) : { x: 0, y: 0 }) : undefined,
    });
  }
  const positioned = new Set<string>();
  function position(node: DiagramNode, depth: number) {
    if (positioned.has(node.id) || depth >= 64) return;
    positioned.add(node.id);
    const placement = placements.get(node.id);
    const parent = nodes.get(placement?.parent ?? '');
    if (parent && parent !== node) {
      position(parent, depth + 1);
      if (placement?.offset) {
        node.x = node.x * parent.width + placement.offset.x;
        node.y = node.y * parent.height + placement.offset.y;
      }
      node.x += parent.x;
      node.y += parent.y;
    }
  }
  for (const node of nodes.values()) position(node, 0);

  const edges: DiagramEdge[] = [];
  for (const cell of cells) {
    if (cell.getAttribute('edge') !== '1') continue;
    const geometry = child(cell, 'mxGeometry');
    if (!geometry) continue;
    const source = nodes.get(cell.getAttribute('source') ?? '');
    const target = nodes.get(cell.getAttribute('target') ?? '');
    const startPoint = geometry.querySelector('mxPoint[as="sourcePoint"]');
    const endPoint = geometry.querySelector('mxPoint[as="targetPoint"]');
    const start = source ? mid(source) : startPoint && point(startPoint);
    const end = target ? mid(target) : endPoint && point(endPoint);
    if (!start || !end) continue;
    const bends = Array.from(geometry.querySelectorAll('Array[as="points"] > mxPoint'), point);
    edges.push({
      points: [source ? edgeEnd(source, bends[0] ?? end) : start, ...bends,
        target ? edgeEnd(target, bends.at(-1) ?? start) : end],
      label: labelOf(cell),
      style: styleOf(cell),
    });
  }
  return { name, nodes: [...nodes.values()], edges };
}

export async function readDrawio(file: Blob): Promise<DiagramPage[]> {
  if (file.size > maxPageBytes) throw new Error('This diagram file is too large to preview.');
  const root = documentOf(await file.text());
  if (root.tagName === 'mxGraphModel') return [readPage('Page 1', root)];
  const diagrams = Array.from(root.children).filter((page) => page.tagName === 'diagram');
  if (root.tagName !== 'mxfile' || !diagrams.length) throw new Error('This file has no draw.io pages.');
  if (diagrams.length > 30) throw new Error('This diagram file has too many pages to preview.');
  const pages: DiagramPage[] = [];
  for (const [i, diagram] of diagrams.entries()) {
    const model = child(diagram, 'mxGraphModel') ?? await inflatePage(diagram.textContent ?? '');
    pages.push(readPage(diagram.getAttribute('name') || `Page ${i + 1}`, model));
  }
  return pages;
}
