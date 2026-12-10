import { CREATOR_CONFIG } from '../config/creator';
import type { CheckInCell, GameMode, ResolvedTheme, RoundBadge, RoundResult } from '../contracts';
import { copy, percent } from '../ui/copy';

export interface ResultCardData {
  readonly brand: string;
  readonly mode: GameMode;
  readonly stageOrLevel: number;
  readonly modeLabel: string;
  readonly roundTitle: string;
  readonly kpm: number;
  readonly accuracy: number;
  readonly maxCombo: number;
  readonly avgReactionMs: number | null;
  readonly score: number;
  readonly hits: number;
  readonly notesTotal: number;
  readonly badge: RoundBadge;
  readonly isFirstRound: boolean;
  readonly firstRoundKpmDelta: number | null;
  readonly checkInDays: number;
  readonly achievements: readonly string[];
  readonly dateStr: string;
  readonly shareOrigin: string;
  readonly authorSignature: string;
  readonly shareTagline: string;
}

export interface ResultCardPalette {
  readonly theme: ResolvedTheme;
  readonly bg: string;
  readonly surface: string;
  readonly surfaceMuted: string;
  readonly border: string;
  readonly textPrimary: string;
  readonly textSecondary: string;
  readonly textTertiary: string;
  readonly accent: string;
  readonly accentSoft: string;
  readonly gain: string;
  readonly badgeMasteredBg: string;
  readonly badgeMasteredText: string;
  readonly badgePerfectBg: string;
  readonly badgePerfectText: string;
}

export interface ExportResultCardResult {
  readonly ok: boolean;
  readonly filename: string;
  readonly reason?: 'canvas_unsupported' | 'encode_failed' | 'download_failed';
}

export const CARD_FONT =
  '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI Variable Display", "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Microsoft YaHei", system-ui, sans-serif';

export const CARD_LAYOUT = {
  width: 540,
  height: 675,
  scale: 2,
  card: { x: 24, y: 24, width: 492, height: 627, radius: 28 },
  left: 60,
  right: 480,
  contentWidth: 420,
  brand: { y: 74, nameX: 98, markY: 60, markSize: 28, markRadius: 8 },
  mode: { y: 108, height: 26, radius: 13, padding: 12 },
  titleY: 146,
  metrics: { y: 192, width: 204, height: 108, gap: 12, radius: 18, inset: 20, valueY: 46, unitGap: 4, unitOffsetY: 19 },
  details: { y: 440, rightMax: 160 },
  achievements: { titleY: 478, rows: [500, 538], height: 30, radius: 15, padding: 14, gap: 8 },
  dividerY: 584,
  watermark: { y: 604, taglineY: 625, rightMax: 180 },
  pairGap: 16,
} as const;

const localHostname = /^(?:(?:.*\.)?localhost$|127\.|0\.0\.0\.0$|::1$|.*\.(?:test|local)$|10\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.)/;

export function resolveShareOrigin(
  loc: Pick<Location, 'host' | 'hostname'> | undefined = globalThis.window?.location,
  publicUrl = CREATOR_CONFIG.sharePublicUrl,
): string {
  const publicDomain = publicUrl.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  if (publicDomain) return publicDomain;
  if (!loc?.host) return copy.brand;
  const hostname = loc.hostname.toLowerCase().replace(/^\[|\]$|\.$/g, '');
  return localHostname.test(hostname) ? copy.brand : loc.host;
}

export function formatShareFilename(result: Pick<RoundResult, 'mode' | 'stageOrLevel'>, dateStr: string): string {
  const safeDate = dateStr.replace(/[^0-9-]/g, '') || 'unknown';
  return `keyfall-${result.mode === 'stages' ? 'stage' : 'speed'}-${result.stageOrLevel}-${safeDate}.png`;
}

export function buildResultCardData(input: {
  roundResult: RoundResult;
  checkIns: readonly CheckInCell[];
  dateStr: string;
  modeLabel: string;
  roundTitle: string;
  achievements: readonly string[];
  shareOrigin?: string;
  authorSignature?: string;
  shareTagline?: string;
}): ResultCardData {
  const { roundResult: r, checkIns, modeLabel, roundTitle, achievements, dateStr } = input;
  return {
    brand: copy.brand, mode: r.mode, stageOrLevel: r.stageOrLevel,
    modeLabel, roundTitle, kpm: r.kpm, accuracy: r.accuracy, maxCombo: r.maxCombo,
    avgReactionMs: r.avgReactionMs, score: r.score, hits: r.hits, notesTotal: r.notesTotal,
    badge: r.badge, isFirstRound: r.isFirstRound,
    firstRoundKpmDelta: r.firstRound && !r.isFirstRound ? r.kpm - r.firstRound.kpm : null,
    checkInDays: checkIns.filter(({ done }) => done).length,
    achievements, dateStr, shareOrigin: input.shareOrigin ?? resolveShareOrigin(),
    authorSignature: input.authorSignature ?? CREATOR_CONFIG.authorSignature,
    shareTagline: input.shareTagline ?? CREATOR_CONFIG.shareTagline,
  };
}

