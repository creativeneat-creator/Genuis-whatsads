import { getTwilioRuntimeConfig } from '../security/disposablePhone.service.ts';

export async function sendTwilioOtpSms(opts: {
  to: string;
  code: string;
  expiryMinutes?: number;
}): Promise<{ sent: boolean; simulated?: boolean; messageId?: string; error?: string }> {
  const twilio = getTwilioRuntimeConfig();
  const expiry = opts.expiryMinutes || 5;
  const messageBody = `WhatsAds : votre code de sécurité est ${opts.code}. Valable pendant ${expiry} minutes. Ne le partagez jamais.`;

  if (!twilio.enabled || !twilio.accountSid || !twilio.authToken) {
    return {
      sent: false,
      simulated: true,
      error: 'Twilio SMS non activé ou non configuré dans les réglages système.',
    };
  }

  const from = twilio.fromNumber || 'WhatsAds';

  try {
    const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilio.accountSid)}/Messages.json`;
    const params = new URLSearchParams();
    params.append('To', opts.to);
    params.append('From', from);
    params.append('Body', messageBody);

    const authHeader = 'Basic ' + Buffer.from(`${twilio.accountSid}:${twilio.authToken}`).toString('base64');

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
      signal: AbortSignal.timeout(8000), // 8 seconds timeout
    });

    const data = (await res.json()) as { sid?: string; message?: string; status?: string };
    if (!res.ok) {
      const rawMsg = typeof data.message === 'string' ? data.message : '';
      return {
        sent: false,
        error: /[àâäéèêëîïôöùûüç’]/i.test(rawMsg)
          ? rawMsg
          : `Échec de l’envoi du SMS via Twilio (HTTP ${res.status}).`,
      };
    }

    return {
      sent: true,
      messageId: data.sid,
    };
  } catch (err: unknown) {
    const raw = err instanceof Error ? err.message : '';
    return {
      sent: false,
      error: /[àâäéèêëîïôöùûüç’]/i.test(raw) ? raw : 'Échec de connexion au service Twilio SMS.',
    };
  }
}
