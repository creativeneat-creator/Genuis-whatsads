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
      return {
        sent: false,
        error: data.message || `Erreur Twilio HTTP ${res.status}`,
      };
    }

    return {
      sent: true,
      messageId: data.sid,
    };
  } catch (err: unknown) {
    return {
      sent: false,
      error: err instanceof Error ? err.message : 'Échec de connexion au service Twilio SMS.',
    };
  }
}
