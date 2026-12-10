import { useEffect, useLayoutEffect, useRef } from 'react';
import type { FingerColorToken, GamePhase } from '../../contracts';
import { copy } from '../copy';
import { IconButton, KfButton } from './Controls';
import { overlayClass, type HeldHoming } from './HomingPrompt';

export interface PostureGuideModalProps {
  open: boolean;
  phase: GamePhase;
  heldHoming: HeldHoming;
  onClose(): void;
}

interface DiagramKey {
  readonly label: string;
  readonly colorToken: FingerColorToken;
  readonly home?: boolean;
  readonly bump?: boolean;
}

const DIAGRAM_KEYS: readonly DiagramKey[] = [
  { label: 'A', colorToken: 'pinky', home: true },
  { label: 'S', colorToken: 'ring', home: true },
  { label: 'D', colorToken: 'middle', home: true },
  { label: 'F', colorToken: 'leftIndex', home: true, bump: true },
  { label: 'G', colorToken: 'neutral' },
  { label: 'H', colorToken: 'neutral' },
  { label: 'J', colorToken: 'rightIndex', home: true, bump: true },
  { label: 'K', colorToken: 'middle', home: true },
  { label: 'L', colorToken: 'ring', home: true },
  { label: ';', colorToken: 'pinky', home: true },
];

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]';

