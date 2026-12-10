import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  copy,
  roundTitle,
  AboutModal,
  KeyboardView,
  HomingPrompt,
  PauseOverlay,
  PostureGuideModal,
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
import { CREATOR_CONFIG, type CreatorConfig } from '../../config/creator';
import { exportResultCardPng } from '../../share';
import { getRecentCheckIns } from '../../storage/checkIn';

// Keep the real exporter but let each test decide how the export settles.
vi.mock('../../share/resultCard', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../share/resultCard')>();
  return { ...actual, exportResultCardPng: vi.fn(actual.exportResultCardPng) };
});
const spiedExport = vi.mocked(exportResultCardPng);
beforeEach(() => {
  spiedExport.mockReset();
});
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

it('V1.2 TopBar renders finger guide toggle and posture help controls with aria state and callbacks', () => {
  const p = topProps();
  const { rerender } = render(<TopBar {...p} />);
  const guideToggle = button(copy.fingerGuide);
  const helpBtn = button(copy.postureGuide);
  expect(guideToggle.getAttribute('aria-pressed')).toBe('true');
  expect(guideToggle.getAttribute('title')).toBe(copy.fingerGuideOn);
  expect(helpBtn.getAttribute('aria-haspopup')).toBe('dialog');
  expect(helpBtn.getAttribute('title')).toBe(copy.postureGuide);

  mouse(guideToggle);
  expect(p.onToggleFingerGuide).toHaveBeenCalledTimes(1);
  native(helpBtn);
  expect(p.onOpenGuide).toHaveBeenCalledTimes(1);

  rerender(
    <TopBar
      {...p}
      ledger={{ ...ledger, preferences: { ...ledger.preferences, showFingerGuide: false } }}
    />,
  );
  expect(button(copy.fingerGuide).getAttribute('aria-pressed')).toBe('false');
  expect(button(copy.fingerGuide).getAttribute('title')).toBe(copy.fingerGuideOff);
});

it('V1.2 PostureGuideModal renders complete structure and phase-conditional F+J hint', () => {
  const onClose = vi.fn();
  const { rerender, container } = render(
    <PostureGuideModal open phase="ready" heldHoming={new Set()} onClose={onClose} />,
  );
  const dialog = screen.getByRole('dialog');
  expect(dialog.getAttribute('aria-modal')).toBe('true');
  expect(dialog.tabIndex).toBe(-1);
  expect(document.activeElement).toBe(dialog);
  expect(screen.getByText(copy.postureTitle)).toBeTruthy();
  expect(screen.getByText(copy.postureSubtitle)).toBeTruthy();
  expect(screen.getByRole('img', { name: copy.postureDiagramLabel })).toBeTruthy();
  for (const label of ['A', 'S', 'D', 'F', 'J', 'K', 'L', ';', copy.space]) {
    expect(within(dialog).getByText(label)).toBeTruthy();
  }
  for (const rule of copy.postureRules) {
    expect(screen.getByText(rule.title)).toBeTruthy();
    expect(screen.getByText(rule.body)).toBeTruthy();
  }
  expect(screen.getByText(copy.postureParentBadge)).toBeTruthy();
  expect(screen.getByText(copy.postureParentTip)).toBeTruthy();
  expect(screen.getByText(copy.postureReadyHint)).toBeTruthy();
  expect(button(copy.postureStart)).toBeTruthy();
  expect(button(copy.close)).toBeTruthy();

  rerender(<PostureGuideModal open phase="ready" heldHoming={new Set(['KeyF'])} onClose={onClose} />);
  expect(screen.getByText(copy.needJ)).toBeTruthy();
  rerender(<PostureGuideModal open phase="ready" heldHoming={new Set(['KeyJ'])} onClose={onClose} />);
  expect(screen.getByText(copy.needF)).toBeTruthy();

  for (const phase of ['paused', 'finished'] as const) {
    rerender(<PostureGuideModal open phase={phase} heldHoming={new Set()} onClose={onClose} />);
    expect(screen.queryByText(copy.postureReadyHint)).toBeNull();
  }

  vi.stubGlobal('CSS', { supports: vi.fn(() => false) });
  rerender(<PostureGuideModal open={false} phase="ready" heldHoming={new Set()} onClose={onClose} />);
  rerender(<PostureGuideModal open phase="ready" heldHoming={new Set()} onClose={onClose} />);
  expect(container.querySelector('.kf-scrim-fallback')).toBeTruthy();
});