export function readResultCardPalette(theme: ResolvedTheme, style?: CSSStyleDeclaration): ResultCardPalette {
  const colors = style ?? (typeof document === 'undefined' ? undefined : getComputedStyle(document.documentElement));
  function color(token: string, light: string, dark: string) {
    return colors?.getPropertyValue(`--kf-${token}`).trim() || (theme === 'dark' ? dark : light);
  }
  return {
    theme,
    bg: color('bg-canvas', '#F5F5F7', '#0F0F11'),
    surface: color('bg-surface', '#FFFFFF', '#1C1C1E'),
    surfaceMuted: color('posture-surface-muted', '#F5F5F7', '#26262A'),
    border: color('hairline', 'rgba(0, 0, 0, 0.08)', 'rgba(255, 255, 255, 0.08)'),
    textPrimary: color('text-primary', '#1D1D1F', '#F5F5F7'),
    textSecondary: color('text-secondary', '#48484E', '#A8A8AE'),
    textTertiary: color('text-tertiary', '#58585E', '#9C9CA4'),
    accent: color('accent', '#0066CC', '#5AB0FF'),
    accentSoft: color('accent-soft', 'rgba(0, 102, 204, 0.12)', 'rgba(90, 176, 255, 0.16)'),
    gain: color('judge-perfect', '#167532', '#3DD068'),
    badgeMasteredBg: color('badge-mastered-bg', 'rgba(22, 117, 50, 0.12)', 'rgba(61, 208, 104, 0.14)'),
    badgeMasteredText: color('badge-mastered-text', '#146B2E', '#3DD068'),
    badgePerfectBg: color('badge-perfect-bg', '#167532', '#3DD068'),
    badgePerfectText: color('badge-perfect-text', '#FFFFFF', '#0B0B0D'),
  };
}

function fitText(ctx: CanvasRenderingContext2D, value: string, maxWidth: number): string {
  if (ctx.measureText(value).width <= maxWidth) return value;
  if (ctx.measureText('…').width > maxWidth) return '';
  const characters = Array.from(value);
  // Search by prefix length so long URLs do not require a measurement per character.
  let low = 0;
  let high = characters.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (ctx.measureText(characters.slice(0, mid).join('') + '…').width <= maxWidth) low = mid;
    else high = mid - 1;
  }
  return characters.slice(0, low).join('') + '…';
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
}

interface TextStyle {
  font: string;
  color: string;
}

function drawPair(
  ctx: CanvasRenderingContext2D, row: { y: number; rightMax: number },
  left: string, right: string, leftStyle: TextStyle, rightStyle: TextStyle,
) {
  let rightWidth = 0;
  if (right) {
    ctx.font = rightStyle.font;
    const fitted = fitText(ctx, right, row.rightMax);
    ctx.fillStyle = rightStyle.color;
    ctx.textAlign = 'right';
    ctx.fillText(fitted, CARD_LAYOUT.right, row.y);
    rightWidth = ctx.measureText(fitted).width;
  }
  ctx.font = leftStyle.font;
  ctx.fillStyle = leftStyle.color;
  ctx.textAlign = 'left';
  const available = CARD_LAYOUT.contentWidth - (right ? rightWidth + CARD_LAYOUT.pairGap : 0);
  ctx.fillText(fitText(ctx, left, available), CARD_LAYOUT.left, row.y);
}

