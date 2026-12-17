// @vitest-environment jsdom

import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ArtifactPreview } from '../components/ArtifactPreview';
import { FileChange } from '../components/Changes';
import { LiveDataSource } from '../data/LiveDataSource';
import { click, render, unmountAll } from './helpers';

const createURL = vi.fn((_blob: Blob) => 'blob:recorded-artifact');
const revokeURL = vi.fn();

beforeEach(() => {
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = createURL;
    static revokeObjectURL = revokeURL;
  });
});

afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('recorded media previews', () => {
  it.each([
    ['image.PNG', 'image/png', 'img'],
    ['recording.wav', 'audio/wav', 'audio'],
    ['demo.webm', 'video/webm', 'video'],
  ])('loads %s on demand, renders the matching player, and releases its URL', async (path, mime, player) => {
    const load = vi.fn(async (_path: string, _signal: AbortSignal) => new Blob(['media bytes']));
    const r = await render(<FileChange file={{ path, change: 'added' }} open loadArtifact={load} />);
    expect(load).not.toHaveBeenCalled();
    expect(r.container.querySelector(player)).toBeNull();

    await click(r.container.querySelector('.artifact-preview button'));
    expect(load).toHaveBeenCalledTimes(1);
    const [loadedPath, signal] = load.mock.calls[0];
    expect(loadedPath).toBe(path);
    expect(createURL.mock.calls[0][0].type).toBe(mime);
    expect(r.container.querySelector(player)?.getAttribute('src')).toBe('blob:recorded-artifact');

    await click(r.container.querySelector('.artifact-preview button'));
    expect(signal.aborted).toBe(true);
    expect(revokeURL).toHaveBeenCalledWith('blob:recorded-artifact');
    expect(r.container.querySelector(player)).toBeNull();
    r.unmount();
  });

  it.each([
    ['image.png', 'img'],
    ['recording.wav', 'audio'],
    ['demo.webm', 'video'],
  ])('reports a decode failure for %s and releases its URL on close', async (path, player) => {
    const load = vi.fn(async () => new Blob(['invalid media']));
    const r = await render(<ArtifactPreview path={path} load={load} />);
    const button = r.container.querySelector('button');
    await click(button);
    const media = r.container.querySelector(player)!;
    await act(async () => { media.dispatchEvent(new Event('error')); });
    expect(r.container.textContent).toContain('This browser could not preview this file.');
    expect(r.container.querySelector(player)).toBeNull();
    await click(button);
    expect(revokeURL).toHaveBeenCalledWith('blob:recorded-artifact');
    r.unmount();
  });

  it('discards an in-flight response when the preview closes', async () => {
    let finish!: (file: Blob) => void;
    const load = vi.fn((_path: string, _signal: AbortSignal) => new Promise<Blob>((resolve) => { finish = resolve; }));
    const r = await render(<ArtifactPreview path="logo.png" load={load} />);
    const button = r.container.querySelector('button');
    await click(button);
    await click(button);
    expect(load.mock.calls[0][1].aborted).toBe(true);
    await act(async () => finish(new Blob(['late response'])));
    expect(createURL).not.toHaveBeenCalled();
    expect(r.container.querySelector('img')).toBeNull();
    r.unmount();
  });

  it('shows a load error and leaves deleted or unsupported files without a preview', async () => {
    const load = vi.fn(async () => { throw new Error('Artifact is no longer available.'); });
    const r = await render(
      <>
        <FileChange file={{ path: 'report.svg', change: 'added' }} open loadArtifact={load} />
        <FileChange file={{ path: 'logo.png', change: 'deleted' }} open loadArtifact={load} />
        <FileChange file={{ path: 'photo.jpg', change: 'modified' }} open loadArtifact={load} />
      </>,
    );
    const buttons = r.container.querySelectorAll('.artifact-preview button');
    expect(buttons).toHaveLength(1);
    await click(buttons[0]);
    expect(r.container.textContent).toContain('Artifact is no longer available.');
    expect(createURL).not.toHaveBeenCalled();
    r.unmount();
  });

  it('requests the encoded turn, session and file using the live connection', async () => {
    const recorded = new Blob(['recorded bytes']);
    const response = new Response();
    vi.spyOn(response, 'blob').mockResolvedValue(recorded);
    const send = vi.fn(async (_url: string, _request: RequestInit) => response);
    vi.stubGlobal('fetch', send);
    const source = new LiveDataSource({ baseUrl: 'http://127.0.0.1:8787', token: 'test-key' });
    const signal = new AbortController().signal;
    const file = await source.getTurnArtifact('s/1', 'turn/2', 'images/a #b.png', signal);
    const [requestURL, options] = send.mock.calls[0];
    const url = new URL(requestURL);
    expect(url.pathname).toBe('/api/v0/turns/turn%2F2/artifact');
    expect(url.searchParams.get('session')).toBe('s/1');
    expect(url.searchParams.get('path')).toBe('images/a #b.png');
    expect(options.headers).toMatchObject({ Authorization: 'Bearer test-key' });
    expect(options.signal).toBe(signal);
    expect(file).toBe(recorded);
  });
});
