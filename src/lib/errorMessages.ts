export type WebAuthnErrorContext = 'login' | 'register' | 'finance';

function extractRawErrorText(err: unknown): string {
  if (typeof err === 'string') return err.trim();
  if (err && typeof err === 'object') {
    const rec = err as { message?: unknown; error?: unknown; name?: unknown };
    if (typeof rec.message === 'string' && rec.message.trim()) return rec.message.trim();
    if (typeof rec.error === 'string' && rec.error.trim()) return rec.error.trim();
    if (typeof rec.name === 'string' && rec.name.trim()) return rec.name.trim();
  }
  return '';
}

function getErrorName(err: unknown): string {
  if (err && typeof err === 'object' && 'name' in err) {
    return String((err as { name?: unknown }).name || '').trim();
  }
  return '';
}

function containsFrenchAccentOrWord(text: string): boolean {
  return (
    /[àâäéèêëîïôöùûüçœæ’]/i.test(text) ||
    /\b(veuillez|impossible|invalide|introuvable|expir[ée]e?|refus[ée]e?|interdit|autoris[ée]e?|authentification|mot de passe|identifiants|vérification|adresse|numéro|compte|session|campagne|solde|montant|retrait|clé|requise?|manquante?|incorrecte?|annulée?|erreur)\b/i.test(
      text
    )
  );
}

export function formatWebAuthnError(err: unknown, context: WebAuthnErrorContext = 'login'): string {
  const name = getErrorName(err).toLowerCase();
  const raw = extractRawErrorText(err);
  const lower = raw.toLowerCase();

  if (
    name === 'notallowederror' ||
    lower.includes('notallowederror') ||
    lower.includes('timed out or was not allowed') ||
    lower.includes('privacy-considerations-client') ||
    lower.includes('not allowed') ||
    lower.includes('user cancelled') ||
    lower.includes('user canceled')
  ) {
    if (context === 'register') {
      return 'Enregistrement Passkey / Biométrie annulé, expiré ou non autorisé sur cet appareil.';
    }
    if (context === 'finance') {
      return 'Validation biométrique Passkey annulée, expirée ou non autorisée sur cet appareil.';
    }
    return 'Connexion par Passkey / Biométrie annulée, expirée ou non autorisée sur cet appareil.';
  }

  if (
    name === 'notsupportederror' ||
    lower.includes('notsupportederror') ||
    lower.includes('not supported') ||
    lower.includes('webauthn is not supported')
  ) {
    return 'L’authentification Passkey / Biométrie (FIDO2) n’est pas prise en charge par ce navigateur ou cet appareil.';
  }

  if (
    name === 'securityerror' ||
    lower.includes('securityerror') ||
    lower.includes('invalid domain') ||
    lower.includes('secure context') ||
    lower.includes('rpid') ||
    lower.includes('unexpected authentication response origin') ||
    lower.includes('unexpected registration response origin') ||
    lower.includes('unexpected rp id')
  ) {
    return 'Contexte de sécurité incompatible avec Passkey : utilisez une adresse HTTPS valide ou connectez-vous avec votre mot de passe.';
  }

  if (
    name === 'invalidstateerror' ||
    lower.includes('invalidstateerror') ||
    lower.includes('previously registered') ||
    lower.includes('already registered')
  ) {
    return 'Cette clé de sécurité ou Passkey est déjà enregistrée sur ce compte.';
  }

  if (name === 'aborterror' || lower.includes('aborterror') || lower.includes('aborted')) {
    return 'Opération Passkey / Biométrie interrompue.';
  }

  if (name === 'unknownerror' || lower.includes('unknownerror')) {
    return 'Erreur technique lors de l’accès au capteur biométrique ou à la clé de sécurité.';
  }

  if (
    lower.includes('w3.org/tr/webauthn') ||
    lower.includes('authenticator') ||
    lower.includes('credential') ||
    lower.includes('challenge')
  ) {
    if (context === 'register') {
      return 'Impossible d’enregistrer la clé biométrique Passkey. Vérifiez votre appareil et réessayez.';
    }
    if (context === 'finance') {
      return 'Vérification biométrique Passkey refusée ou expirée.';
    }
    return 'Connexion par Passkey / Biométrie impossible ou expirée. Utilisez votre mot de passe ou réessayez.';
  }

  const fallback =
    context === 'register'
      ? 'Enregistrement Passkey / Biométrie annulé ou refusé.'
      : context === 'finance'
      ? 'Vérification biométrique Passkey annulée ou refusée.'
      : 'Connexion par Passkey / Biométrie annulée ou refusée.';

  return toFrenchErrorMessage(err, fallback);
}

