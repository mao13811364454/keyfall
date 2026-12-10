import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import { DeviceGate, StageLayout, copy } from '../index';
import { copyCurrentUrl } from '../../share';
import { CREATOR_CONFIG } from '../../config/creator';
import { mediaStub } from './fixtures';

// Keep the real implementation, but record the options DeviceGate hands to it.
vi.mock('../../share/clipboard', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../share/clipboard')>();
  return { ...actual, copyCurrentUrl: vi.fn(actual.copyCurrentUrl) };
});

const spiedCopy = vi.mocked(copyCurrentUrl);
const fakeTimeouts = { toFake: ['setTimeout', 'clearTimeout'] as const };

beforeEach(() => {
  spiedCopy.mockClear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, 'clipboard');
  Reflect.deleteProperty(document, 'execCommand');
});
function resize(w: number, h: number) {
  vi.stubGlobal('innerWidth', w);
  vi.stubGlobal('innerHeight', h);
  act(() => window.dispatchEvent(new Event('resize')));
}
function setClipboard(writeText?: (value: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', {
    value: writeText ? { writeText } : undefined,
    configurable: true,
  });
}
function setExecCommand(result: boolean) {
  const spy = vi.fn((_command: string) => result);
  Object.defineProperty(document, 'execCommand', { value: spy, configurable: true });
  return spy;
}
function renderGate() {
  return render(
    <DeviceGate onRequestPause={vi.fn()} onStageActiveChange={vi.fn()}>
      <StageLayout>stage</StageLayout>
    </DeviceGate>,
  );
}
const copyButton = () => screen.getByRole('button', { name: copy.copyUrl });
const statusText = () => screen.getByRole('status').textContent;
function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
async function flush() {
  await act(async () => {
    await new Promise((done) => setTimeout(done, 0));
  });
}
function textareaCreations(spy: { mock: { calls: unknown[][] } }) {
  return spy.mock.calls.filter(([tag]) => tag === 'textarea').length;
}

