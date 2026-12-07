import type { ReactNode } from 'react';
import type { ThemePreference } from '../../contracts';
import { useTheme } from '../theme/resolveTheme';
import { useDeviceGate, type GateCallbacks, type GateReason } from './useDeviceGate';
import { Icon } from '../icons';
import { copy } from '../copy';
import { KfButton } from '../components/Controls';
export function DeviceGate({
  children,
  theme = 'system',
  ...callbacks
}: GateCallbacks & { children: ReactNode; theme?: ThemePreference }) {
  const { reason, bypass } = useDeviceGate(callbacks);
  return reason ? <GateMessage reason={reason} bypass={bypass} theme={theme} /> : <>{children}</>;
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
  return (
    <section className="kf-gate">
      <Icon name="keyboard" />
      <h1>{reason === 'height' ? copy.heightGate : copy.keyboardGate}</h1>
      {reason === 'pointer' && <KfButton onClick={bypass}>{copy.bypass}</KfButton>}
    </section>
  );
}
