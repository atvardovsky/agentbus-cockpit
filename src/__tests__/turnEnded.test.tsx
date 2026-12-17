// @vitest-environment jsdom
// The apply preview waits for the turn's job to end (#457). turn.completed is
// the model's end of reply, sent live and often many times per turn, before
// control holds the turn's changes; turn.ended says the job is over. While a
// turn has not ended, the preview and a whole-workspace apply answer 409 with
// an error saying the turn is not ready: that means "still coming".
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { ApplyPanel, TURN_FINISHING } from '../components/Changes';
import { LiveDataSource } from '../data/LiveDataSource';
import { turnNotReady } from '../data/turnNotReady';
import { ApplyPreview, ApplyState } from '../types';
import { click, ev, flush, liveReplay, render } from './helpers';

afterEach(() => vi.restoreAllMocks());

// The API's refusal while the workspace's turn job runs: 409, its words name
// "ready". The live source keeps the status on the error it throws.
const NOT_READY = 'the turn is not ready: its job has not ended';
const notReady = () => Object.assign(new Error(NOT_READY), { status: 409 });

const finished = [
  ev({ seq: 1, session: 'c1', kind: 'session.registered', agent: 'claude', folder: '/w' }),
  ev({ seq: 2, session: 'c1', kind: 'turn.started', turn: 'T1', exchange: 'x1', text: 'edit a.txt' }),
  ev({ seq: 3, session: 'c1', kind: 'model.requested', turn: 'T1', exchange: 'x1' }),
  ev({ seq: 4, session: 'c1', kind: 'model.responded', turn: 'T1', exchange: 'x1', status: 200, text: 'done' }),
  ev({ seq: 5, session: 'c1', kind: 'turn.completed', turn: 'T1', exchange: 'x1', outcome: 'finished' }),
];

const preview: ApplyPreview = {
  session: 'c1',
  isolated: true,
  unapplied: true,
  turn: 'T1',
  turns: ['T1'],
  count: 2,
  files: [
    { path: 'a.txt', change: 'modified', added: 1, removed: 1, diff: '--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-one\n+two\n' },
    { path: 'b.txt', change: 'added', added: 1, removed: 0, diff: '--- /dev/null\n+++ b/b.txt\n@@ -0,0 +1 @@\n+new\n' },
  ],
  conflicts: [],
};
const nothing: ApplyPreview = { session: 'c1', isolated: true, unapplied: false, count: 0, files: [], conflicts: [] };

const bar = (c: HTMLElement) => c.querySelector('#c-reply .apply-bar') as HTMLElement | null;
const button = (c: ParentNode, text: string) =>
  Array.from(c.querySelectorAll('button')).find((b) => b.textContent === text) as HTMLButtonElement | undefined;
const withWorkspace = <T extends { id: string }>(list: T[]) => list.map((s) => ({ ...s, workspace: `ws_${s.id}`, sandbox: true }));

async function open(extra: Parameters<typeof liveReplay>[1]) {
  const lr = liveReplay(finished, extra);
  const source: typeof lr.source = {
    ...lr.source,
    getSessions: async () => withWorkspace(await lr.source.getSessions!()),
    subscribe: (cb, snap, st) => lr.source.subscribe!(cb, (sessions, c) => snap?.(withWorkspace(sessions), c), st),
  };
  const r = await render(<App dataSource={source} />);
  await flush();
  await flush();
  return { ...lr, r };
}

