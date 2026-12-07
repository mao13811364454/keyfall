import { useLayoutEffect, useRef, useState } from 'react';
import { MOBILE_BREAKPOINT_PX, TABLET_BREAKPOINT_PX, MIN_STAGE_VIEWPORT_HEIGHT_PX } from '../../contracts';
export type GateReason = 'width' | 'height' | 'pointer' | null;
export interface GateCallbacks {
  onRequestPause(): void;
  onStageActiveChange(active: boolean): void;
}
function gate(bypass: boolean): GateReason {
  if (innerWidth < MOBILE_BREAKPOINT_PX) return 'width';
  if (innerHeight < MIN_STAGE_VIEWPORT_HEIGHT_PX) return 'height';
  if (
    !bypass &&
    innerWidth < TABLET_BREAKPOINT_PX &&
    window.matchMedia?.('(pointer: coarse)').matches &&
    !window.matchMedia?.('(any-pointer: fine)').matches
  )
    return 'pointer';
  return null;
}
export function useDeviceGate({ onRequestPause, onStageActiveChange }: GateCallbacks) {
  const [sessionBypass, setBypass] = useState(false);
  const [state, setState] = useState(() => ({ reason: gate(false) }));
  const { reason } = state;
  const callbacks = useRef({ onRequestPause, onStageActiveChange });
  const current = useRef(reason);
  useLayoutEffect(() => {
    callbacks.current = { onRequestPause, onStageActiveChange };
  });
  useLayoutEffect(() => {
    if (current.current) callbacks.current.onStageActiveChange(false);
  }, []);
  useLayoutEffect(() => {
    if (reason === null && current.current === null) callbacks.current.onStageActiveChange(true);
  }, [state]);
  useLayoutEffect(() => {
    const update = () => {
      const next = gate(sessionBypass);
      if (next === current.current) return;
      if (current.current === null) {
        callbacks.current.onRequestPause();
        callbacks.current.onStageActiveChange(false);
      }
      current.current = next;
      setState({ reason: next });
    };
    update();
    const media = ['(pointer: coarse)', '(any-pointer: fine)'].map((q) => window.matchMedia?.(q));
    media.forEach((m) => m?.addEventListener('change', update));
    window.addEventListener('resize', update);
    return () => {
      media.forEach((m) => m?.removeEventListener('change', update));
      window.removeEventListener('resize', update);
    };
  }, [sessionBypass]);
  return { reason, bypass: () => setBypass(true) };
}