function drawAchievements(ctx: CanvasRenderingContext2D, data: ResultCardData, palette: ResultCardPalette) {
  if (!data.achievements.length) return;
  const { left, right, contentWidth, achievements: layout } = CARD_LAYOUT;
  ctx.font = `400 12px ${CARD_FONT}`;
  ctx.fillStyle = palette.textTertiary;
  ctx.fillText(copy.cardAchievements, left, layout.titleY);
  ctx.font = `600 13px ${CARD_FONT}`;

  function chip(value: string) {
    return {
      label: fitText(ctx, value, contentWidth - 2 * layout.padding),
      width: Math.min(ctx.measureText(value).width + 2 * layout.padding, contentWidth),
    };
  }
  type Chip = ReturnType<typeof chip> & { x: number; y: number };
  const chips: Chip[] = [];
  let row = 0;
  let x: number = left;
  for (const achievement of data.achievements) {
    const next = chip(achievement);
    if (x + next.width > right) {
      row++;
      x = left;
    }
    const y = layout.rows[row];
    if (y === undefined) break;
    chips.push({ ...next, x, y });
    x += next.width + layout.gap;
  }

  const overflow = chips.length < data.achievements.length;
  if (overflow) {
    // Replace the last chip and work backward if the counter needs more room.
    while (chips.length) {
      const slot = chips.pop()!;
      const counter = chip(`+${data.achievements.length - chips.length}`);
      if (slot.x + counter.width <= right) {
        chips.push({ ...counter, x: slot.x, y: slot.y });
        break;
      }
    }
  }

  for (const [index, entry] of chips.entries()) {
    const badge = index === 0 && !(overflow && chips.length === 1) ? data.badge : null;
    const { y } = entry;
    roundedRect(ctx, entry.x, y, entry.width, layout.height, layout.radius);
    ctx.fillStyle = badge === 'perfect' ? palette.badgePerfectBg
      : badge === 'mastered' ? palette.badgeMasteredBg : palette.accentSoft;
    ctx.fill();
    ctx.fillStyle = badge === 'perfect' ? palette.badgePerfectText
      : badge === 'mastered' ? palette.badgeMasteredText : palette.accent;
    ctx.fillText(entry.label, entry.x + layout.padding, y + (layout.height - 13) / 2);
  }
}

export function renderResultCard(canvas: HTMLCanvasElement, data: ResultCardData, palette: ResultCardPalette): boolean {
  const layout = CARD_LAYOUT;
  canvas.width = layout.width * layout.scale;
  canvas.height = layout.height * layout.scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  const text = (value: string, x: number, y: number, font: string, color: string, maxWidth?: number) => {
    ctx.font = `${font} ${CARD_FONT}`;
    ctx.fillStyle = color;
    const fitted = maxWidth === undefined ? value : fitText(ctx, value, maxWidth);
    ctx.fillText(fitted, x, y);
    return fitted;
  };

  ctx.scale(layout.scale, layout.scale);
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, layout.width, layout.height);
  roundedRect(ctx, layout.card.x, layout.card.y, layout.card.width, layout.card.height, layout.card.radius);
  ctx.fillStyle = palette.surface;
  ctx.fill();
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1;
  ctx.stroke();

  roundedRect(ctx, layout.left, layout.brand.markY, layout.brand.markSize, layout.brand.markSize, layout.brand.markRadius);
  ctx.fillStyle = palette.accent;
  ctx.fill();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  text(copy.mark, layout.left + layout.brand.markSize / 2, layout.brand.y, '600 16px', palette.surface);
  ctx.textAlign = 'right';
  ctx.font = `400 13px ${CARD_FONT}`;
  const date = fitText(ctx, data.dateStr, layout.watermark.rightMax);
  const dateWidth = ctx.measureText(date).width;
  text(date, layout.right, layout.brand.y, '400 13px', palette.textTertiary);
  ctx.textAlign = 'left';
  text(data.brand, layout.brand.nameX, layout.brand.y, '600 22px', palette.textPrimary,
    layout.right - layout.brand.nameX - dateWidth - layout.pairGap);

  ctx.textBaseline = 'top';
  ctx.font = `600 13px ${CARD_FONT}`;
  const modeLabel = fitText(ctx, data.modeLabel, layout.contentWidth - 2 * layout.mode.padding);
  const modeWidth = ctx.measureText(modeLabel).width + 2 * layout.mode.padding;
  roundedRect(ctx, layout.left, layout.mode.y, modeWidth, layout.mode.height, layout.mode.radius);
  ctx.fillStyle = palette.surfaceMuted;
  ctx.fill();
  text(modeLabel, layout.left + layout.mode.padding, layout.mode.y + (layout.mode.height - 13) / 2, '600 13px', palette.textSecondary);
  text(data.roundTitle, layout.left, layout.titleY, '600 24px', palette.textPrimary, layout.contentWidth);

  const stats = [
    { label: copy.accuracy, value: percent(data.accuracy) },
    { label: copy.maxCombo, value: String(data.maxCombo) },
    { label: copy.averageReaction, value: String(data.avgReactionMs ?? '—'), unit: data.avgReactionMs === null ? '' : 'ms' },
    { label: copy.score, value: String(data.score) },
  ];
  const m = layout.metrics;
  stats.forEach(({ label, value, unit }, i) => {
    const x = layout.left + (i % 2) * (m.width + m.gap);
    const y = m.y + Math.floor(i / 2) * (m.height + m.gap);
    roundedRect(ctx, x, y, m.width, m.height, m.radius);
    ctx.fillStyle = palette.surfaceMuted;
    ctx.fill();
    text(label, x + m.inset, y + m.inset, '400 13px', palette.textSecondary);
    const valueWidth = m.width - 2 * m.inset;
    ctx.font = `400 17px ${CARD_FONT}`;
    const unitWidth = unit ? ctx.measureText(unit).width + m.unitGap : 0;
    const fitted = text(value, x + m.inset, y + m.valueY, '600 38px', palette.textPrimary, valueWidth - unitWidth);
    if (unit) {
      const fittedWidth = ctx.measureText(fitted).width;
      text(unit, x + m.inset + fittedWidth + m.unitGap, y + m.valueY + m.unitOffsetY, '400 17px', palette.textSecondary);
    }
  });

  const delta = data.isFirstRound ? null : data.firstRoundKpmDelta;
  let comparison = '';
  if (delta !== null) comparison = delta === 0 ? '与首局持平' : `较首局 ${delta > 0 ? '↑' : '↓'}${Math.abs(delta)}`;
  const detailStyle = { font: `400 14px ${CARD_FONT}`, color: palette.textSecondary };
  drawPair(ctx, layout.details, `速度 ${data.kpm} 键/分 · 命中 ${data.hits}/${data.notesTotal}`, comparison,
    detailStyle, { ...detailStyle, color: delta !== null && delta > 0 ? palette.gain : palette.textSecondary });
  drawAchievements(ctx, data, palette);

  ctx.fillStyle = palette.border;
  ctx.fillRect(layout.left, layout.dividerY, layout.contentWidth, 1);
  ctx.textBaseline = 'middle';
  const watermarkStyle = { font: `600 13px ${CARD_FONT}`, color: palette.textSecondary };
  drawPair(ctx, layout.watermark, data.shareOrigin, data.authorSignature, watermarkStyle, watermarkStyle);
  if (data.shareTagline) {
    text(data.shareTagline, layout.left, layout.watermark.taglineY, '400 12px', palette.textTertiary, layout.contentWidth);
  }
  return true;
}

