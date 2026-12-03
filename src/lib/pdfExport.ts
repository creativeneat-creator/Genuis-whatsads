/**
 * Prints HTML content cleanly to PDF using a hidden iframe so it works inside
 * sandboxed/iFrame environments without triggering window.open popup blockers.
 */
export function exportHtmlToPdf(htmlOrTitle: string, bodyHtml?: string): void {
  const htmlContent =
    bodyHtml !== undefined
      ? `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${htmlOrTitle}</title>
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
    <h1>${htmlOrTitle}</h1>
    ${bodyHtml}
  </body>
</html>`
      : htmlOrTitle;

  const iframe = document.createElement('iframe');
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
