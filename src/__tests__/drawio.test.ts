// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { readDrawio } from '../data/drawio';

function xml(contents: string): Blob {
  return { size: contents.length, text: async () => contents } as Blob;
}

describe('draw.io previews', () => {
  it('reads named pages and joins connected shapes at their boundaries', async () => {
    const graph = '<mxGraphModel><root>' +
      '<mxCell id="a" vertex="1" value="First &lt;b&gt;step&lt;/b&gt;"><mxGeometry x="0" y="0" width="100" height="40"/></mxCell>' +
      '<mxCell id="b" vertex="1" value="Next"><mxGeometry x="140" y="0" width="80" height="40"/></mxCell>' +
      '<mxCell id="c" edge="1" source="a" target="b"><mxGeometry/></mxCell>' +
      '</root></mxGraphModel>';
    const [page, next] = await readDrawio(xml(`<mxfile><diagram name="Flow">${graph}</diagram><diagram>${graph}</diagram></mxfile>`));
    expect(page.name).toBe('Flow');
    expect(next.name).toBe('Page 2');
    expect(page.nodes[0].label).toBe('First step');
    expect(page.edges[0].points).toEqual([{ x: 100, y: 20 }, { x: 140, y: 20 }]);
  });

  it('rejects invalid XML and external declarations', async () => {
    await expect(readDrawio(xml('<mxfile>'))).rejects.toThrow('XML');
    await expect(readDrawio(xml('<!DOCTYPE mxfile SYSTEM "https://example.test/shape"><mxfile/>'))).rejects.toThrow('XML');
  });
});
