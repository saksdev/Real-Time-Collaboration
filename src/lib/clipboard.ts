/**
 * Copies text to the clipboard with an execCommand fallback for non-HTTPS LAN origins.
 */
export async function copyTextSafe(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof window !== 'undefined' && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }

  if (typeof document === 'undefined') {
    throw new Error('Clipboard is unavailable outside a browser context');
  }

  const textArea = document.createElement('textarea');
  textArea.value = text;
  textArea.setAttribute('readonly', '');
  textArea.style.position = 'fixed';
  textArea.style.left = '-9999px';
  textArea.style.top = '-9999px';
  document.body.appendChild(textArea);
  textArea.focus();
  textArea.select();

  try {
    const ok = document.execCommand('copy');
    if (!ok) {
      throw new Error('Clipboard copy command failed');
    }
  } finally {
    document.body.removeChild(textArea);
  }
}
