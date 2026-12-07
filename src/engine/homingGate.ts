import { FINISHED_RESTART_COOLDOWN_MS, type GamePhase } from '../contracts';

type HomingCode = 'KeyF' | 'KeyJ';

export class HomingGate {
  private readonly held = new Set<HomingCode>();
  private restartAt = -Infinity;

  get heldHoming(): ReadonlySet<HomingCode> { return new Set(this.held); }

  keydown(code: string, phase: GamePhase, stageActive: boolean, nowPerfMs: number): boolean {
    if (!stageActive || (code !== 'KeyF' && code !== 'KeyJ')) return false;
    if (phase === 'finished' && nowPerfMs < this.restartAt) return false;
    this.held.add(code);
    return phase !== 'playing' && this.held.size === 2;
  }

  keyup(code: string) {
    if (code === 'KeyF' || code === 'KeyJ') this.held.delete(code);
  }

  clear() { this.held.clear(); }

  finish(nowPerfMs: number) {
    this.clear();
    this.restartAt = nowPerfMs + FINISHED_RESTART_COOLDOWN_MS;
  }
}
