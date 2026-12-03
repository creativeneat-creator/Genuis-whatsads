export async function generateTikTokStickerPngDataUrl(params: {
  qrDataUrl: string;
  commentCode?: string | null;
  brandName?: string | null;
}): Promise<string> {
  const { qrDataUrl, commentCode, brandName } = params;
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Impossible de charger le QR Code pour le sticker.'));
    el.src = qrDataUrl;
  });

  const width = 420;
  const height = 500;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas non disponible.');

  // Keep transparent outer canvas so creators can overlay cleanly in CapCut / TikTok
  ctx.clearRect(0, 0, width, height);

  // Rounded dark translucent card badge
  const pad = 16;
  const cardW = width - pad * 2;
  const cardH = height - pad * 2;
  const radius = 34;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pad + radius, pad);
  ctx.lineTo(pad + cardW - radius, pad);
  ctx.quadraticCurveTo(pad + cardW, pad, pad + cardW, pad + radius);
  ctx.lineTo(pad + cardW, pad + cardH - radius);
  ctx.quadraticCurveTo(pad + cardW, pad + cardH, pad + cardW - radius, pad + cardH);
  ctx.lineTo(pad + radius, pad + cardH);
  ctx.quadraticCurveTo(pad, pad + cardH, pad, pad + cardH - radius);
  ctx.lineTo(pad, pad + radius);
  ctx.quadraticCurveTo(pad, pad, pad + radius, pad);
  ctx.closePath();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#10b981';
  ctx.stroke();
  ctx.restore();

  // Top headline
  ctx.fillStyle = '#34d399';
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('LIEN EN BIO ↗', width / 2, 66);

  if (brandName) {
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 17px sans-serif';
    const trimmedBrand = brandName.trim().slice(0, 26);
    ctx.fillText(trimmedBrand, width / 2, 95);
  }

  // White QR housing
  const qrSize = 250;
  const qrX = (width - qrSize) / 2;
  const qrY = 114;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(qrX - 12, qrY - 12, qrSize + 24, qrSize + 24);
  ctx.drawImage(img, qrX, qrY, qrSize, qrSize);

  // Bottom instruction + comment code
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('Scannez ou cliquez ma bio', width / 2, 412);

  if (commentCode) {
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 24px monospace';
    ctx.fillText(`CODE : ${commentCode}`, width / 2, 450);
  } else {
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 16px sans-serif';
    ctx.fillText('Offre vérifiée WhatsAds', width / 2, 450);
  }

  return canvas.toDataURL('image/png');
}

export async function downloadTikTokStickerPng(params: {
  qrDataUrl: string;
  commentCode?: string | null;
  brandName?: string | null;
}): Promise<void> {
  const pngUrl = await generateTikTokStickerPngDataUrl(params);
  const link = document.createElement('a');
  link.href = pngUrl;
  link.download = params.commentCode
    ? `sticker-tiktok-${params.commentCode.toLowerCase()}.png`
    : 'sticker-tiktok-whatsads.png';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
