import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { ThemePreference } from '../../contracts';
import { CREATOR_CONFIG } from '../../config/creator';
import { copyCurrentUrl } from '../../share';
import { useTheme } from '../theme/resolveTheme';
import { useDeviceGate, type GateCallbacks, type GateReason } from './useDeviceGate';
import { Icon } from '../icons';
import { copy } from '../copy';
import { KfButton } from '../components/Controls';

const COPY_FEEDBACK_MS = 4000;

type CopyState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'copying' }
  | { readonly kind: 'copied' }
  | { readonly kind: 'manual'; readonly url: string };

export function DeviceGate({
  children,
  theme = 'system',
  ...callbacks
}: GateCallbacks & { children: ReactNode; theme?: ThemePreference }) {
  const { reason, bypass } = useDeviceGate(callbacks);
  // Re-mounting per reason drops any in-flight copy request together with its feedback.
  return reason ? <GateMessage key={reason} reason={reason} bypass={bypass} theme={theme} /> : <>{children}</>;
}
function GateMessage({
  reason,
  bypass,
  theme,
}: {
  reason: Exclude<GateReason, null>;
  bypass(): void;
  theme: ThemePreference;
}) {
  useTheme(theme);
  const canCopy = reason === 'width' || reason === 'pointer';
  const [state, setState] = useState<CopyState>({ kind: 'idle' });
  const controllerRef = useRef<AbortController | null>(null);
  const timerRef = useRef<number | null>(null);
  const urlRef = useRef<HTMLInputElement>(null);

  // Layout cleanup runs synchronously while the commit removes this tree, so a late
  // clipboard rejection can no longer reach the execCommand fallback.
  useLayoutEffect(
    () => () => {
      controllerRef.current?.abort();
      controllerRef.current = null;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    },
    [],
  );

  const manualUrl = state.kind === 'manual' ? state.url : '';
  useLayoutEffect(() => {
    const field = urlRef.current;
    if (!field) return;
    field.focus();
    field.select();
  }, [state]);

  async function copyUrl() {
    if (controllerRef.current) return;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const controller = new AbortController();
    controllerRef.current = controller;
    setState({ kind: 'copying' });
    let next: CopyState;
    try {
      const result = await copyCurrentUrl(undefined, { signal: controller.signal });
      next = result.status === 'copied' ? { kind: 'copied' } : { kind: 'manual', url: result.url };
    } catch {
      next = { kind: 'manual', url: window.location.href };
    }
    if (controller.signal.aborted) return;
    controllerRef.current = null;
    setState(next);
    if (next.kind === 'copied') {
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setState({ kind: 'idle' });
      }, COPY_FEEDBACK_MS);
    }
  }

  const copying = state.kind === 'copying';
  return (
    <section className="kf-gate">
      <Icon name="keyboard" />
      <h1>{reason === 'height' ? copy.heightGate : copy.keyboardGate}</h1>
      {canCopy && (
        <>
          <div className="kf-gate-actions">
            <KfButton
              className="kf-primary"
              disabled={copying}
              aria-busy={copying || undefined}
              onClick={() => void copyUrl()}
            >
              {copying ? copy.copyingUrl : copy.copyUrl}
            </KfButton>
            {reason === 'pointer' && <KfButton onClick={bypass}>{copy.bypass}</KfButton>}
          </div>
          <p className="kf-gate-status" role="status" aria-live="polite">
            {state.kind === 'copied' && <span>{copy.copiedUrl}</span>}
            {state.kind === 'manual' && manualUrl && (
              <>
                <input
                  ref={urlRef}
                  className="kf-gate-url"
                  readOnly
                  aria-label={copy.urlField}
                  value={manualUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  onClick={(e) => e.currentTarget.select()}
                />
                <small>{copy.copyManual}</small>
              </>
            )}
            {state.kind === 'manual' && !manualUrl && <span>{copy.copyManualEmpty}</span>}
          </p>
          <p className="kf-gate-signature">{CREATOR_CONFIG.authorSignature}</p>
        </>
      )}
    </section>
  );
}