describe('The preview is read on turn.ended', () => {
  it('turn.completed does not read it; turn.ended does', async () => {
    const getWorkspaceChanges = vi.fn(async () => preview);
    const { r, push } = await open({ getWorkspaceChanges });
    const reads = getWorkspaceChanges.mock.calls.length;
    await act(async () => push(ev({ seq: 6, session: 'c1', kind: 'turn.completed', turn: 'T1' })));
    await flush();
    expect(getWorkspaceChanges.mock.calls.length).toBe(reads);
    await act(async () => push(ev({ seq: 7, session: 'c1', kind: 'turn.ended', turn: 'T1' })));
    await flush();
    expect(getWorkspaceChanges.mock.calls.length).toBe(reads + 1);
    r.unmount();
  });

  it('#457: "N files changed, not applied" appears after turn.ended, with no refresh', async () => {
    // Control holds the turn's changes only once its job ends; before that the
    // preview is refused as not ready.
    let ended = false;
    const getWorkspaceChanges = vi.fn(async () => {
      if (!ended) throw notReady();
      return preview;
    });
    const { r, push } = await open({ getWorkspaceChanges });
    expect(bar(r.container)).toBeNull();
    // The model's replies end, several times, while the job still runs.
    await act(async () => push(ev({ seq: 6, session: 'c1', kind: 'turn.completed', turn: 'T1' })));
    await act(async () => push(ev({ seq: 7, session: 'c1', kind: 'turn.completed', turn: 'T1' })));
    await flush();
    expect(bar(r.container)).toBeNull();
    ended = true;
    await act(async () => push(ev({ seq: 8, session: 'c1', kind: 'turn.ended', turn: 'T1' })));
    await flush();
    expect(bar(r.container)!.querySelector('.ab-text')!.textContent).toBe('2 files changed, not applied');
    r.unmount();
  });
});

describe('A preview refused as not ready', () => {
  it('shows no error and keeps what was shown; the next turn.ended reads again', async () => {
    let answer: () => ApplyPreview = () => preview;
    const getWorkspaceChanges = vi.fn(async () => answer());
    const { r, push } = await open({ getWorkspaceChanges });
    expect(bar(r.container)).not.toBeNull();
    // Open the panel, then a turn's changes are recorded while its job runs.
    await click(bar(r.container)!.querySelector('.ab-review'));
    await flush();
    answer = () => {
      throw notReady();
    };
    await act(async () => push(ev({ seq: 6, session: 'c1', kind: 'turn.changed', turn: 'T1' })));
    await flush();
    const panel = r.container.querySelector('#right.apply-panel')!;
    expect(panel.querySelector('.form-error')).toBeNull();
    expect(panel.textContent).not.toContain(NOT_READY);
    expect(panel.textContent).not.toContain('Nothing to apply');
    // What was shown stays: the bar and the files.
    expect(bar(r.container)!.querySelector('.ab-text')!.textContent).toBe('2 files changed, not applied');
    expect(Array.from(panel.querySelectorAll('.ch-path code')).map((c) => c.textContent)).toEqual(['a.txt', 'b.txt']);
    // No timer reads again: only the turn's end does.
    const reads = getWorkspaceChanges.mock.calls.length;
    await flush();
    await flush();
    expect(getWorkspaceChanges.mock.calls.length).toBe(reads);
    answer = () => nothing;
    await act(async () => push(ev({ seq: 7, session: 'c1', kind: 'turn.ended', turn: 'T1' })));
    await flush();
    expect(getWorkspaceChanges.mock.calls.length).toBe(reads + 1);
    expect(bar(r.container)).toBeNull();
    r.unmount();
  });
});

describe('"Nothing to apply"', () => {
  it('shows only for a preview with unapplied false', async () => {
    // Unapplied, with no files listed yet: still coming, not nothing.
    const coming: ApplyPreview = { ...preview, count: 0, files: [] };
    const a = await render(<ApplyPanel preview={coming} apply={vi.fn()} />);
    expect(a.container.textContent).not.toContain('Nothing to apply');
    a.unmount();
    const b = await render(<ApplyPanel preview={nothing} apply={vi.fn()} />);
    expect(b.container.querySelector('.tab-sum')!.textContent).toContain('Nothing to apply');
    b.unmount();
  });
});

