// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
import { readDrawio } from '../data/drawio';

function xml(contents: string): Blob {
  return { size: contents.length, text: async () => contents } as Blob;
}

// jsdom's Blob does not stream. Supply the bytes to the real decompressor.
class StreamBlob {
  constructor(private readonly parts: Uint8Array[]) {}

  stream(): ReadableStream<Uint8Array> {
    return new ReadableStream({
      start: (controller) => {
        for (const part of this.parts) controller.enqueue(part);
        controller.close();
      },
    });
  }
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

  it('inflates a compressed page and preserves a non-ASCII label', async () => {
    // URL-encoded draw.io XML, compressed with raw DEFLATE and encoded as Base64.
    const compressed = 'VY/BDgIhDES/pveVmo0eFXVPXvwDEhohgbBBUPbvrVuM8dBk5k06UEAd25TN7K7JUgA8A+qcUhEVm6YQQA3eAp5AKcPD9km5UBO06ciESkJuoBEO+0eNIjgFNZo4Ax5Zm2p9+Sz1JyZKkUpeOOqVW6lcxI3iXt4WJ2Q3CHLk764IQ7Wyi7Sy6H//2t9Ra/Z38xs=';
    vi.stubGlobal('Blob', StreamBlob);
    try {
      const [page] = await readDrawio(xml(`<mxfile><diagram name="Compressed">${compressed}</diagram></mxfile>`));
      expect(page.name).toBe('Compressed');
      expect(page.nodes[0]).toMatchObject({ id: 'a', label: 'Résumé & audit', width: 80, height: 32, x: 4, y: 6 });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('places relative children by their parent dimensions and geometry offset', async () => {
    const graph = '<mxGraphModel><root>' +
      '<mxCell id="g" vertex="1" style="group"><mxGeometry x="100" y="200" width="300" height="90"/></mxCell>' +
      '<mxCell id="relative" parent="g" vertex="1"><mxGeometry x="1" y=".5" width="10" height="10" relative="1"><mxPoint x="-5" y="0" as="offset"/></mxGeometry></mxCell>' +
      '<mxCell id="absolute" parent="g" vertex="1"><mxGeometry x="5" y="10" width="10" height="10"><mxPoint x="12" y="18" as="offset"/></mxGeometry></mxCell>' +
      '</root></mxGraphModel>';
    const compressed = 'rZLfCoIwFMafZpeFbgh1beVV0CssPOpgNplH07dvcdSSaQR1Mdj3cf78ztmYiMsusbIqziYFzcSRidgag3Qruxi0ZjxQKRMHxnnujpMtWISOrJCsGnsNQ5A1TfV0hxoJmBLQ9i5qzAkCyupJ81HfVYoFeWL0ClB5gWTuyTtRaXcZCJdpLWiJqgWqU0kLN/w8xzrxjHcbebjhAu3oTRxeo4tRDmnqsolmbYZ0WZM0WVYDeguYYL/aibzWRjf4j53MYUP/Cdd3sjx+yOcVd7/P7+TrO1P4+29/AA==';
    vi.stubGlobal('Blob', StreamBlob);
    try {
      for (const payload of [graph, compressed]) {
        const [page] = await readDrawio(xml('<mxfile><diagram>' + payload + '</diagram></mxfile>'));
        expect(page.nodes.find((node) => node.id === 'relative')).toMatchObject({ x: 395, y: 245 });
        expect(page.nodes.find((node) => node.id === 'absolute')).toMatchObject({ x: 105, y: 210 });
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('refuses oversized diagrams before reading their content', async () => {
    const text = vi.fn(async () => '');
    await expect(readDrawio({ size: (4 << 20) + 1, text } as unknown as Blob)).rejects.toThrow('too large');
    expect(text).not.toHaveBeenCalled();
  });
});