it.each([
  [767, 700, false, copy.keyboardGate, 'width'],
  [767, 700, null, copy.keyboardGate, 'width'],
  [900, 500, null, copy.heightGate, 'height'],
  [900, 500, true, copy.heightGate, 'height'],
  [900, 521, true, copy.heightGate, 'height'],
  [767, 500, true, copy.keyboardGate, 'width'],
] as const)('B7 checks %i × %i, coarse %s', (w, h, coarse, message, reason) => {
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
  expect(screen.queryByText(copy.bypass)).toBeNull();
  if (reason === 'height') expect(screen.queryByRole('button')).toBeNull();
  else expect(screen.getAllByRole('button').map((el) => el.textContent)).toEqual([copy.copyUrl]);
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
  expect(screen.queryByText(copy.bypass)).toBeNull();
  expect(copyButton()).toBeTruthy();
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

it.each([
  [375, 812, false],
  [767, 700, false],
  [767, 500, true],
] as const)('V1.3 width gate %i × %i shows copy, status and signature without bypass', (w, h, coarse) => {
  resize(w, h);
  mediaStub({ '(pointer: coarse)': coarse });
  renderGate();
  expect(copyButton().className).toContain('kf-primary');
  expect(screen.queryByText(copy.bypass)).toBeNull();
  const status = screen.getByRole('status');
  expect(status.getAttribute('aria-live')).toBe('polite');
  expect(status.textContent).toBe('');
  expect(screen.getByText(CREATOR_CONFIG.authorSignature).className).toBe('kf-gate-signature');
});
it('V1.3 pointer gate at 900 × 522 keeps bypass beside copy, status and signature', () => {
  resize(900, 522);
  mediaStub({ '(pointer: coarse)': true });
  renderGate();
  expect(screen.getAllByRole('button').map((el) => el.textContent)).toEqual([copy.copyUrl, copy.bypass]);
  expect(screen.getByRole('status')).toBeTruthy();
  expect(screen.getByText(CREATOR_CONFIG.authorSignature)).toBeTruthy();
  fireEvent.click(screen.getByText(copy.bypass));
  expect(screen.getByText('stage')).toBeTruthy();
});
it.each([
  [900, 521],
  [900, 500],
] as const)('V1.3 height gate %i × %i renders no copy, bypass, status or signature', (w, h) => {
  resize(w, h);
  mediaStub({ '(pointer: coarse)': true });
  renderGate();
  expect(screen.getByText(copy.heightGate)).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.queryByText(CREATOR_CONFIG.authorSignature)).toBeNull();
});

it('V1.3 copies the full URL, shows busy then success feedback and clears it after 4000ms', async () => {
  vi.useFakeTimers({ toFake: [...fakeTimeouts.toFake] });
  resize(375, 812);
  mediaStub({ '(pointer: coarse)': true });
  const write = deferred();
  const writeText = vi.fn(() => write.promise);
  setClipboard(writeText);
  renderGate();
  act(() => {
    fireEvent.click(copyButton());
  });
  const busy = screen.getByRole('button', { name: copy.copyingUrl }) as HTMLButtonElement;
  expect(busy.disabled).toBe(true);
  expect(busy.getAttribute('aria-busy')).toBe('true');
  expect(writeText).toHaveBeenCalledWith(window.location.href);
  await act(async () => write.resolve());
  expect(statusText()).toBe(copy.copiedUrl);
  expect((copyButton() as HTMLButtonElement).disabled).toBe(false);
  act(() => {
    vi.advanceTimersByTime(3999);
  });
  expect(statusText()).toBe(copy.copiedUrl);
  act(() => {
    vi.advanceTimersByTime(1);
  });
  expect(statusText()).toBe('');
});
it('V1.3 falls back to a selected read-only URL field when copying fails', async () => {
  resize(375, 812);
  mediaStub({ '(pointer: coarse)': true });
  setClipboard(vi.fn(() => Promise.reject(new Error('denied'))));
  const exec = setExecCommand(false);
  renderGate();
  await act(async () => {
    fireEvent.click(copyButton());
  });
  expect(exec).toHaveBeenCalledWith('copy');
  const field = screen.getByLabelText(copy.urlField) as HTMLInputElement;
  expect(field.className).toBe('kf-gate-url');
  expect(field.readOnly).toBe(true);
  expect(field.value).toBe(window.location.href);
  expect(document.activeElement).toBe(field);
  expect(field.selectionStart).toBe(0);
  expect(field.selectionEnd).toBe(field.value.length);
  expect(screen.getByText(copy.copyManual)).toBeTruthy();
  expect(screen.queryByText(copy.copiedUrl)).toBeNull();
  // Re-selecting on click and focus keeps the whole URL selected.
  field.setSelectionRange(2, 4);
  fireEvent.click(field);
  expect([field.selectionStart, field.selectionEnd]).toEqual([0, field.value.length]);
  field.setSelectionRange(2, 4);
  fireEvent.focus(field);
  expect([field.selectionStart, field.selectionEnd]).toEqual([0, field.value.length]);
});
it('V1.3 shows only the browser-menu hint when the URL is empty', async () => {
  resize(375, 812);
  mediaStub({ '(pointer: coarse)': true });
  spiedCopy.mockResolvedValueOnce({ status: 'fallback_manual', url: '' });
  renderGate();
  await act(async () => {
    fireEvent.click(copyButton());
  });
  expect(screen.queryByLabelText(copy.urlField)).toBeNull();
  expect(document.querySelector('input')).toBeNull();
  expect(statusText()).toBe(copy.copyManualEmpty);
});

it('V1.3 aborts a pending copy when the gate switches to height, even if writeText rejects later', async () => {
  resize(900, 522);
  mediaStub({ '(pointer: coarse)': true });
  const write = deferred();
  setClipboard(vi.fn(() => write.promise));
  const exec = setExecCommand(true);
  const create = vi.spyOn(document, 'createElement');
  try {
    renderGate();
    act(() => {
      fireEvent.click(copyButton());
    });
    const signal = spiedCopy.mock.calls[0]?.[1]?.signal;
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal!.aborted).toBe(false);

    resize(900, 521);
    expect(signal!.aborted).toBe(true);
    expect(screen.getByText(copy.heightGate)).toBeTruthy();

    write.reject(new Error('denied late'));
    await flush();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByText(copy.copiedUrl)).toBeNull();
    expect(document.querySelector('input')).toBeNull();
    expect(textareaCreations(create)).toBe(0);
    expect(document.querySelectorAll('textarea')).toHaveLength(0);
    expect(exec).not.toHaveBeenCalled();

    resize(900, 522);
    const button = copyButton() as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-busy')).toBeNull();
    expect(statusText()).toBe('');
    expect(textareaCreations(create)).toBe(0);
  } finally {
    create.mockRestore();
  }
});
it('V1.3 ignores a writeText that resolves after the gate was unmounted by a reason change', async () => {
  resize(900, 522);
  mediaStub({ '(pointer: coarse)': true });
  const write = deferred();
  setClipboard(vi.fn(() => write.promise));
  const exec = setExecCommand(true);
  renderGate();
  act(() => {
    fireEvent.click(copyButton());
  });
  const signal = spiedCopy.mock.calls[0]![1]!.signal!;
  resize(900, 521);
  expect(signal.aborted).toBe(true);
  write.resolve();
  await flush();
  expect(screen.queryByText(copy.copiedUrl)).toBeNull();
  expect(screen.queryByRole('status')).toBeNull();
  expect(exec).not.toHaveBeenCalled();
  resize(900, 522);
  expect(statusText()).toBe('');
  expect((copyButton() as HTMLButtonElement).disabled).toBe(false);
});
it('V1.3 unmounting the gate aborts the pending request and clears the feedback timer', async () => {
  vi.useFakeTimers({ toFake: [...fakeTimeouts.toFake] });
  resize(375, 812);
  mediaStub({ '(pointer: coarse)': true });
  const write = deferred();
  setClipboard(vi.fn(() => write.promise));
  const exec = setExecCommand(true);
  const first = renderGate();
  act(() => {
    fireEvent.click(copyButton());
  });
  const signal = spiedCopy.mock.calls[0]![1]!.signal!;
  first.unmount();
  expect(signal.aborted).toBe(true);
  write.reject(new Error('late'));
  await act(async () => {
    await Promise.resolve();
  });
  expect(exec).not.toHaveBeenCalled();
  expect(document.querySelectorAll('textarea')).toHaveLength(0);

  // A completed copy owns a 4000ms feedback timer, which unmount must cancel.
  setClipboard(vi.fn(() => Promise.resolve()));
  const second = renderGate();
  const baseline = vi.getTimerCount();
  await act(async () => {
    fireEvent.click(copyButton());
  });
  expect(statusText()).toBe(copy.copiedUrl);
  expect(vi.getTimerCount()).toBe(baseline + 1);
  second.unmount();
  expect(vi.getTimerCount()).toBe(baseline);
});
