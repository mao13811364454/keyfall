// CSS minification may serialize 0.30 as .3 and 360ms as .36s.
export function numericToken(css: CSSStyleDeclaration, name: string, unit: '' | 'ms' = '') {
  const raw = css.getPropertyValue(name).trim();
  const match = /^(\d*\.?\d+)(ms|s)?$/.exec(raw);
  const suffix = match?.[2] ?? '';
  if (!match || (unit === 'ms' ? !suffix : !!suffix))
    throw new Error('Invalid CSS token ' + name + ': ' + raw);
  const value = Number(match[1]) * (suffix === 's' ? 1000 : 1);
  if (!Number.isFinite(value)) throw new Error('Invalid CSS token ' + name + ': ' + raw);
  return value;
}