function focusableElements(dialog: HTMLElement) {
  return [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((element) => {
    if (element.tabIndex < 0 || element.matches(':disabled') || element.closest('[hidden], [inert]')) return false;
    if (getComputedStyle(element).visibility !== 'visible') return false;
    for (let ancestor: HTMLElement | null = element; ancestor; ancestor = ancestor.parentElement) {
      if (getComputedStyle(ancestor).display === 'none') return false;
      if (ancestor === dialog) break;
    }
    return true;
  });
}

export function PostureGuideModal(p: PostureGuideModalProps) {
  return p.open ? <OpenPostureGuideModal {...p} /> : null;
}

function OpenPostureGuideModal(p: PostureGuideModalProps) {
  const dialogRef = useRef<HTMLElement>(null);
  const closingRef = useRef(false);
  const returnTargetRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(p.onClose);
  useLayoutEffect(() => {
    onCloseRef.current = p.onClose;
  }, [p.onClose]);

  useLayoutEffect(() => {
    if (!returnTargetRef.current) {
      const active = document.activeElement;
      returnTargetRef.current =
        active instanceof HTMLElement &&
        active !== document.body &&
        !dialogRef.current?.contains(active)
          ? active
          : document.querySelector<HTMLElement>(`button[aria-label="${copy.postureGuide}"]`);
    }
    dialogRef.current?.focus();
  }, []);

  function close(restoreFocus: boolean) {
    if (closingRef.current) return;
    closingRef.current = true;
    if (restoreFocus) {
      const target = returnTargetRef.current;
      if (target?.isConnected) target.focus();
    } else if (
      document.activeElement instanceof HTMLElement &&
      dialogRef.current?.contains(document.activeElement)
    ) {
      document.activeElement.blur();
    }
    onCloseRef.current();
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code === 'Tab' || e.key === 'Tab') {
        const dialog = dialogRef.current;
        if (!dialog || closingRef.current) return;
        e.preventDefault();
        e.stopPropagation();
        const elements = focusableElements(dialog);
        const index = elements.findIndex((element) => element === document.activeElement);
        const next = e.shiftKey
          ? (index <= 0 ? elements.length - 1 : index - 1)
          : (index === elements.length - 1 ? 0 : index + 1);
        (elements[next] ?? dialog).focus();
        return;
      }
      if (e.code !== 'Escape' && e.key !== 'Escape') return;
      e.stopPropagation();
      e.preventDefault();
      close(true);
    };
    const keepFocus = (e: FocusEvent) => {
      const dialog = dialogRef.current;
      if (!dialog || closingRef.current || !(e.target instanceof Node) || dialog.contains(e.target)) return;
      (focusableElements(dialog)[0] ?? dialog).focus();
    };
    const outside = (e: PointerEvent) => {
      if (e.target instanceof Node && !dialogRef.current?.contains(e.target)) {
        close(false);
      }
    };
    document.addEventListener('keydown', key);
    document.addEventListener('focusin', keepFocus);
    document.addEventListener('pointerdown', outside);
    return () => {
      document.removeEventListener('keydown', key);
      document.removeEventListener('focusin', keepFocus);
      document.removeEventListener('pointerdown', outside);
    };
  }, []);

  const readyHint =
    p.heldHoming.size === 1
      ? p.heldHoming.has('KeyF')
        ? copy.needJ
        : copy.needF
      : copy.postureReadyHint;

  return (
    <div className={overlayClass()}>
      <section
        ref={dialogRef}
        className="kf-sheet kf-posture"
        role="dialog"
        aria-modal="true"
        aria-labelledby="kf-posture-title"
        tabIndex={-1}
      >
        <div className="kf-heading">
          <div className="kf-posture-head">
            <h2 id="kf-posture-title">{copy.postureTitle}</h2>
            <p>{copy.postureSubtitle}</p>
          </div>
          <IconButton
            icon="close"
            label={copy.close}
            onClick={(e) => close(e.detail === 0)}
          />
        </div>

        <div className="kf-posture-diagram">
          <svg
            viewBox="0 0 512 152"
            preserveAspectRatio="xMidYMid meet"
            role="img"
            aria-label={copy.postureDiagramLabel}
          >
            <text
              x="24"
              y="44"
              textAnchor="middle"
              fontSize="11"
              fill="var(--kf-text-secondary)"
            >
              {copy.postureLeftHand}
            </text>
            <text
              x="488"
              y="44"
              textAnchor="middle"
              fontSize="11"
              fill="var(--kf-text-secondary)"
            >
              {copy.postureRightHand}
            </text>

            {DIAGRAM_KEYS.map((item, i) => {
              const x = 49 + i * 42;
              const cx = x + 18;
              const isHome = Boolean(item.home);
              const fill = isHome
                ? `var(--kf-finger-${item.colorToken}-fill)`
                : 'var(--kf-finger-neutral-fill)';
              const stroke = isHome
                ? `var(--kf-finger-${item.colorToken}-edge)`
                : 'var(--kf-key-border-subtle)';
              const textFill = isHome ? 'var(--kf-text-primary)' : 'var(--kf-text-tertiary)';
              const accent = `var(--kf-hand-accent-${item.colorToken})`;
              return (
                <g key={item.label} opacity={isHome ? 1 : 0.65}>
                  <rect
                    x={x}
                    y="22"
                    width="36"
                    height="36"
                    rx="6"
                    fill={fill}
                    stroke={stroke}
                    strokeWidth="1.25"
                  />
                  <text
                    x={cx}
                    y="45"
                    textAnchor="middle"
                    fontSize="14"
                    fontWeight="600"
                    fill={textFill}
                  >
                    {item.label}
                  </text>
                  {item.bump && (
                    <rect
                      x={cx - 5}
                      y="52"
                      width="10"
                      height="2"
                      rx="1"
                      fill="var(--kf-homing-bump)"
                    />
                  )}
                  {isHome && (
                    <g>
                      <rect
                        x={cx - 8}
                        y="64"
                        width="16"
                        height="26"
                        rx="8"
                        fill={accent}
                        fillOpacity="0.22"
                        stroke={accent}
                        strokeWidth="1.5"
                      />
                      <path
                        d={`M ${cx - 4} 72 Q ${cx} 69 ${cx + 4} 72`}
                        fill="none"
                        stroke={accent}
                        strokeWidth="1"
                        strokeLinecap="round"
                      />
                    </g>
                  )}
                </g>
              );
            })}

            <g>
              <rect
                x="133"
                y="100"
                width="246"
                height="32"
                rx="6"
                fill="var(--kf-finger-thumb-fill)"
                stroke="var(--kf-finger-thumb-edge)"
                strokeWidth="1.25"
              />
              <text
                x="256"
                y="120"
                textAnchor="middle"
                fontSize="12"
                fontWeight="500"
                fill="var(--kf-text-primary)"
              >
                {copy.space}
              </text>
              <rect
                x="160"
                y="108"
                width="52"
                height="16"
                rx="8"
                fill="var(--kf-hand-accent-thumb)"
                fillOpacity="0.22"
                stroke="var(--kf-hand-accent-thumb)"
                strokeWidth="1.5"
              />
              <rect
                x="300"
                y="108"
                width="52"
                height="16"
                rx="8"
                fill="var(--kf-hand-accent-thumb)"
                fillOpacity="0.22"
                stroke="var(--kf-hand-accent-thumb)"
                strokeWidth="1.5"
              />
            </g>
          </svg>
        </div>

        <div className="kf-posture-rules">
          {copy.postureRules.map((rule) => (
            <div key={rule.title} className="kf-posture-rule">
              <strong>{rule.title}</strong>
              <p>{rule.body}</p>
            </div>
          ))}
        </div>

        <div className="kf-posture-parent">
          <span className="kf-posture-badge">{copy.postureParentBadge}</span>
          <p>{copy.postureParentTip}</p>
        </div>

        <div className={`kf-posture-footer${p.phase === 'ready' ? '' : ' kf-posture-footer-end'}`}>
          {p.phase === 'ready' && <span className="kf-posture-hint">{readyHint}</span>}
          <KfButton className="kf-primary" onClick={(e) => close(e.detail === 0)}>
            {copy.postureStart}
          </KfButton>
        </div>
      </section>
    </div>
  );
}
