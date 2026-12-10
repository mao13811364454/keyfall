import { useSyncExternalStore } from 'react';
import {
  TABLET_BREAKPOINT_PX,
  STAGE_6_FAST_BEAT_MS,
  type GamePhase,
  type GameMode,
  type StageId,
  type StageSpeed,
  type SpeedLevel,
  type LedgerV1,
  type LedgerHealth,
  type ResolvedOsMode,
  type OsMode,
  type ThemePreference,
} from '../../contracts';
import { copy, roundTitle } from '../copy';
import { useTheme, applyTheme } from '../theme/resolveTheme';
import { KfButton, IconButton, SegmentedControl } from './Controls';

export interface TopBarProps {
  phase: GamePhase;
  ledger: LedgerV1;
  health: LedgerHealth;
  resolvedOs: ResolvedOsMode;
  audioAvailable: boolean;
  onSelectMode(mode: GameMode): void;
  onSelectStage(stage: StageId): void;
  onSelectStageSpeed(speed: StageSpeed): void;
  onSelectSpeedLevel(level: SpeedLevel): void;
  onTogglePunctuation(): void;
  onToggleSpace(): void;
  onSetOsMode(os: OsMode): void;
  onToggleFingerGuide(): void;
  onOpenGuide(): void;
  onToggleMute(): void;
  onSetTheme(theme: ThemePreference): void;
  onOpenLedger(): void;
}
const stages = [1, 2, 3, 4, 5, 6] as const;
const levels = [...stages, 7, 8, 9, 10] as const;
const speeds = ['slow', 'medium', 'fast'] as const;
const platforms = ['mac', 'win'] as const;
function subscribe(fn: () => void) {
  window.addEventListener('resize', fn);
  return () => window.removeEventListener('resize', fn);
}
export const storageNotice = (health: LedgerHealth) => health.storage === 'unavailable' || !health.lastSaveOk;
export function TopBar(p: TopBarProps) {
  const prefs = p.ledger.preferences;
  const theme = useTheme(prefs.theme);
  const width = useSyncExternalStore(subscribe, () => window.innerWidth);
  const compact = width < TABLET_BREAKPOINT_PX;
  const short = width < 1280;
  const isStage = prefs.lastMode === 'stages';
  function badge(n: number) {
    const mastered: readonly number[] = isStage ? p.ledger.masteredStages : p.ledger.masteredSpeedLevels;
    const perfect: readonly number[] = isStage ? p.ledger.perfectStages : p.ledger.perfectSpeedLevels;
    return perfect.includes(n)
      ? ('perfect' as const)
      : mastered.includes(n)
        ? ('mastered' as const)
        : undefined;
  }
  return (
    <header className="kf-topbar" data-quiet={p.phase === 'playing'} data-compact={compact}>
      <div>
        <strong className="kf-brand" title={copy.brand}>
          {compact ? copy.mark : copy.brand}
        </strong>
        <SegmentedControl<GameMode>
          label={copy.mode}
          value={prefs.lastMode}
          onChange={p.onSelectMode}
          options={[
            { value: 'stages', label: short ? copy.shortStages : copy.stages, title: copy.stages },
            { value: 'speed', label: short ? copy.shortSpeed : copy.speed, title: copy.speed },
          ]}
        />
      </div>
      <div>
        {isStage ? (
          <>
            <SegmentedControl
              label={copy.stage}
              value={prefs.lastStage}
              onChange={p.onSelectStage}
              options={stages.map((n) => ({
                value: n,
                label: n,
                title: roundTitle('stages', n),
                badge: badge(n),
              }))}
            />
            <SegmentedControl
              label={copy.pace}
              value={prefs.lastStageSpeed}
              onChange={p.onSelectStageSpeed}
              options={speeds.map((s) => ({
                value: s,
                label: copy[s],
                title:
                  prefs.lastStage === 6 && s === 'fast'
                    ? copy.cap + ' · ' + STAGE_6_FAST_BEAT_MS + 'ms'
                    : copy[s],
              }))}
            />
          </>
        ) : (
          <>
            <SegmentedControl
              label={copy.level}
              value={prefs.lastSpeedLevel}
              onChange={p.onSelectSpeedLevel}
              options={levels.map((n) => ({
                value: n,
                label: n,
                title: n === 10 ? copy.blindMaster : roundTitle('speed', n),
                badge: badge(n),
              }))}
            />
            <KfButton aria-pressed={prefs.speedIncludePunctuation} onClick={p.onTogglePunctuation}>
              {copy.includePunctuation}
            </KfButton>
            <KfButton aria-pressed={prefs.speedIncludeSpace} onClick={p.onToggleSpace}>
              {copy.includeSpace}
            </KfButton>
          </>
        )}
      </div>
      <div>
        {compact ? (
          <KfButton title={copy.os} onClick={() => p.onSetOsMode(p.resolvedOs === 'mac' ? 'win' : 'mac')}>
            {copy[p.resolvedOs]}
          </KfButton>
        ) : (
          <SegmentedControl
            label={copy.os}
            value={p.resolvedOs}
            onChange={p.onSetOsMode}
            options={platforms.map((s) => ({ value: s, label: copy[s] }))}
          />
        )}
        <div className="kf-topbar-tools">
          <IconButton
            icon="hand"
            label={copy.fingerGuide}
            aria-pressed={prefs.showFingerGuide}
            title={prefs.showFingerGuide ? copy.fingerGuideOn : copy.fingerGuideOff}
            onClick={p.onToggleFingerGuide}
          />
          <IconButton
            icon="help"
            label={copy.postureGuide}
            aria-haspopup="dialog"
            title={copy.postureGuide}
            onClick={p.onOpenGuide}
          />
          <IconButton
            icon={prefs.muted ? 'muted' : 'sound'}
            label={prefs.muted ? copy.unmute : copy.mute}
            title={!p.audioAvailable ? copy.noAudio : prefs.muted ? copy.unmute : copy.mute}
            onClick={p.onToggleMute}
          />
          <IconButton
            icon={theme === 'light' ? 'sun' : 'moon'}
            label={copy.theme}
            onClick={() => {
              const next = theme === 'light' ? 'dark' : 'light';
              applyTheme(next);
              p.onSetTheme(next);
            }}
          />
          <IconButton
            icon="ledger"
            label={copy.ledger}
            notice={storageNotice(p.health)}
            title={storageNotice(p.health) ? copy.unavailable : copy.ledger}
            onClick={p.onOpenLedger}
          />
        </div>
      </div>
    </header>
  );
}