export function toFrenchErrorMessage(
  err: unknown,
  fallback = 'Une erreur est survenue. Veuillez réessayer.'
): string {
  const raw = extractRawErrorText(err);
  if (!raw) return fallback;

  const lower = raw.toLowerCase();

  // Never leak raw HTML gateway pages (e.g. Render/Cloudflare 502/503 HTML containing typographic ’)
  if (
    /^\s*(<!doctype|<html|<head|<body|<style|<script)/i.test(raw) ||
    /<\/?(html|head|body|style|script|div|section|main|header|footer|h1|p)\b[^>]*>/i.test(raw) ||
    (raw.length > 700 && (lower.includes('<html') || lower.includes('<!doctype') || lower.includes('502 bad gateway')))
  ) {
    return fallback;
  }

  // Browser WebAuthn patterns
  if (
    lower.includes('w3.org/tr/webauthn') ||
    lower.includes('timed out or was not allowed') ||
    lower.includes('notallowederror')
  ) {
    return formatWebAuthnError(err, 'login');
  }

  // Browser Fetch / Network / Timeout / JSON parsing errors
  if (
    lower === 'failed to fetch' ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network error') ||
    lower.includes('network request failed') ||
    lower.includes('load failed') ||
    lower.includes('err_network') ||
    lower.includes('internet disconnected')
  ) {
    return 'Connexion au serveur impossible. Vérifiez votre connexion internet et réessayez.';
  }

  if (lower.includes('aborted') || lower.includes('the user aborted a request') || lower.includes('timeout')) {
    return 'Le délai d’attente de la requête a expiré. Veuillez réessayer.';
  }

  if (
    lower.includes('unexpected token') ||
    lower.includes('is not valid json') ||
    lower.includes('unexpected end of json') ||
    lower.includes('json.parse')
  ) {
    return 'Réponse invalide reçue du serveur. Veuillez réessayer.';
  }

  // OAuth / External provider errors
  if (lower.includes('access_denied') || lower.includes('user denied') || lower.includes('popup_closed')) {
    return 'Autorisation refusée ou annulée par l’utilisateur.';
  }
  if (lower.includes('redirect_uri_mismatch')) {
    return 'Configuration OAuth incohérente (URL de redirection non autorisée).';
  }
  if (lower.includes('invalid_client') || lower.includes('unauthorized_client')) {
    return 'Identifiants OAuth du fournisseur invalides ou non autorisés.';
  }
  if (lower.includes('invalid_grant') || lower.includes('expired_token') || lower.includes('invalid token')) {
    return 'Jeton d’authentification invalide ou expiré. Veuillez recommencer.';
  }

  // Common HTTP / Auth / Server English strings
  if (lower === 'unauthorized' || lower === 'invalid credentials' || lower === 'authentication required') {
    return 'Authentification requise ou identifiants incorrects.';
  }
  if (lower === 'forbidden' || lower === 'access denied') {
    return 'Accès refusé : permissions insuffisantes.';
  }
  if (lower === 'not found') {
    return 'Ressource introuvable.';
  }
  if (lower === 'too many requests') {
    return 'Trop de requêtes. Veuillez patienter quelques instants.';
  }
  if (lower === 'internal server error') {
    return 'Erreur interne du serveur WhatsAds.';
  }
  if (lower === 'bad gateway' || lower === 'service unavailable' || lower === 'gateway timeout') {
    return 'Service temporairement indisponible. Veuillez réessayer dans un instant.';
  }

  // SMTP / Twilio / Node system errors
  if (
    lower.includes('econnrefused') ||
    lower.includes('enotfound') ||
    lower.includes('etimedout') ||
    lower.includes('econnreset') ||
    lower.includes('greeting never received') ||
    lower.includes('invalid login') ||
    lower.includes('authentication failed')
  ) {
    return 'Impossible de contacter le service externe (SMTP/SMS/API). Veuillez réessayer plus tard.';
  }

  // If it's already in French or is an explicit provider diagnostic (e.g. FLUX HTTP 422 ...), preserve it
  if (containsFrenchAccentOrWord(raw) || /^(?:flux|wan|gemini|ffmpeg|imagemagick)\b/i.test(raw)) {
    return raw;
  }

  // Catch any residual raw English error sentences
  if (
    /^(error:|typeerror:|syntaxerror:|rangeerror:|referenceerror:|sqlite|http \d{3})/i.test(raw) ||
    /\b(the |is |was |were |are |not |failed|invalid|missing|required|denied|expired|cannot|could not|unable to|unknown|unexpected|unauthorized|forbidden|timeout)\b/i.test(
      raw
    )
  ) {
    return fallback;
  }

  return raw;
}
