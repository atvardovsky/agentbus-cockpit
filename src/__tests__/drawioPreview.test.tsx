// @vitest-environment jsdom

import { afterEach, expect, it, vi } from 'vitest';
import databaseSchema from '../../testdata/wildberries-database-schema.drawio?raw';
import { DrawioPreview } from '../components/DrawioPreview';
import { render, unmountAll, until } from './helpers';

afterEach(() => {
  unmountAll();
  vi.restoreAllMocks();
});

// Fixture from https://github.com/atvardovsky/WildberriesTest/blob/fe10eeb6/docs/diagrams/database-schema.drawio.
it('exposes the index labels that do not fit in the database schema shapes', async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const file = { size: databaseSchema.length, text: async () => databaseSchema } as Blob;
  const r = await render(<DrawioPreview file={file} />);
  const labels = () => r.container.querySelector('.artifact-diagram-labels');
  await until(() => !!labels(), 'full labels');
  expect(labels()?.querySelector('summary')?.textContent).toBe('Show full labels for 2 shapes');
  const full = Array.from(labels()!.querySelectorAll('li'), (label) => label.textContent);
  expect(full[0]).toContain('IX endpoint_key + available_at');
  expect(full[1]).toContain('IX seller_id + endpoint_key + occurred_at');
  expect(full[1]).toContain('IX status + occurred_at');
});