const pngPrefix = 'data:image/png;base64,';

async function encodePng(canvas: HTMLCanvasElement): Promise<Blob | string | null> {
  if (typeof canvas.toBlob === 'function') {
    try {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((value) => resolve(value), 'image/png'));
      if (blob) return blob;
    } catch {
      // Some browsers expose toBlob but only support PNG encoding through toDataURL.
    }
  }
  const dataUrl = canvas.toDataURL('image/png');
  return dataUrl.startsWith(pngPrefix) && dataUrl.length > pngPrefix.length ? dataUrl : null;
}

function downloadPng(encoded: Blob | string, filename: string) {
  const objectUrl = typeof encoded === 'string' ? null : URL.createObjectURL(encoded);
  try {
    const anchor = document.createElement('a');
    anchor.href = objectUrl ?? String(encoded);
    anchor.download = filename;
    try {
      document.body.append(anchor);
      anchor.click();
    } finally {
      anchor.remove();
    }
  } finally {
    if (objectUrl) {
      window.setTimeout(() => {
        try { URL.revokeObjectURL(objectUrl); }
        catch { /* The document may have been unloaded. */ }
      }, 1000);
    }
  }
}

export async function exportResultCardPng(
  data: ResultCardData, palette: ResultCardPalette,
): Promise<ExportResultCardResult> {
  const filename = formatShareFilename(data, data.dateStr);
  let canvas: HTMLCanvasElement;
  try {
    canvas = document.createElement('canvas');
    if (!renderResultCard(canvas, data, palette)) return { ok: false, filename, reason: 'canvas_unsupported' };
  } catch {
    return { ok: false, filename, reason: 'canvas_unsupported' };
  }

  let encoded: Blob | string | null;
  try {
    encoded = await encodePng(canvas);
  } catch {
    encoded = null;
  }
  if (!encoded) return { ok: false, filename, reason: 'encode_failed' };

  try {
    downloadPng(encoded, filename);
    return { ok: true, filename };
  } catch {
    return { ok: false, filename, reason: 'download_failed' };
  }
}
