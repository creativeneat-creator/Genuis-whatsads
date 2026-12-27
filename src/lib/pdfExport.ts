/**
 * Escapes untrusted dynamic strings before embedding them in generated HTML documents.
 */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Prints HTML content cleanly to PDF using a hidden sandboxed iframe so it works inside
 * embedded/iFrame environments without triggering window.open popup blockers or script execution.
 */
export function exportHtmlToPdf(htmlOrTitle: string, bodyHtml?: string): void {
  const safeTitle = escapeHtml(htmlOrTitle);
  const cspMeta =
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src https: http: data: blob:;" />';

  const htmlContent =
    bodyHtml !== undefined
      ? `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    ${cspMeta}
    <title>${safeTitle}</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; padding: 24px; color: #0f172a; font-size: 12px; }
      h1 { color: #059669; font-size: 18px; margin-bottom: 12px; }
      h2 { color: #1e293b; font-size: 14px; margin-top: 16px; margin-bottom: 8px; }
      table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 11px; }
      th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
      th { background: #f1f5f9; }
    </style>
  </head>
  <body>
    <h1>${safeTitle}</h1>
    ${bodyHtml}
  </body>
</html>`
      : htmlOrTitle.includes('<head>')
        ? htmlOrTitle.replace('<head>', `<head>\n    ${cspMeta}`)
        : htmlOrTitle;

  const iframe = document.createElement('iframe');
  iframe.setAttribute('sandbox', 'allow-modals allow-same-origin');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    iframe.remove();
    return;
  }

  doc.open();
  doc.write(htmlContent);
  doc.close();

  const triggerPrint = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 2000);
    }
  };

  setTimeout(triggerPrint, 250);
}
