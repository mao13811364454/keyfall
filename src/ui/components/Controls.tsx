import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Icon, type IconName } from '../icons';
export type KfButtonProps = ButtonHTMLAttributes<HTMLButtonElement>;
export function KfButton({ onClick, ...props }: KfButtonProps) {
  return (
    <button
      type="button"
      {...props}
      onClick={(event) => {
        const button = event.currentTarget;
        onClick?.(event);
        if (event.detail > 0) button.blur();
      }}
    />
  );
}
export function IconButton({
  icon,
  label,
  notice,
  ...props
}: KfButtonProps & { icon: IconName; label: string; notice?: boolean }) {
  return (
    <KfButton className="kf-icon" aria-label={label} title={label} {...props}>
      <Icon name={icon} />
      {notice && <i data-kf-notice-dot="" />}
    </KfButton>
  );
}
export interface Segment<T> {
  value: T;
  label: ReactNode;
  title?: string;
  badge?: 'perfect' | 'mastered';
}
export function SegmentedControl<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly Segment<T>[];
  value: T;
  onChange(value: T): void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="kf-segments">
      {options.map((item) => (
        <KfButton
          key={item.value}
          role="radio"
          aria-checked={item.value === value}
          title={item.title}
          data-badge={item.badge}
          onClick={() => onChange(item.value)}
        >
          {item.label}
        </KfButton>
      ))}
    </div>
  );
}
