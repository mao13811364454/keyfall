import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CREATOR_CONFIG, type CreatorConfig } from '../../config/creator';
import { copy } from '../copy';
import { IconButton, KfButton } from './Controls';
import { overlayClass } from './HomingPrompt';

export interface AboutModalProps {
  open: boolean;
  onClose(): void;
  config?: CreatorConfig;
}

const MAX_LINKS = 3;
const TRIGGER_SELECTOR = '[data-kf-about-trigger]';
const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]';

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

export function AboutModal(p: AboutModalProps) {
  return p.open ? <OpenAboutModal {...p} /> : null;
}

function OpenAboutModal({ onClose, config = CREATOR_CONFIG }: AboutModalProps) {
  const dialogRef = useRef<HTMLElement>(null);
  const closingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  // Remember which image failed, so a new qrImage (or a new open) starts clean.
  const [failedImage, setFailedImage] = useState<string | null>(null);
  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useLayoutEffect(() => {
    dialogRef.current?.focus();
  }, []);

  function close(restoreFocus: boolean) {
    if (closingRef.current) return;
    closingRef.current = true;
    if (restoreFocus) {
      // The previous panel may already be unmounted, so target the footer trigger explicitly.
      document.querySelector<HTMLElement>(TRIGGER_SELECTOR)?.focus();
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
      if (e.target instanceof Node && !dialogRef.current?.contains(e.target)) close(false);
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

  const { reward, story, links } = config;
  const showReward = reward.enabled && failedImage !== reward.qrImage;
  const shownLinks = links.slice(0, MAX_LINKS);

  return (
    <div className={overlayClass()}>
      <section
        ref={dialogRef}
        className="kf-sheet kf-about"
        data-reward={showReward ? 'on' : 'off'}
        role="dialog"
        aria-modal="true"
        aria-labelledby="kf-about-title"
        aria-describedby="kf-about-story"
        tabIndex={-1}
      >
        <div className="kf-heading">
          <div className="kf-posture-head">
            <h2 id="kf-about-title">{config.aboutTitle}</h2>
            <p>{config.authorSignature}</p>
          </div>
          <IconButton icon="close" label={copy.close} onClick={(e) => close(e.detail === 0)} />
        </div>

        <div className="kf-about-body">
          <div className="kf-about-story" id="kf-about-story">
            <p className="kf-about-lead">{story[0]}</p>
            <p>{story[1]}</p>
            <div className="kf-about-note">
              <span className="kf-posture-badge">{copy.aboutNoteBadge}</span>
              <p>{story[2]}</p>
            </div>
            {shownLinks.length > 0 && (
              <nav className="kf-about-links" aria-label={copy.aboutLinks}>
                {shownLinks.map((link) => (
                  <a
                    key={`${link.label}\n${link.href}`}
                    className="kf-about-link"
                    href={link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={link.description}
                  >
                    {link.label}
                  </a>
                ))}
              </nav>
            )}
          </div>
          {showReward && (
            <div className="kf-about-reward">
              <div className="kf-about-qr">
                <img
                  src={reward.qrImage}
                  alt={copy.aboutQrAlt}
                  width={168}
                  height={168}
                  draggable={false}
                  decoding="async"
                  onError={() => setFailedImage(reward.qrImage)}
                />
              </div>
              <p className="kf-about-caption">{reward.caption}</p>
              <p className="kf-about-hint">{reward.hint}</p>
            </div>
          )}
        </div>

        <div className="kf-posture-footer">
          <span className="kf-posture-hint">{copy.aboutPrivacy}</span>
          <KfButton className="kf-primary" onClick={(e) => close(e.detail === 0)}>
            {copy.aboutBack}
          </KfButton>
        </div>
      </section>
    </div>
  );
}