describe('An apply refused as not ready', () => {
  it('says the turn is still finishing, and Apply comes back at turn.ended', async () => {
    const apply = vi.fn(async (): Promise<ApplyState> => {
      throw notReady();
    });
    const r = await render(<ApplyPanel preview={preview} apply={apply} turnEnds={0} />);
    await click(button(r.container, 'Apply'));
    await flush();
    expect(apply).toHaveBeenCalledWith('T1');
    expect(r.container.querySelector('.ap-finishing')!.textContent).toBe(TURN_FINISHING);
    // The API's own words are not shown as an error.
    expect(r.container.textContent).not.toContain(NOT_READY);
    expect(button(r.container, 'Apply')!.disabled).toBe(true);
    // The same preview read again (a turn.changed) does not free it.
    await act(async () => r.root.render(<ApplyPanel preview={{ ...preview }} apply={apply} turnEnds={0} />));
    expect(button(r.container, 'Apply')!.disabled).toBe(true);
    // The turn's end does.
    await act(async () => r.root.render(<ApplyPanel preview={preview} apply={apply} turnEnds={1} />));
    expect(r.container.querySelector('.ap-finishing')).toBeNull();
    expect(button(r.container, 'Apply')!.disabled).toBe(false);
    r.unmount();
  });

  it('a turn.ended that comes while the refusal is on its way does not hold Apply', async () => {
    let refuse: (() => void) | null = null;
    const apply = vi.fn(
      () =>
        new Promise<ApplyState>((_, fail) => {
          refuse = () => fail(notReady());
        })
    );
    const r = await render(<ApplyPanel preview={preview} apply={apply} turnEnds={0} />);
    await click(button(r.container, 'Apply'));
    // The turn ends before the 409 reaches the panel.
    await act(async () => r.root.render(<ApplyPanel preview={preview} apply={apply} turnEnds={1} />));
    await act(async () => refuse!());
    await flush();
    expect(r.container.querySelector('.ap-finishing')).toBeNull();
    expect(button(r.container, 'Apply')!.disabled).toBe(false);
    r.unmount();
  });

  it('in the app, the turn.ended of the shown session brings Apply back', async () => {
    let refuse = true;
    const applyWorkspace = vi.fn(async (): Promise<ApplyState> => {
      if (refuse) throw notReady();
      return { state: 'applied' } as ApplyState;
    });
    const { r, push } = await open({ getWorkspaceChanges: vi.fn(async () => preview), applyWorkspace });
    await click(bar(r.container)!.querySelector('.ab-review'));
    await flush();
    const panel = () => r.container.querySelector('#right.apply-panel')!;
    await click(button(panel(), 'Apply'));
    await flush();
    expect(panel().textContent).toContain(TURN_FINISHING);
    expect(button(panel(), 'Apply')!.disabled).toBe(true);
    refuse = false;
    await act(async () => push(ev({ seq: 6, session: 'c1', kind: 'turn.ended', turn: 'T1' })));
    await flush();
    expect(panel().textContent).not.toContain(TURN_FINISHING);
    expect(button(panel(), 'Apply')!.disabled).toBe(false);
    r.unmount();
  });
});

describe('The live source', () => {
  it('keeps the 409 status on the preview and apply errors, so "not ready" is told apart', async () => {
    const answer = () =>
      new Response(JSON.stringify({ error: NOT_READY }), { status: 409, headers: { 'Content-Type': 'application/json' } });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => answer());
    const src = new LiveDataSource({ baseUrl: 'http://agentbus.test', token: 'tok' });
    const previewErr = await src.getWorkspaceChanges('ws_c1').catch((e) => e);
    expect(previewErr.message).toBe(NOT_READY);
    expect(turnNotReady(previewErr)).toBe(true);
    const applyErr = await src.applyWorkspace('ws_c1', 'T1').catch((e) => e);
    expect(turnNotReady(applyErr)).toBe(true);
    // Another 409 (an action in flight) is not "not ready".
    expect(turnNotReady(Object.assign(new Error('another apply is in flight'), { status: 409 }))).toBe(false);
    expect(turnNotReady(new Error(NOT_READY))).toBe(false);
  });
});