it('V1.2 PostureGuideModal handles ordinary/IME Escape, keyboard activation focus return, and mouse close without leaving focus', () => {
  const onCloseSpy = vi.fn();
  function Harness() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <TopBar
          {...topProps()}
          onOpenGuide={() => setOpen((v) => !v)}
        />
        <PostureGuideModal
          open={open}
          phase="paused"
          heldHoming={new Set()}
          onClose={() => {
            onCloseSpy();
            setOpen(false);
          }}
        />
      </>
    );
  }
  const { container } = render(<Harness />);
  const helpBtn = button(copy.postureGuide);

  // 1. Open via keyboard, verify dialog focus and native button interaction, close via ordinary Escape
  helpBtn.focus();
  fireEvent.click(helpBtn, { detail: 0 });
  const dialog1 = screen.getByRole('dialog');
  expect(document.activeElement).toBe(dialog1);
  native(button(copy.postureStart));
  expect(onCloseSpy).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(helpBtn);

  // 2. Open via mouse click (blurred by KfButton), close via IME Escape -> focus returns to ? button and does not leak to window
  const windowKey = vi.fn();
  window.addEventListener('keydown', windowKey);
  try {
    helpBtn.focus();
    fireEvent.click(helpBtn, { detail: 1 });
    expect(document.activeElement).toBe(screen.getByRole('dialog'));
    fireEvent(
      screen.getByRole('dialog'),
      new KeyboardEvent('keydown', { code: 'Escape', key: 'Process', isComposing: true, bubbles: true }),
    );
    expect(onCloseSpy).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(helpBtn);
    expect(windowKey).not.toHaveBeenCalled();

    // 3. Ordinary Escape also closes and returns focus to ? button
    fireEvent.click(helpBtn, { detail: 0 });
    fireEvent(
      screen.getByRole('dialog'),
      new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }),
    );
    expect(onCloseSpy).toHaveBeenCalledTimes(3);
    expect(document.activeElement).toBe(helpBtn);

    // 4. Keyboard Enter on close button returns focus to ? button
    fireEvent.click(helpBtn, { detail: 0 });
    fireEvent.click(button(copy.close), { detail: 0 });
    expect(onCloseSpy).toHaveBeenCalledTimes(4);
    expect(document.activeElement).toBe(helpBtn);

    // 5. Mouse click on close button does NOT leave focus on ? button
    helpBtn.focus();
    fireEvent.click(helpBtn, { detail: 1 });
    mouse(button(copy.close));
    expect(onCloseSpy).toHaveBeenCalledTimes(5);
    expect(document.activeElement).not.toBe(helpBtn);

    // 6. Mouse pointerdown on overlay backdrop closes modal and does NOT leave focus on ? button
    helpBtn.focus();
    fireEvent.click(helpBtn, { detail: 1 });
    const scrim = container.querySelector('.kf-overlay')!;
    fireEvent.pointerDown(scrim);
    expect(onCloseSpy).toHaveBeenCalledTimes(6);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).not.toBe(helpBtn);
  } finally {
    window.removeEventListener('keydown', windowKey);
  }
});

