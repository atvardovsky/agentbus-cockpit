import { useEffect, useRef, useState } from 'react';
import { DiagramNode, DiagramPage, Point, readDrawio } from '../data/drawio';
import { Button, Select } from './Controls';
import { Loading, Notice } from './Notice';

const padding = 22;
const colour = (input: string | undefined, fallback: string) => input && /^#[0-9a-f]{3,8}$/i.test(input) ? input : fallback;

const labelSize = (node: DiagramNode) => Math.min(36, Math.max(8, Number(node.style.get('fontSize')) || 12));
const labelRows = (node: DiagramNode) => Math.max(1, Math.floor(node.height / labelSize(node)));
const hasOverflow = (node: DiagramNode, lines: string[]) =>
  !!node.width && !!node.height && !node.style.has('group') && lines.length > labelRows(node);

function paint(canvas: HTMLCanvasElement, page: DiagramPage, zoom: number) {
  const points: Point[] = [
    ...page.nodes.flatMap((node) => [node, { x: node.x + node.width, y: node.y + node.height }]),
    ...page.edges.flatMap((edge) => edge.points),
  ];
  if (!points.length) return;
  const bounds = points.reduce((b, p) => ({
    left: Math.min(b.left, p.x), right: Math.max(b.right, p.x),
    top: Math.min(b.top, p.y), bottom: Math.max(b.bottom, p.y),
  }), { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity });
  const width = Math.max(80, bounds.right - bounds.left + padding * 2);
  const height = Math.max(60, bounds.bottom - bounds.top + padding * 2);
  const scale = Math.min(zoom, 4000 / width, 4000 / height);
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(scale, scale);
  ctx.translate(padding - bounds.left, padding - bounds.top);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (const edge of page.edges) {
    const start = edge.points[0];
    const end = edge.points[edge.points.length - 1];
    const before = edge.points[edge.points.length - 2];
    ctx.strokeStyle = ctx.fillStyle = colour(edge.style.get('strokeColor'), '#475569');
    ctx.setLineDash(edge.style.get('dashed') === '1' ? [5, 4] : []);
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    for (const p of edge.points.slice(1)) ctx.lineTo(p.x, p.y);
    ctx.stroke();
    if (edge.style.get('endArrow') !== 'none') {
      const direction = Math.atan2(end.y - before.y, end.x - before.x);
      ctx.beginPath();
      ctx.moveTo(end.x, end.y);
      for (const offset of [-0.46, 0.46]) {
        ctx.lineTo(end.x - Math.cos(direction + offset) * 9, end.y - Math.sin(direction + offset) * 9);
      }
      ctx.closePath();
      ctx.fill();
    }
    if (edge.label) {
      const p = edge.points[Math.floor((edge.points.length - 1) / 2)];
      const next = edge.points[Math.floor((edge.points.length - 1) / 2) + 1];
      ctx.font = '12px sans-serif';
      ctx.fillText(edge.label, (p.x + next.x) / 2, (p.y + next.y) / 2 - 9, 300);
    }
  }
  ctx.setLineDash([]);

  for (const node of page.nodes) {
    const { x, y, width: w, height: h, style } = node;
    if (!w || !h || style.has('group')) continue;
    const fill = style.get('fillColor');
    const stroke = style.get('strokeColor');
    ctx.beginPath();
    if (style.has('ellipse') || style.get('shape') === 'ellipse') {
      ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    } else if (style.has('rhombus') || style.get('shape') === 'rhombus') {
      ctx.moveTo(x + w / 2, y);
      ctx.lineTo(x + w, y + h / 2);
      ctx.lineTo(x + w / 2, y + h);
      ctx.lineTo(x, y + h / 2);
      ctx.closePath();
    } else if (style.get('rounded') === '1') {
      ctx.roundRect(x, y, w, h, Math.min(8, w / 2, h / 2));
    } else {
      ctx.rect(x, y, w, h);
    }
    if (!style.has('text') && fill !== 'none') {
      ctx.fillStyle = colour(fill, '#f1f5f9');
      ctx.fill();
    }
    if (!style.has('text') && stroke !== 'none') {
      ctx.strokeStyle = colour(stroke, '#64748b');
      ctx.stroke();
    }
    const fontSize = labelSize(node);
    ctx.font = `${fontSize}px sans-serif`;
    ctx.fillStyle = colour(style.get('fontColor'), '#0f172a');
    const label = node.label.split('\n');
    const lines = label.slice(0, labelRows(node));
    if (hasOverflow(node, label)) lines[lines.length - 1] += '…';
    lines.forEach((line, i) =>
      ctx.fillText(line, x + w / 2, y + h / 2 + (i - (lines.length - 1) / 2) * fontSize, Math.max(1, w - 8)),
    );
  }
}

export function DrawioPreview({ file }: { file: Blob }) {
  const [pages, setPages] = useState<DiagramPage[]>();
  const [error, setError] = useState<string>();
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(1);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let active = true;
    readDrawio(file).then(
      (result) => { if (active) setPages(result); },
      (error: unknown) => { if (active) setError(error instanceof Error ? error.message : 'The diagram could not be read.'); },
    );
    return () => { active = false; };
  }, [file]);
  const page = pages?.[index];
  useEffect(() => {
    if (page && canvas.current) paint(canvas.current, page, zoom);
  }, [page, zoom]);
  if (error) return <Notice kind="error">{error}</Notice>;
  if (!page || !pages) return <Loading />;
  const overflow = page.nodes
    .map((node) => ({ node, lines: node.label.split('\n') }))
    .filter(({ node, lines }) => hasOverflow(node, lines));
  return (
    <>
      <div className="artifact-diagram-controls">
        {pages.length > 1 && (
          <Select label="Page" value={String(index)} onChange={(value) => setIndex(Number(value))}
            options={pages.map((item, i) => ({ value: String(i), label: item.name }))} />
        )}
        <Button kind="quiet" small onClick={() => setZoom(Math.max(0.25, zoom / 1.25))} aria-label="Zoom out">−</Button>
        <Button kind="quiet" small onClick={() => setZoom(Math.min(4, zoom * 1.25))} aria-label="Zoom in">+</Button>
      </div>
      <div className="artifact-diagram">
        <canvas key={index} ref={canvas} role="img" aria-label={page.name} />
      </div>
      {overflow.length > 0 && (
        <details className="artifact-diagram-labels" key={index}>
          <summary>Show full labels for {overflow.length} {overflow.length === 1 ? 'shape' : 'shapes'}</summary>
          <ul>
            {overflow.map(({ node }) => <li key={node.id}>{node.label}</li>)}
          </ul>
        </details>
      )}
    </>
  );
}
