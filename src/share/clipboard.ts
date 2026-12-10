export type CopyUrlStatus = 'copied' | 'fallback_manual';

export interface CopyUrlResult {
  readonly status: CopyUrlStatus;
  readonly url: string;
}

export async function copyCurrentUrl(
  url?: string,
  options?: { readonly signal?: AbortSignal },
): Promise<CopyUrlResult> {
  const targetUrl = url ?? globalThis.window?.location.href ?? '';
  const fallback: CopyUrlResult = { status: 'fallback_manual', url: targetUrl };
  const signal = options?.signal;
  if (!targetUrl || signal?.aborted) return fallback;

  const copied: CopyUrlResult = { status: 'copied', url: targetUrl };
  try {
    const clipboard = globalThis.navigator?.clipboard;
    if (typeof clipboard?.writeText === 'function') {
      await clipboard.writeText(targetUrl);
      return copied;
    }
  } catch {
    // A browser can reject clipboard access even after a user gesture.
  }
  if (signal?.aborted) return fallback;

  try {
    const focused = document.activeElement;
    const field = document.createElement('textarea');
    try {
      field.value = targetUrl;
      field.readOnly = true;
      field.style.cssText = 'position:fixed;top:0;left:-9999px;';
      document.body.append(field);
      field.focus({ preventScroll: true });
      field.select();
      field.setSelectionRange(0, targetUrl.length);
      return document.execCommand?.('copy') ? copied : fallback;
    } finally {
      field.remove();
      if (focused instanceof HTMLElement && document.activeElement !== focused) {
        focused.focus({ preventScroll: true });
      }
    }
  } catch {
    return fallback;
  }
}