it('V1.2 enforces strict mutual exclusion among PauseOverlay, ResultSheet, and PostureGuideModal', () => {
  function StageHarness({ phase }: { phase: 'paused' | 'finished' }) {
    const [guideOpen, setGuideOpen] = useState(false);
    return (
      <>
        <TopBar {...topProps()} phase={phase} onOpenGuide={() => setGuideOpen((v) => !v)} />
        <StageLayout unitPx={40}>
          {phase === 'paused' && !guideOpen && (
            <PauseOverlay heldHoming={new Set()} onAbortRound={vi.fn()} />
          )}
          {phase === 'finished' && !guideOpen && <ResultSheet {...resultProps()} />}
          <PostureGuideModal
            open={guideOpen}
            phase={phase}
            heldHoming={new Set()}
            onClose={() => setGuideOpen(false)}
          />
        </StageLayout>
      </>
    );
  }
  for (const phase of ['paused', 'finished'] as const) {
    const { container, unmount } = render(<StageHarness phase={phase} />);
    const stage = container.querySelector('[data-kf-stage]')!;
    expect(stage.querySelectorAll('.kf-overlay')).toHaveLength(1);
    expect(screen.queryByRole('dialog')).toBeNull();

    const guideBtn = button(copy.postureGuide);
    guideBtn.focus();
    fireEvent.click(guideBtn, { detail: 1 });
    expect(stage.querySelectorAll('.kf-overlay')).toHaveLength(1);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.queryByText(copy.paused)).toBeNull();
    expect(screen.queryByText(copy.restart)).toBeNull();

    mouse(button(copy.close));
    expect(stage.querySelectorAll('.kf-overlay')).toHaveLength(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText(phase === 'paused' ? copy.paused : copy.restart)).toBeTruthy();
    unmount();
  }
});

// ---------------------------------------------------------------------------
// V1.3 AboutModal
// ---------------------------------------------------------------------------
const aboutConfig = (patch: Partial<CreatorConfig> = {}): CreatorConfig => ({ ...CREATOR_CONFIG, ...patch });
const noReward = (): CreatorConfig =>
  aboutConfig({ reward: { ...CREATOR_CONFIG.reward, enabled: false } });
const sampleLinks = [
  { label: '公众号', href: 'https://example.com/a', description: '每周更新' },
  { label: '个人主页', href: 'https://example.com/b' },
  { label: 'AI 工具箱', href: 'https://example.com/c' },
  { label: '第四个', href: 'https://example.com/d' },
];
const keyDown = (key: string, init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key, code: key, ...init });

function AboutHarness({ config, onCloseSpy }: { config?: CreatorConfig; onCloseSpy: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" data-kf-about-trigger="true" onClick={() => setOpen((v) => !v)}>
        trigger
      </button>
      <AboutModal
        open={open}
        config={config}
        onClose={() => {
          onCloseSpy();
          setOpen(false);
        }}
      />
    </>
  );
}

