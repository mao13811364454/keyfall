import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, it, expect, vi } from 'vitest';
import { DeviceGate, StageLayout, copy } from '../index';
import { mediaStub } from './fixtures';
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function resize(w: number, h: number) {
  vi.stubGlobal('innerWidth', w);
  vi.stubGlobal('innerHeight', h);
  act(() => window.dispatchEvent(new Event('resize')));
}
it.each([
  [767, 700, false, copy.keyboardGate],
  [767, 700, null, copy.keyboardGate],
  [900, 500, null, copy.heightGate],
  [900, 500, true, copy.heightGate],
  [900, 521, true, copy.heightGate],
  [767, 500, true, copy.keyboardGate],
] as const)('B7 checks %i × %i, coarse %s', (w, h, coarse, message) => {
  resize(w, h);
  if (coarse === null) vi.stubGlobal('matchMedia', undefined);
  else mediaStub({ '(pointer: coarse)': coarse });
  const active = vi.fn();
  const { container } = render(
    <DeviceGate onRequestPause={vi.fn()} onStageActiveChange={active}>
      <StageLayout>stage</StageLayout>
    </DeviceGate>,
  );
  expect(screen.getByText(message)).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
  expect(container.querySelector('[data-kf-stage]')).toBeNull();
  expect(active).toHaveBeenLastCalledWith(false);
});
it('B7 retains bypass only across the soft gate, pauses before unmount and activates after remount', () => {
  resize(900, 600);
  mediaStub({ '(pointer: coarse)': true });
  let paused = false,
    active = false,
    starts = 0;
  const drive = () => {
    if (active && !paused) starts++;
  };
  const onActive = vi.fn((v: boolean) => {
    active = v;
    if (v) expect(document.querySelector('[data-kf-stage]')).toBeTruthy();
  });
  const onPause = vi.fn(() => {
    expect(document.querySelector('[data-kf-stage]')).toBeTruthy();
    paused = true;
  });
  render(
    <DeviceGate onRequestPause={onPause} onStageActiveChange={onActive}>
      <StageLayout>stage</StageLayout>
    </DeviceGate>,
  );
  fireEvent.click(screen.getByText(copy.bypass));
  drive();
  expect(starts).toBe(1);
  resize(900, 521);
  expect(onPause).toHaveBeenCalledTimes(1);
  expect(screen.getByText(copy.heightGate)).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
  expect(document.querySelector('[data-kf-stage]')).toBeNull();
  drive();
  expect(starts).toBe(1);
  resize(900, 522);
  expect(active).toBe(true);
  expect(paused).toBe(true);
  resize(767, 700);
  expect(screen.getByText(copy.keyboardGate)).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
});
it('B7 handles a hybrid pointer and a live pointer change at the height threshold', () => {
  resize(900, 522);
  const change = mediaStub({ '(pointer: coarse)': true, '(any-pointer: fine)': true });
  render(
    <DeviceGate onRequestPause={vi.fn()} onStageActiveChange={vi.fn()}>
      <StageLayout>stage</StageLayout>
    </DeviceGate>,
  );
  expect(screen.getByText('stage')).toBeTruthy();
  act(() => change('(any-pointer: fine)', false));
  expect(screen.getByText(copy.bypass)).toBeTruthy();
  resize(1024, 522);
  expect(screen.getByText('stage')).toBeTruthy();
});
