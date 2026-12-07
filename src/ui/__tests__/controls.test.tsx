import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  copy,
  KeyboardView,
  HomingPrompt,
  PauseOverlay,
  ResultSheet,
  LedgerPanel,
  TopBar,
  LiveStatus,
  StageLayout,
  type LedgerPanelProps,
  type ResultSheetProps,
} from '../index';
import type { GamePhase, ThemePreference, HeatmapLevel, LedgerHealth } from '../../contracts';
import { boards, health, ledger, result, topProps, mediaStub } from './fixtures';
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
function panelProps(): LedgerPanelProps {
  return {
    ...boards,
    health,
    ledger,
    phase: 'ready',
    open: true,
    onCloseLedger: vi.fn(),
    onResetProgress: vi.fn(),
    onDismissRecoveredNotice: vi.fn(),
    onSetTheme: vi.fn(),
    onSetOsMode: vi.fn(),
  };
}
function resultProps(): ResultSheetProps {
  return {
    ...boards,
    roundResult: result,
    health,
    onRestart: vi.fn(),
    onNext: vi.fn(),
    onOpenLedger: vi.fn(),
  };
}
const button = (name: string) => screen.getByRole('button', { name });
function mouse(el: HTMLElement) {
  el.focus();
  fireEvent.click(el, { detail: 1 });
  expect(document.activeElement).toBe(document.body);
}
function native(el: HTMLElement) {
  expect(el.tagName).toBe('BUTTON');
  expect(el.tabIndex).toBe(0);
  el.focus();
  expect(document.activeElement).toBe(el);
  for (const code of ['Enter', 'Space']) {
    expect(fireEvent.keyDown(el, { code, key: code === 'Space' ? ' ' : code })).toBe(true);
    expect(fireEvent.keyUp(el, { code, key: code === 'Space' ? ' ' : code })).toBe(true);
  }
  fireEvent.click(el, { detail: 0 });
}
it('E16/H25 synchronizes the two homing indicators and key press/release state', () => {
  const tree = (held: Set<'KeyF' | 'KeyJ'>) => (
    <StageLayout>
      <KeyboardView
        resolvedOs="mac"
        phase="ready"
        pool={['KeyF', 'KeyJ']}
        input={{ pressedCodes: held, heldHoming: held }}
      />
      <HomingPrompt heldHoming={held} />
    </StageLayout>
  );
  const { container, rerender } = render(tree(new Set()));
  expect(container.querySelector('[data-code]')!.closest('[aria-hidden="true"]')).toBeTruthy();
  expect(
    [...container.querySelectorAll<HTMLElement>('[data-homing-cue]')].map((el) => el.dataset.code),
  ).toEqual(['KeyF', 'KeyJ']);
  for (const [code, hint] of [
    ['KeyF', copy.needJ],
    ['KeyJ', copy.needF],
  ] as const) {
    rerender(tree(new Set([code])));
    expect(screen.getByText(hint)).toBeTruthy();
    expect(container.querySelector('[data-code="' + code + '"]')?.getAttribute('data-pressed')).toBe('true');
  }
  rerender(tree(new Set()));
  expect(container.querySelectorAll('[data-pressed="true"]')).toHaveLength(0);
  expect(container.querySelectorAll('.kf-home-keys [data-pressed="false"]')).toHaveLength(2);
});
it('E17/H26 provides a native abandon control and fallback scrim', () => {
  vi.stubGlobal('CSS', { supports: vi.fn(() => false) });
  const abort = vi.fn();
  const { container } = render(<PauseOverlay heldHoming={new Set()} onAbortRound={abort} />);
  expect(container.querySelector('.kf-scrim-fallback')).toBeTruthy();
  expect(screen.getByText(copy.paused)).toBeTruthy();
  native(button(copy.abort));
  expect(abort).toHaveBeenCalledTimes(1);
});
it('E18 selects badges, neutral decline, first round and terminal actions independently', () => {
  const p = resultProps();
  const { rerender, container } = render(<ResultSheet {...p} />);
  expect(screen.getByText(copy.firstNote)).toBeTruthy();
  expect(container.querySelector('.kf-badge')).toBeNull();
  for (const badge of ['mastered', 'perfect'] as const) {
    rerender(
      <ResultSheet
        {...p}
        roundResult={{
          ...result,
          badge,
          isFirstRound: false,
          firstRound: { kpm: 50, accuracy: 0.9, recordedAt: '2026-12-07', mode: 'stages', stageOrLevel: 3 },
        }}
      />,
    );
    expect(screen.getByText(copy.badges[badge])).toBeTruthy();
    expect(screen.getByText('↓8').className).toBe('kf-neutral');
  }
  mouse(button(copy.restart));
  expect(p.onRestart).toHaveBeenCalledTimes(1);
  mouse(button(copy.nextStage));
  rerender(<ResultSheet {...p} roundResult={{ ...result, mode: 'speed' }} />);
  mouse(button(copy.nextLevel));
  expect(p.onNext).toHaveBeenCalledTimes(2);
  for (const [mode, n] of [
    ['speed', 10],
    ['stages', 6],
  ] as const) {
    rerender(<ResultSheet {...p} roundResult={{ ...result, mode, stageOrLevel: n }} />);
    expect(screen.queryByText(copy.nextLevel)).toBeNull();
    expect(screen.queryByText(copy.nextStage)).toBeNull();
  }
});
it.each(['ready', 'playing', 'paused', 'finished'] as GamePhase[])(
  'F19/F20 all 16 selectors are unlocked during %s',
  (phase) => {
    const p = topProps();
    const { rerender } = render(<TopBar {...p} phase={phase} />);
    for (const [mode, label, count, callback] of [
      ['stages', copy.stage, 6, p.onSelectStage],
      ['speed', copy.level, 10, p.onSelectSpeedLevel],
    ] as const) {
      rerender(
        <TopBar
          {...p}
          phase={phase}
          ledger={{ ...ledger, preferences: { ...ledger.preferences, lastMode: mode } }}
        />,
      );
      const options = within(screen.getByRole('radiogroup', { name: label })).getAllByRole('radio');
      expect(options).toHaveLength(count);
      options.forEach((el, i) => {
        expect(el.hasAttribute('disabled') || el.hasAttribute('aria-disabled')).toBe(false);
        mouse(el);
        expect(callback).toHaveBeenNthCalledWith(i + 1, i + 1);
      });
    }
  },
);
it('F21 resolves system preference, changes immediately, unsubscribes and falls back to light', () => {
  const change = mediaStub({ '(prefers-color-scheme: dark)': true });
  const p = topProps();
  function Bar() {
    const [theme, set] = useState<ThemePreference>('system');
    return (
      <TopBar
        {...p}
        ledger={{ ...ledger, preferences: { ...ledger.preferences, theme } }}
        onSetTheme={(v) => {
          p.onSetTheme(v);
          set(v);
        }}
      />
    );
  }
  const { unmount } = render(<Bar />);
  expect(document.documentElement.dataset.theme).toBe('dark');
  act(() => change('(prefers-color-scheme: dark)', false));
  expect(document.documentElement.dataset.theme).toBe('light');
  mouse(button(copy.theme));
  expect(p.onSetTheme).toHaveBeenCalledWith('dark');
  expect(document.documentElement.dataset.theme).toBe('dark');
  mouse(button(copy.theme));
  expect(document.documentElement.dataset.theme).toBe('light');
  unmount();
  vi.stubGlobal('matchMedia', undefined);
  render(<Bar />);
  expect(document.documentElement.dataset.theme).toBe('light');
});
it('G22/H26 resets confirmation on cancel, Escape and close, then confirms once and expires notice', () => {
  vi.useFakeTimers();
  const p = panelProps();
  const { rerender } = render(<LedgerPanel {...p} />);
  mouse(button(copy.clear));
  mouse(button(copy.cancel));
  expect(screen.queryByText(copy.confirm)).toBeNull();
  mouse(button(copy.clear));
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByText(copy.confirm)).toBeNull();
  mouse(button(copy.clear));
  mouse(button(copy.close));
  expect(p.onCloseLedger).toHaveBeenCalledTimes(1);
  rerender(<LedgerPanel {...p} open={false} />);
  rerender(<LedgerPanel {...p} />);
  expect(screen.queryByText(copy.confirm)).toBeNull();
  expect(p.onResetProgress).not.toHaveBeenCalled();
  mouse(button(copy.clear));
  native(button(copy.confirm));
  expect(p.onResetProgress).toHaveBeenCalledTimes(1);
  expect(screen.getByText(copy.cleared)).toBeTruthy();
  act(() => vi.advanceTimersByTime(2000));
  expect(screen.queryByText(copy.cleared)).toBeNull();
});
it('consumes IME Escape in the ledger, cancelling confirmation before closing the panel', () => {
  const p = panelProps();
  function Panel() {
    const [open, setOpen] = useState(true);
    function close() {
      p.onCloseLedger();
      setOpen(false);
    }
    return <LedgerPanel {...p} open={open} onCloseLedger={close} />;
  }
  render(<Panel />);
  mouse(button(copy.clear));
  const onWindowKey = vi.fn();
  const escape = () => new KeyboardEvent('keydown', { code: 'Escape', key: 'Process', bubbles: true });
  window.addEventListener('keydown', onWindowKey);
  try {
    fireEvent(button(copy.confirm), escape());
    expect(screen.queryByText(copy.confirm)).toBeNull();
    expect(screen.getByRole('complementary')).toBeTruthy();
    expect(p.onCloseLedger).not.toHaveBeenCalled();
    expect(p.onResetProgress).not.toHaveBeenCalled();
    fireEvent(button(copy.clear), escape());
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(p.onCloseLedger).toHaveBeenCalledTimes(1);
    expect(p.onResetProgress).not.toHaveBeenCalled();
    expect(onWindowKey).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener('keydown', onWindowKey);
  }
});
it('G23 renders a distinct empty ledger, 26 named keys and 14 days ending today', () => {
  const p = panelProps();
  const { container, rerender } = render(<LedgerPanel {...p} />);
  expect(screen.getByText(copy.empty)).toBeTruthy();
  expect(screen.queryByText(copy.recovered)).toBeNull();
  expect(container.querySelectorAll('[role="img"][data-level="unseen"]')).toHaveLength(26);
  const days = container.querySelectorAll('[data-done="false"]');
  expect(days).toHaveLength(14);
  expect(days[13]!.getAttribute('data-today')).toBe('true');
  expect(days[13]!.getAttribute('aria-label')).toBe('12 月 7 日 未练习');
  const heatmap: Record<string, HeatmapLevel> = {
    KeyA: 'unseen',
    KeyS: 'weak',
    KeyD: 'learning',
    KeyF: 'mastered',
  };
  rerender(<LedgerPanel {...p} heatmap={heatmap} />);
  Object.entries(heatmap).forEach(([code, v]) =>
    expect(
      screen
        .getByRole('img', { name: code.slice(-1) + '：' + copy.heatLevels[v] })
        .getAttribute('data-level'),
    ).toBe(v),
  );
});
it.each([
  ['preferences only', { storage: 'ok', loadedFrom: 'stored', lastSaveOk: false }, null, true, false],
  ['unavailable', { storage: 'unavailable', loadedFrom: 'stored', lastSaveOk: true }, true, true, true],
  [
    'round then successful preferences',
    { storage: 'ok', loadedFrom: 'stored', lastSaveOk: true },
    false,
    false,
    true,
  ],
] as const)('G24 %s', (_name, h: LedgerHealth, saveOk, globalNotice, resultNotice) => {
  const { container } = render(
    <>
      <TopBar {...topProps()} health={h} />
      <LedgerPanel {...panelProps()} health={h} />
      {saveOk !== null && <ResultSheet {...resultProps()} health={h} roundResult={{ ...result, saveOk }} />}
    </>,
  );
  expect(!!container.querySelector('[data-kf-notice-dot]')).toBe(globalNotice);
  expect(!!within(screen.getByRole('complementary')).queryByText(copy.storage)).toBe(globalNotice);
  const sheet = container.querySelector('article');
  expect(!!sheet && !!within(sheet).queryByText(copy.storage)).toBe(resultNotice);
});
it.each(['dismiss', 'close', 'round'])('G24 recovered notice is one-time after %s', (how) => {
  const p = { ...panelProps(), health: { ...health, loadedFrom: 'recovered' as const } };
  const { rerender } = render(<LedgerPanel {...p} />);
  expect(screen.getByText(copy.recovered)).toBeTruthy();
  expect(screen.queryByText(copy.empty)).toBeNull();
  if (how === 'dismiss') mouse(within(screen.getByText(copy.recovered)).getByRole('button'));
  if (how === 'close') {
    rerender(<LedgerPanel {...p} open={false} />);
    rerender(<LedgerPanel {...p} />);
  }
  if (how === 'round') rerender(<LedgerPanel {...p} ledger={{ ...ledger, totalRounds: 1 }} />);
  expect(screen.queryByText(copy.recovered)).toBeNull();
  if (how !== 'round') expect(p.onDismissRecoveredNotice).toHaveBeenCalledTimes(1);
});
it('H25/H26 announces phase transitions and gives icon controls accessible names and native activation', () => {
  const p = topProps();
  const { container, rerender } = render(
    <>
      <TopBar {...p} />
      <LiveStatus phase="paused" />
    </>,
  );
  expect(screen.getByRole('status').textContent).toBe(copy.paused);
  container.querySelectorAll('.kf-icon').forEach((el) => expect(el.getAttribute('aria-label')).toBeTruthy());
  native(button(copy.ledger));
  expect(p.onOpenLedger).toHaveBeenCalledTimes(1);
  rerender(<LiveStatus phase="finished" result={result} />);
  expect(screen.getByRole('status').textContent).toBe('本局完成，准确率 95%');
});

it.each([[1, 0, '0ms'], [0, null, '—'], [1, 247, '247ms']] as const)(
  'E18 renders all six stats in reading order for %s hits at %s ms', (hits, avgReactionMs, time) => {
    const { container } = render(<ResultSheet {...resultProps()} roundResult={{ ...result, hits, avgReactionMs }} />);
    expect(Array.from(container.querySelectorAll('.kf-stats > span'), el => el.textContent)).toEqual([
      '命中 ' + hits, '错过 3', '误触 0', '最大连击 8', '平均反应 ' + time, '得分 600',
    ]);
  },
);