it('V1.3 AboutModal renders the creator story, local QR code and GitHub link', () => {
  const { container } = render(<AboutModal open onClose={vi.fn()} />);
  const dialog = screen.getByRole('dialog');
  expect(dialog.getAttribute('aria-modal')).toBe('true');
  expect(dialog.getAttribute('aria-labelledby')).toBe('kf-about-title');
  expect(dialog.getAttribute('aria-describedby')).toBe('kf-about-story');
  expect(dialog.getAttribute('data-reward')).toBe('on');
  expect(dialog.tabIndex).toBe(-1);
  expect(document.activeElement).toBe(dialog);
  expect(screen.getByRole('heading', { name: CREATOR_CONFIG.aboutTitle }).id).toBe('kf-about-title');
  expect(within(dialog).getByText(CREATOR_CONFIG.authorSignature)).toBeTruthy();
  const story = container.querySelector('#kf-about-story')!;
  for (const line of CREATOR_CONFIG.story) expect(within(dialog).getByText(line)).toBeTruthy();
  expect(story.contains(within(dialog).getByText(CREATOR_CONFIG.story[2]))).toBe(true);
  expect(container.querySelector('.kf-about-note .kf-posture-badge')!.textContent).toBe(copy.aboutNoteBadge);
  const qr = screen.getByAltText(copy.aboutQrAlt) as HTMLImageElement;
  expect(qr.getAttribute('src')).toBe(CREATOR_CONFIG.reward.qrImage);
  expect(qr.closest('.kf-about-qr')).toBeTruthy();
  expect(qr.draggable).toBe(false);
  expect(within(dialog).getByText(CREATOR_CONFIG.reward.caption)).toBeTruthy();
  expect(within(dialog).getByText(CREATOR_CONFIG.reward.hint)).toBeTruthy();
  expect(within(dialog).getByText(copy.aboutPrivacy)).toBeTruthy();
  expect(button(copy.aboutBack).className).toContain('kf-primary');
  expect(button(copy.close)).toBeTruthy();
  const nav = within(dialog).getByRole('navigation', { name: copy.aboutLinks });
  const github = within(nav).getByRole('link', { name: 'GitHub 开源' });
  expect(within(nav).getAllByRole('link')).toEqual([github]);
  expect(github.className).toBe('kf-about-link');
  expect(github.getAttribute('href')).toBe('https://github.com/mao13811364454/keyfall');
  expect(github.getAttribute('target')).toBe('_blank');
  expect(github.getAttribute('rel')).toBe('noopener noreferrer');
  expect(github.getAttribute('title')).toBe('查看 KeyFall 开源代码与更新说明');
});
it('V1.3 AboutModal omits the link container when links are empty', () => {
  const { container } = render(<AboutModal open onClose={vi.fn()} config={aboutConfig({ links: [] })} />);
  expect(container.querySelector('nav')).toBeNull();
  expect(container.querySelector('.kf-about-links')).toBeNull();
});
it('V1.3 AboutModal renders at most three safe external links and omits nothing else', () => {
  const { container } = render(<AboutModal open onClose={vi.fn()} config={aboutConfig({ links: sampleLinks })} />);
  const nav = screen.getByRole('navigation', { name: copy.aboutLinks });
  const anchors = [...nav.querySelectorAll('a')];
  expect(anchors.map((a) => a.textContent)).toEqual(['公众号', '个人主页', 'AI 工具箱']);
  for (const a of anchors) {
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toBe('noopener noreferrer');
    expect(a.className).toBe('kf-about-link');
  }
  expect(anchors[0]!.getAttribute('href')).toBe('https://example.com/a');
  expect(anchors[0]!.getAttribute('title')).toBe('每周更新');
  expect(anchors[1]!.hasAttribute('title')).toBe(false);
  expect(container.querySelectorAll('.kf-about-link')).toHaveLength(3);
});
it('V1.3 AboutModal degrades to a single column without a reward or when the QR image fails, and recovers on a new image or reopen', () => {
  const { container, rerender } = render(<AboutModal open onClose={vi.fn()} config={noReward()} />);
  expect(screen.getByRole('dialog').getAttribute('data-reward')).toBe('off');
  expect(container.querySelector('.kf-about-reward')).toBeNull();
  expect(screen.queryByAltText(copy.aboutQrAlt)).toBeNull();
  expect(screen.getByText(CREATOR_CONFIG.story[0])).toBeTruthy();

  rerender(<AboutModal open onClose={vi.fn()} />);
  expect(screen.getByRole('dialog').getAttribute('data-reward')).toBe('on');
  fireEvent.error(screen.getByAltText(copy.aboutQrAlt));
  expect(screen.getByRole('dialog').getAttribute('data-reward')).toBe('off');
  expect(container.querySelector('.kf-about-reward')).toBeNull();
  expect(screen.queryByAltText(copy.aboutQrAlt)).toBeNull();

  const other = aboutConfig({ reward: { ...CREATOR_CONFIG.reward, qrImage: '/other-qr.png' } });
  rerender(<AboutModal open onClose={vi.fn()} config={other} />);
  expect(screen.getByRole('dialog').getAttribute('data-reward')).toBe('on');
  expect(screen.getByAltText(copy.aboutQrAlt).getAttribute('src')).toBe('/other-qr.png');

  fireEvent.error(screen.getByAltText(copy.aboutQrAlt));
  expect(screen.getByRole('dialog').getAttribute('data-reward')).toBe('off');
  rerender(<AboutModal open={false} onClose={vi.fn()} config={other} />);
  expect(screen.queryByRole('dialog')).toBeNull();
  rerender(<AboutModal open onClose={vi.fn()} config={other} />);
  expect(screen.getByRole('dialog').getAttribute('data-reward')).toBe('on');
  expect(screen.getByAltText(copy.aboutQrAlt)).toBeTruthy();
});
it('V1.3 AboutModal cycles Tab and Shift+Tab, and pulls escaped focus back inside', () => {
  render(<AboutModal open onClose={vi.fn()} config={aboutConfig({ links: sampleLinks.slice(0, 1) })} />);
  const dialog = screen.getByRole('dialog');
  const close = button(copy.close);
  const link = screen.getByRole('link', { name: '公众号' });
  const back = button(copy.aboutBack);
  expect(document.activeElement).toBe(dialog);
  const order = [close, link, back, close];
  for (const expected of order) {
    expect(keyDown('Tab')).toBe(false);
    expect(document.activeElement).toBe(expected);
  }
  keyDown('Tab', { shiftKey: true });
  expect(document.activeElement).toBe(back);
  keyDown('Tab', { shiftKey: true });
  expect(document.activeElement).toBe(link);
  close.focus();
  keyDown('Tab', { shiftKey: true });
  expect(document.activeElement).toBe(back);

  const outside = document.createElement('button');
  document.body.append(outside);
  try {
    act(() => outside.focus());
    expect(document.activeElement).toBe(close);
  } finally {
    outside.remove();
  }
});
it('V1.3 AboutModal closes on ordinary and IME Escape and returns focus to the footer trigger', () => {
  const onCloseSpy = vi.fn();
  render(<AboutHarness onCloseSpy={onCloseSpy} />);
  const trigger = button('trigger');
  const windowKey = vi.fn();
  window.addEventListener('keydown', windowKey);
  try {
    fireEvent.click(trigger, { detail: 0 });
    expect(document.activeElement).toBe(screen.getByRole('dialog'));
    fireEvent(
      screen.getByRole('dialog'),
      new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true, cancelable: true }),
    );
    expect(onCloseSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    fireEvent.click(trigger, { detail: 0 });
    const ime = new KeyboardEvent('keydown', {
      code: 'Escape',
      key: 'Process',
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });
    fireEvent(screen.getByRole('dialog'), ime);
    expect(ime.defaultPrevented).toBe(true);
    expect(onCloseSpy).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(windowKey).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener('keydown', windowKey);
  }
});
it('V1.3 AboutModal restores focus only for keyboard activation and leaves none after mouse or scrim close', () => {
  const onCloseSpy = vi.fn();
  const { container } = render(<AboutHarness onCloseSpy={onCloseSpy} />);
  const trigger = button('trigger');
  const open = (detail: number) => {
    trigger.focus();
    fireEvent.click(trigger, { detail });
    expect(screen.getByRole('dialog')).toBeTruthy();
  };

  open(0);
  fireEvent.click(button(copy.close), { detail: 0 });
  expect(onCloseSpy).toHaveBeenCalledTimes(1);
  expect(document.activeElement).toBe(trigger);

  open(0);
  native(button(copy.aboutBack));
  expect(onCloseSpy).toHaveBeenCalledTimes(2);
  expect(document.activeElement).toBe(trigger);

  open(1);
  mouse(button(copy.close));
  expect(onCloseSpy).toHaveBeenCalledTimes(3);
  expect(document.activeElement).not.toBe(trigger);

  open(1);
  mouse(button(copy.aboutBack));
  expect(onCloseSpy).toHaveBeenCalledTimes(4);
  expect(document.activeElement).not.toBe(trigger);

  open(1);
  fireEvent.pointerDown(container.querySelector('.kf-overlay')!);
  expect(onCloseSpy).toHaveBeenCalledTimes(5);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).not.toBe(trigger);
});
it('V1.3 AboutModal skips focus restoration when the footer trigger is not mounted', () => {
  const onClose = vi.fn();
  render(<AboutModal open onClose={onClose} />);
  expect(() => keyDown('Escape')).not.toThrow();
  expect(onClose).toHaveBeenCalledTimes(1);
});
it('V1.3 keeps a single stage overlay when About replaces the pause card or result sheet', () => {
  function StageHarness({ phase }: { phase: 'paused' | 'finished' }) {
    const [aboutOpen, setAboutOpen] = useState(false);
    return (
      <StageLayout unitPx={40}>
        {phase === 'paused' && !aboutOpen && <PauseOverlay heldHoming={new Set()} onAbortRound={vi.fn()} />}
        {phase === 'finished' && !aboutOpen && <ResultSheet {...resultProps()} />}
        <AboutModal open={aboutOpen} onClose={() => setAboutOpen(false)} />
        <button type="button" data-kf-about-trigger="true" onClick={() => setAboutOpen((v) => !v)}>
          trigger
        </button>
      </StageLayout>
    );
  }
  for (const phase of ['paused', 'finished'] as const) {
    const { container, unmount } = render(<StageHarness phase={phase} />);
    const stage = container.querySelector('[data-kf-stage]')!;
    expect(stage.querySelectorAll('.kf-overlay')).toHaveLength(1);
    fireEvent.click(button('trigger'), { detail: 1 });
    expect(stage.querySelectorAll('.kf-overlay')).toHaveLength(1);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.queryByText(phase === 'paused' ? copy.paused : copy.restart)).toBeNull();
    mouse(button(copy.close));
    expect(stage.querySelectorAll('.kf-overlay')).toHaveLength(1);
    expect(screen.getByText(phase === 'paused' ? copy.paused : copy.restart)).toBeTruthy();
    unmount();
  }
});

// ---------------------------------------------------------------------------
// V1.3 ResultSheet: share card
// ---------------------------------------------------------------------------
function exportGate() {
  let settle!: (value: Awaited<ReturnType<typeof exportResultCardPng>>) => void;
  const promise = new Promise<Awaited<ReturnType<typeof exportResultCardPng>>>((resolve) => {
    settle = resolve;
  });
  return { promise, settle };
}
const exported = { ok: true, filename: 'keyfall-stage-1-2026-12-10.png' } as const;
const failedExport = { ok: false, filename: 'keyfall-stage-1-2026-12-10.png', reason: 'canvas_unsupported' } as const;
const saveButton = () => screen.getByRole('button', { name: copy.saveCard });
const shareStatus = (container: HTMLElement) => container.querySelector('.kf-share-status')!;
const fakeTimeouts = { toFake: ['setTimeout', 'clearTimeout'] as ('setTimeout' | 'clearTimeout')[] };

it('V1.3 ResultSheet orders four actions and keeps a persistent empty polite status in the footer', () => {
  const p = resultProps();
  const { container, rerender } = render(<ResultSheet {...p} />);
  const labels = () => [...container.querySelectorAll('.kf-actions button')].map((el) => el.textContent);
  expect(labels()).toEqual([copy.restart, copy.nextStage, copy.saveCard, copy.allRecords]);
  expect(saveButton().className).toBe('kf-share');
  expect(saveButton().querySelector('svg')).toBeTruthy();
  const foot = container.querySelector('.kf-sheet-foot')!;
  expect(within(foot as HTMLElement).getByText(copy.restartHint)).toBeTruthy();
  const status = shareStatus(container);
  expect(status.getAttribute('role')).toBe('status');
  expect(status.getAttribute('aria-live')).toBe('polite');
  expect(status.textContent).toBe('');
  rerender(<ResultSheet {...p} roundResult={{ ...result, stageOrLevel: 6 }} />);
  expect(labels()).toEqual([copy.restart, copy.saveCard, copy.allRecords]);
  mouse(button(copy.allRecords));
  expect(p.onOpenLedger).toHaveBeenCalledTimes(1);
});
it('V1.3 ResultSheet exports the card with ordered achievements and the resolved theme, guards double clicks, then clears success after 3000ms', async () => {
  vi.useFakeTimers(fakeTimeouts);
  const gate = exportGate();
  spiedExport.mockImplementationOnce(() => gate.promise);
  const checkIns = getRecentCheckIns(['2026-12-06', '2026-12-07'], '2026-12-07');
  const { container } = render(
    <ResultSheet
      {...resultProps()}
      checkIns={checkIns}
      resolvedTheme="dark"
      roundResult={{ ...result, badge: 'perfect', mode: 'speed', stageOrLevel: 3 }}
    />,
  );
  act(() => {
    fireEvent.click(saveButton(), { detail: 1 });
  });
  const busy = button(copy.savingCard) as HTMLButtonElement;
  expect(busy.disabled).toBe(true);
  expect(busy.getAttribute('aria-busy')).toBe('true');
  fireEvent.click(busy, { detail: 1 });
  expect(spiedExport).toHaveBeenCalledTimes(1);
  const [data, palette] = spiedExport.mock.calls[0]!;
  expect(palette.theme).toBe('dark');
  expect(data.achievements).toEqual([copy.badges.perfect, copy.cardFirstRound, copy.cardCheckIn(2)]);
  expect(data.checkInDays).toBe(2);
  expect(data.modeLabel).toBe(copy.speed);
  expect(data.roundTitle).toBe(roundTitle('speed', 3));
  expect(data.dateStr).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(data.score).toBe(result.score);
  expect(shareStatus(container).textContent).toBe('');

  await act(async () => gate.settle(exported));
  expect((saveButton() as HTMLButtonElement).disabled).toBe(false);
  expect(saveButton().getAttribute('aria-busy')).toBeNull();
  expect(shareStatus(container).textContent).toBe(copy.savedCard);
  act(() => {
    vi.advanceTimersByTime(2999);
  });
  expect(shareStatus(container).textContent).toBe(copy.savedCard);
  act(() => {
    vi.advanceTimersByTime(1);
  });
  expect(shareStatus(container).textContent).toBe('');
});
it('V1.3 ResultSheet omits empty achievements and falls back to the document theme', async () => {
  spiedExport.mockResolvedValue(exported);
  document.documentElement.dataset.theme = 'dark';
  try {
    render(
      <ResultSheet
        {...resultProps()}
        roundResult={{
          ...result,
          isFirstRound: false,
          firstRound: { kpm: 40, accuracy: 0.9, recordedAt: '2026-12-01', mode: 'stages', stageOrLevel: 1 },
        }}
      />,
    );
    await act(async () => {
      fireEvent.click(saveButton(), { detail: 1 });
    });
    const [data, palette] = spiedExport.mock.calls[0]!;
    expect(data.achievements).toEqual([]);
    expect(data.firstRoundKpmDelta).toBe(result.kpm - 40);
    expect(data.modeLabel).toBe(copy.stages);
    expect(palette.theme).toBe('dark');
  } finally {
    delete document.documentElement.dataset.theme;
  }
});
it('V1.3 ResultSheet keeps the failure message until the next click, including a rejected export', async () => {
  const { container } = render(<ResultSheet {...resultProps()} />);
  spiedExport.mockResolvedValueOnce(failedExport);
  await act(async () => {
    fireEvent.click(saveButton(), { detail: 1 });
  });
  expect(shareStatus(container).textContent).toBe(copy.saveCardFailed);
  expect((saveButton() as HTMLButtonElement).disabled).toBe(false);

  const gate = exportGate();
  spiedExport.mockImplementationOnce(() => gate.promise);
  act(() => {
    fireEvent.click(saveButton(), { detail: 1 });
  });
  expect(shareStatus(container).textContent).toBe('');
  await act(async () => gate.settle(exported));
  expect(shareStatus(container).textContent).toBe(copy.savedCard);

  spiedExport.mockRejectedValueOnce(new Error('boom'));
  await act(async () => {
    fireEvent.click(saveButton(), { detail: 1 });
  });
  expect(shareStatus(container).textContent).toBe(copy.saveCardFailed);
  expect(spiedExport).toHaveBeenCalledTimes(3);
});
it.each([
  ['scrolls a status that falls below the card body into view once', 420, 1],
  ['does not scroll a status that is fully visible', 390, 0],
] as const)('V1.3 ResultSheet %s', async (_name, statusBottom, expectedCalls) => {
  const scrollIntoView = vi.fn();
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { value: scrollIntoView, configurable: true });
  const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 0, width: 0, height: bottom - top }) as DOMRect;
  const bounds = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return this.classList.contains('kf-share-status') ? rect(statusBottom - 20, statusBottom) : rect(0, 400);
  });
  try {
    spiedExport.mockResolvedValueOnce(exported);
    render(<ResultSheet {...resultProps()} />);
    await act(async () => {
      fireEvent.click(saveButton(), { detail: 1 });
    });
    expect(scrollIntoView).toHaveBeenCalledTimes(expectedCalls);
    if (expectedCalls) expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
  } finally {
    bounds.mockRestore();
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  }
});
