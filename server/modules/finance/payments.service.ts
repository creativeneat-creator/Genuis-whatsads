import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { getDb, withTransaction } from '../../db/client.ts';
import { postDoubleEntryTransaction, depositToAdvertiserWallet, type LedgerPosting } from './ledger.service.ts';
import { ensureUserWallet } from '../identity/auth.service.ts';
import { sendNotification } from '../notifications/notifications.service.ts';
import { logAudit } from '../audit/audit.service.ts';
import { decryptSensitivePii, encryptSensitivePii, maskSensitiveAccount } from '../security/piiCrypto.ts';
import { checkWithdrawalAnomaly } from './anomaly.service.ts';
import { resolvePublicBaseUrl } from '../site/siteConfig.service.ts';
import {
  convertCurrencyMinor,
  formatSmartCurrencyAmount,
  getCurrencyPricingPolicy,
  normalizeCurrencyCode,
} from './currencyPricing.service.ts';

function getFeexPayRuntimeConfig() {
  let dbApiKey = '';
  let dbShopId = '';
  let dbWebhookSecret = '';
  let dbSandbox = '';
  try {
    const db = getDb();
    const rows = db
      .prepare("SELECT key, value FROM system_settings WHERE key IN ('feexpay_api_key', 'feexpay_shop_id', 'feexpay_webhook_secret', 'feexpay_sandbox')")
      .all() as Array<{ key: string; value: string }>;
    const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    dbApiKey = decryptSensitivePii(map.feexpay_api_key);
    dbShopId = (map.feexpay_shop_id || '').trim();
    dbWebhookSecret = decryptSensitivePii(map.feexpay_webhook_secret);
    dbSandbox = (map.feexpay_sandbox || '').trim();
  } catch {
    // ignore transient DB init
  }

  const apiKey = dbApiKey || process.env.FEEXPAY_API_KEY?.trim() || '';
  const shopId = dbShopId || process.env.FEEXPAY_SHOP_ID?.trim() || '';
  const webhookSecret = dbWebhookSecret || process.env.FEEXPAY_WEBHOOK_SECRET?.trim() || '';
  const configured = Boolean(apiKey && shopId);
  const sandboxFlag = dbSandbox === 'true' || process.env.FEEXPAY_SANDBOX === 'true';
  const isSandbox = !configured || apiKey.startsWith('test_') || sandboxFlag;
  const baseUrl = isSandbox ? 'https://sandbox-api.feexpay.me' : (process.env.FEEXPAY_BASE_URL || 'https://api.feexpay.me');

  return { apiKey, shopId, webhookSecret, configured, isSandbox, baseUrl };
}

export function getPaymentProvidersStatus() {
  const feex = getFeexPayRuntimeConfig();
  const isProduction = process.env.NODE_ENV === 'production';

  return {
    feexpay: {
      configured: feex.configured,
      isSandbox: feex.isSandbox,
      sandboxAutoConfirmAllowed: !isProduction && feex.isSandbox,
      environment: process.env.NODE_ENV || 'development',
      apiVersion: 'v2',
      docsUrl: 'https://docs.feexpay.me/?section=api-rest-integrations&version=v2',
      endpoint: feex.baseUrl,
      webhookVerificationConfigured: Boolean(feex.webhookSecret),
      status: feex.configured ? 'ready' : 'sandbox_ready',
    },
    walletconnectOnChain: {
      configured: true,
      mode: 'manual_tx_verification',
      requiresAdminReconciliation: true,
      supportedChains: ['Polygon (137)', 'BSC (56)', 'Base (8453)'],
      zeroSeedPhrasePolicy: true,
    },
  };
}

export function verifyFeexPayWebhookSignature(rawBody: string, signatureHeader: string | undefined): boolean {
  const secret = getFeexPayRuntimeConfig().webhookSecret;
  if (!secret || !signatureHeader) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(signatureHeader.trim());
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export interface PayoutPreferenceRecord {
  methodType: string;
  provider: string;
  account: string;
  accountMasked: string;
  accountName: string;
  encryptedAtRest: boolean;
  updatedAt: string | null;
}

export function getUserPayoutPreference(userId: string): PayoutPreferenceRecord | null {
  const db = getDb();
  const row = db
    .prepare(`
      SELECT
        COALESCE(u.payout_method_type, pp.payout_method_type) as method_type,
        COALESCE(u.payout_provider, pp.payout_provider) as provider,
        COALESCE(u.payout_account_encrypted, pp.payout_account_encrypted) as account_encrypted,
        COALESCE(u.payout_account, pp.payout_account) as account,
        COALESCE(u.payout_account_name, pp.payout_account_name) as account_name,
        COALESCE(u.payout_updated_at, pp.payout_updated_at) as updated_at
      FROM users u
      LEFT JOIN publisher_profiles pp ON pp.user_id = u.id
      WHERE u.id = ?
    `)
    .get(userId) as
    | {
        method_type: string | null;
        provider: string | null;
        account_encrypted: string | null;
        account: string | null;
        account_name: string | null;
        updated_at: string | null;
      }
    | undefined;

  if (!row || (!row.provider && !row.account && !row.account_encrypted && !row.method_type)) {
    return null;
  }

  const decrypted = row.account_encrypted ? decryptSensitivePii(row.account_encrypted) : '';
  const resolvedAccount = decrypted || row.account || '';

  return {
    methodType: row.method_type || 'mobile_money',
    provider: row.provider || '',
    account: resolvedAccount,
    accountMasked: maskSensitiveAccount(resolvedAccount),
    accountName: row.account_name || '',
    encryptedAtRest: Boolean(row.account_encrypted),
    updatedAt: row.updated_at || null,
  };
}

export function upsertUserPayoutPreference(
  userId: string,
  pref: {
    methodType?: string;
    provider?: string;
    account?: string;
    accountName?: string;
  }
): PayoutPreferenceRecord {
  const methodType = String(pref.methodType || 'mobile_money').trim().slice(0, 50) || 'mobile_money';
  const provider = String(pref.provider || '').trim().slice(0, 120);
  const rawAccount = String(pref.account || '').trim().slice(0, 180);
  const accountName = String(pref.accountName || '').trim().slice(0, 120);

  if (!provider) {
    throw new Error('Veuillez sélectionner ou préciser l’opérateur / mode de paiement.');
  }
  if (!rawAccount || rawAccount.length < 3) {
    throw new Error('Veuillez saisir le numéro Mobile Money, IBAN/RIB ou compte de destination.');
  }

  // If user resubmitted the masked value without editing, preserve existing decrypted account if available
  const existing = rawAccount.includes('****') ? getUserPayoutPreference(userId) : null;
  const plainAccount = existing?.account || rawAccount;
  const encryptedAccount = encryptSensitivePii(plainAccount);
  const maskedAccount = maskSensitiveAccount(plainAccount);

  const now = new Date().toISOString();
  withTransaction((database) => {
    database
      .prepare(`
        UPDATE users
        SET payout_method_type = ?, payout_provider = ?, payout_account = ?, payout_account_encrypted = ?, payout_account_name = ?, payout_updated_at = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(methodType, provider, maskedAccount, encryptedAccount, accountName || null, now, now, userId);

    database
      .prepare(`
        UPDATE publisher_profiles
        SET payout_method_type = ?, payout_provider = ?, payout_account = ?, payout_account_encrypted = ?, payout_account_name = ?, payout_updated_at = ?, updated_at = ?
        WHERE user_id = ?
      `)
      .run(methodType, provider, maskedAccount, encryptedAccount, accountName || null, now, now, userId);
  });

  return {
    methodType,
    provider,
    account: plainAccount,
    accountMasked: maskedAccount,
    accountName,
    encryptedAtRest: true,
    updatedAt: now,
  };
}

export function parsePaymentMethodRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    provider_type: String(row.provider_type),
    gateway_provider: String(row.gateway_provider || 'feexpay'),
    supported_countries: JSON.parse(String(row.supported_countries_json || '["ALL"]')) as string[],
    supported_currencies: JSON.parse(String(row.supported_currencies_json || '["XOF"]')) as string[],
    account_details: row.account_details ? String(row.account_details) : null,
    instructions: row.instructions ? String(row.instructions) : null,
    fee_percent: Number(row.fee_percent || 0),
    min_amount_minor: Number(row.min_amount_minor || 0),
    max_amount_minor: Number(row.max_amount_minor || 0),
    sort_order: Number(row.sort_order || 0),
    active: Number(row.active || 0) === 1,
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  };
}

export function listActiveAdvertiserPaymentMethods(countryCode?: string, currency?: string) {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM advertiser_payment_methods WHERE active = 1 ORDER BY sort_order ASC, name ASC')
    .all() as Array<Record<string, unknown>>;

  const cc = countryCode ? countryCode.trim().toUpperCase() : null;
  const cur = currency ? currency.trim().toUpperCase() : null;

  return rows
    .map(parsePaymentMethodRow)
    .filter((m) => {
      if (cc && m.supported_countries.length > 0 && !m.supported_countries.includes('ALL') && !m.supported_countries.includes(cc)) {
        return false;
      }
      if (cur && m.supported_currencies.length > 0 && !m.supported_currencies.includes('ALL') && !m.supported_currencies.includes(cur)) {
        return false;
      }
      return true;
    });
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function luhnCheck(digits: string): boolean {
  if (!/^\d{13,19}$/.test(digits)) return false;
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number(digits[i]);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

function isValidCardExpiry(expiry: string): boolean {
  const match = expiry.trim().match(/^(\d{2})\/(\d{2,4})$/);
  if (!match) return false;
  const month = Number(match[1]);
  const rawYear = Number(match[2]);
  const year = match[2].length === 2 ? 2000 + rawYear : rawYear;
  if (month < 1 || month > 12) return false;
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  return year > currentYear || (year === currentYear && month >= currentMonth);
}

const FEEXPAY_OPERATOR_ENDPOINTS: Record<string, string> = {
  mtn: '/api/transactions/public/requesttopay/mtn',
  moov: '/api/transactions/public/requesttopay/moov',
  celtiis_bj: '/api/transactions/public/requesttopay/celtiis_bj',
  mtn_ci: '/api/transactions/public/requesttopay/mtn_ci',
  moov_ci: '/api/transactions/public/requesttopay/moov_ci',
  orange_ci: '/api/transactions/public/requesttopay/orange_ci',
  wave_ci: '/api/transactions/public/requesttopay/wave_ci',
  tmoney_tg: '/api/transactions/public/requesttopay/tmoney',
  moov_tg: '/api/transactions/public/requesttopay/moov_tg',
  orange_sn: '/api/transactions/public/requesttopay/orange_sn',
  wave_sn: '/api/transactions/public/requesttopay/wave_sn',
  free_sn: '/api/transactions/public/requesttopay/free_sn',
};

export async function initiateDeposit(params: {
  userId: string;
  countryCode: string;
  currency: string;
  amountMinor: number;
  provider?: string;
  paymentMode?: 'mobile_money' | 'card' | 'bank_transfer' | 'walletconnect_onchain';
  paymentMethodId?: string;
  operator?: string;
  phoneNumber?: string;
  fullName?: string;
  email?: string;
  cardHolder?: string;
  cardNumber?: string;
  cardLast4?: string;
  cardBrand?: string;
  cardExpiry?: string;
  cardCvv?: string;
  bankName?: string;
  accountHolder?: string;
  transferReference?: string;
  transferDate?: string;
  campaignId?: string;
  idempotencyKey: string;
  txHash?: string;
  chainId?: number;
  autoConfirmInSandbox?: boolean;
}) {
  if (!Number.isInteger(params.amountMinor) || params.amountMinor <= 0) {
    throw new Error('Le montant du dépôt doit être un entier positif.');
  }

  const db = getDb();
  let resolvedProvider = params.provider || '';
  let resolvedMethodId: string | null = null;
  let resolvedMethodName: string | null = null;
  let providerType = params.paymentMode || 'mobile_money';

  if (params.paymentMethodId) {
    const methodRow = db
      .prepare('SELECT * FROM advertiser_payment_methods WHERE id = ? AND active = 1')
      .get(params.paymentMethodId) as Record<string, unknown> | undefined;

    if (!methodRow) {
      throw new Error('Mode de paiement sélectionné introuvable ou désactivé par l’administrateur.');
    }
    const method = parsePaymentMethodRow(methodRow);
    const depositCurrency = normalizeCurrencyCode(params.currency);
    const minInDepositCurrency =
      method.min_amount_minor > 0
        ? convertCurrencyMinor(method.min_amount_minor, 'XOF', depositCurrency)
        : 0;
    const maxInDepositCurrency =
      method.max_amount_minor > 0
        ? convertCurrencyMinor(method.max_amount_minor, 'XOF', depositCurrency)
        : 0;
    if (minInDepositCurrency > 0 && params.amountMinor < minInDepositCurrency) {
      throw new Error(
        `Le montant minimum pour ${method.name} est de ${formatSmartCurrencyAmount(minInDepositCurrency, depositCurrency)}.`
      );
    }
    if (maxInDepositCurrency > 0 && params.amountMinor > maxInDepositCurrency) {
      throw new Error(
        `Le montant maximum pour ${method.name} est de ${formatSmartCurrencyAmount(maxInDepositCurrency, depositCurrency)}.`
      );
    }

    resolvedProvider = method.gateway_provider || 'feexpay';
    resolvedMethodId = method.id;
    resolvedMethodName = method.name;
    if (!params.paymentMode) {
      providerType = method.provider_type === 'bank_transfer' ? 'bank_transfer' : method.provider_type === 'card' ? 'card' : 'mobile_money';
    }
  } else {
    if (!resolvedProvider) {
      resolvedProvider = providerType === 'bank_transfer' ? 'manual_bank' : 'feexpay';
    }
    if (resolvedProvider !== 'feexpay' && resolvedProvider !== 'walletconnect_onchain' && resolvedProvider !== 'manual_bank') {
      throw new Error('Prestataire de paiement non supporté. Utilisez FeexPay ou Virement Bancaire.');
    }
  }

  const effectiveMode =
    resolvedProvider === 'manual_bank' || providerType === 'bank_transfer'
      ? 'bank_transfer'
      : providerType === 'card'
      ? 'card'
      : resolvedProvider === 'walletconnect_onchain'
      ? 'walletconnect_onchain'
      : 'mobile_money';

  // Strict server-side validation of required mode-specific fields
  const cleanPhone = (params.phoneNumber || '').replace(/\D/g, '');
  const payerEmail = (params.email || '').trim();
  const payerName = (params.fullName || '').trim();
  const operatorKey = (params.operator || '').trim().toLowerCase();

  let sanitizedCardLast4: string | null = null;
  let sanitizedCardBrand: string | null = null;

  if (effectiveMode === 'mobile_money') {
    if (!operatorKey) {
      throw new Error('Veuillez sélectionner votre opérateur Mobile Money (MTN, Moov, Celtiis, Orange ou Wave).');
    }
    if (cleanPhone.length < 8 || cleanPhone.length > 15) {
      throw new Error('Numéro Mobile Money invalide. Saisissez un numéro valide avec indicatif ou 8 à 12 chiffres.');
    }
    if (payerName.length < 3) {
      throw new Error('Le nom complet du titulaire du compte Mobile Money est obligatoire.');
    }
    if (!isValidEmail(payerEmail)) {
      throw new Error('Une adresse e-mail valide est requise pour le reçu FeexPay.');
    }
    resolvedMethodName = resolvedMethodName || `FeexPay · Mobile Money (${operatorKey.toUpperCase()})`;
  } else if (effectiveMode === 'card') {
    const cardHolder = (params.cardHolder || '').trim();
    const rawCardDigits = (params.cardNumber || '').replace(/\D/g, '');
    const explicitLast4 = (params.cardLast4 || '').replace(/\D/g, '');
    const cardExpiry = (params.cardExpiry || '').trim();
    const cardCvv = (params.cardCvv || '').replace(/\D/g, '');

    if (cardHolder.length < 3) {
      throw new Error('Le nom du titulaire inscrit sur la carte est obligatoire.');
    }
    if (rawCardDigits.length > 0) {
      if (!luhnCheck(rawCardDigits)) {
        throw new Error('Le numéro de carte bancaire est invalide (vérifiez les 16 chiffres).');
      }
      if (cardCvv.length < 3 || cardCvv.length > 4) {
        throw new Error('Code de sécurité CVV invalide (3 ou 4 chiffres).');
      }
      sanitizedCardLast4 = rawCardDigits.slice(-4);
      sanitizedCardBrand = rawCardDigits.startsWith('4') ? 'Visa' : rawCardDigits.startsWith('5') || rawCardDigits.startsWith('2') ? 'Mastercard' : 'Carte';
    } else if (/^\d{4}$/.test(explicitLast4)) {
      sanitizedCardLast4 = explicitLast4;
      sanitizedCardBrand = (params.cardBrand || 'Carte').trim().slice(0, 24) || 'Carte';
    } else {
      throw new Error('Les informations de carte (4 derniers chiffres ou jeton 3D-Secure) sont obligatoires.');
    }
    if (!isValidCardExpiry(cardExpiry)) {
      throw new Error('Date d’expiration invalide ou carte expirée (format MM/AA).');
    }
    if (!isValidEmail(payerEmail)) {
      throw new Error('Une adresse e-mail valide est obligatoire pour l’authentification 3D-Secure FeexPay.');
    }
    resolvedMethodName = resolvedMethodName || `FeexPay · Carte ${sanitizedCardBrand} (•••• ${sanitizedCardLast4})`;
  } else if (effectiveMode === 'bank_transfer') {
    const bankName = (params.bankName || '').trim();
    const accountHolder = (params.accountHolder || '').trim();
    const transferRef = (params.transferReference || '').trim();
    const transferDate = (params.transferDate || '').trim();

    if (bankName.length < 2) {
      throw new Error('Le nom de votre banque émettrice est obligatoire.');
    }
    if (accountHolder.length < 3) {
      throw new Error('Le nom du titulaire du compte émetteur est obligatoire.');
    }
    if (transferRef.length < 4) {
      throw new Error('La référence / numéro d’ordre de virement est obligatoire (min. 4 caractères).');
    }
    if (!transferDate) {
      throw new Error('La date d’exécution du virement est obligatoire.');
    }
    if (!isValidEmail(payerEmail)) {
      throw new Error('Une adresse e-mail de notification comptable valide est obligatoire.');
    }
    resolvedMethodName = resolvedMethodName || `Virement Bancaire (${bankName})`;
  } else if (effectiveMode === 'walletconnect_onchain') {
    const cleanTxHash = (params.txHash || '').trim();
    if (cleanTxHash.length < 10) {
      throw new Error('Référence ou hash de transaction crypto (TxHash) obligatoire (min. 10 caractères).');
    }
    resolvedMethodName = resolvedMethodName || 'Transfert Crypto (TxHash — validation trésorerie)';
  }

  const compliance = db
    .prepare('SELECT feexpay_supported, crypto_allowed FROM countries_compliance WHERE country_code = ?')
    .get(params.countryCode.toUpperCase()) as { feexpay_supported: number; crypto_allowed: number } | undefined;

  if (resolvedProvider === 'feexpay' && compliance && compliance.feexpay_supported === 0 && !resolvedMethodId && effectiveMode === 'mobile_money') {
    throw new Error(`FeexPay Mobile Money n’est pas activé pour le pays ${params.countryCode}.`);
  }
  if (resolvedProvider === 'walletconnect_onchain' && compliance && compliance.crypto_allowed === 0) {
    throw new Error(`Les paiements Web3/Crypto ne sont pas autorisés pour le pays ${params.countryCode} selon la matrice de conformité.`);
  }

  const existing = db
    .prepare('SELECT id, status FROM payments WHERE idempotency_key = ?')
    .get(params.idempotencyKey) as { id: string; status: string } | undefined;
  if (existing) {
    return { paymentId: existing.id, status: existing.status, deduplicated: true };
  }

  const paymentId = randomUUID();
  const now = new Date().toISOString();
  const feexCfg = getFeexPayRuntimeConfig();
  const feexApiKey = feexCfg.apiKey;
  const feexShopId = feexCfg.shopId;
  const feexpayConfigured = feexCfg.configured;
  const isSandbox = feexCfg.isSandbox;
  const feexBaseUrl = feexCfg.baseUrl;

  let feexReference: string | null = null;
  let paymentUrl: string | null = null;
  let externalMessage: string | null = null;

  // FeexPay REST API v2 Integration (https://docs.feexpay.me/?section=api-rest-integrations&version=v2)
  if (resolvedProvider === 'feexpay' && feexpayConfigured && (effectiveMode === 'mobile_money' || effectiveMode === 'card')) {
    try {
      const nameParts = (effectiveMode === 'card' ? (params.cardHolder || '') : payerName).trim().split(/\s+/);
      const firstName = nameParts[0] || 'Client';
      const lastName = nameParts.slice(1).join(' ') || 'WhatsAds';

      const endpointPath =
        effectiveMode === 'mobile_money' && operatorKey && FEEXPAY_OPERATOR_ENDPOINTS[operatorKey]
          ? FEEXPAY_OPERATOR_ENDPOINTS[operatorKey]
          : '/api/transactions/public/requesttopay/init';

      const feexPayload: Record<string, unknown> = {
        shop: feexShopId,
        amount: params.amountMinor,
        phoneNumber: effectiveMode === 'mobile_money' ? cleanPhone : undefined,
        firstName,
        lastName,
        email: payerEmail,
        custom_id: paymentId,
        description: `WhatsAds Campagne / Depot ${params.amountMinor} ${params.currency}`,
        callback_info: JSON.stringify({
          userId: params.userId,
          paymentId,
          campaignId: params.campaignId || null,
          mode: effectiveMode,
        }),
        callback_url: `${resolvePublicBaseUrl()}/api/v1/finance/webhooks/feexpay`,
        return_url: `${resolvePublicBaseUrl()}/`,
      };

      const resp = await fetch(`${feexBaseUrl}${endpointPath}`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${feexApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(feexPayload),
        signal: AbortSignal.timeout(12000),
      });

      const rawRespText = await resp.text();
      let respJson: Record<string, unknown> = {};
      try {
        respJson = rawRespText ? (JSON.parse(rawRespText) as Record<string, unknown>) : {};
      } catch {
        respJson = {};
      }

      if (!resp.ok) {
        const apiErr =
          (typeof respJson.message === 'string' && respJson.message) ||
          (typeof respJson.error === 'string' && respJson.error) ||
          rawRespText.slice(0, 180) ||
          `HTTP ${resp.status}`;
        throw new Error(`La passerelle de paiement a refusé la demande (${resp.status}) : ${apiErr}`);
      }

      feexReference =
        respJson.reference || respJson.ref || respJson.id
          ? String(respJson.reference || respJson.ref || respJson.id)
          : null;
      paymentUrl =
        respJson.payment_url || respJson.url ? String(respJson.payment_url || respJson.url) : null;
      externalMessage = respJson.message
        ? String(respJson.message)
        : 'Demande de paiement transmise avec succès.';
    } catch (err: unknown) {
      if (err instanceof Error && err.message.startsWith('La passerelle de paiement a refusé')) {
        throw err;
      }
      throw new Error(
        `Impossible de contacter la passerelle de paiement : ${err instanceof Error ? err.message : 'Erreur réseau'}`
      );
    }
  }

  // Note: NEVER persist full cardNumber or cardCvv (PCI-DSS compliance)
  const safeMetadata = {
    countryCode: params.countryCode,
    paymentMode: effectiveMode,
    operator: effectiveMode === 'mobile_money' ? operatorKey : null,
    phoneNumber: effectiveMode === 'mobile_money' ? cleanPhone : null,
    fullName: effectiveMode === 'mobile_money' ? payerName : null,
    email: payerEmail || null,
    cardHolder: effectiveMode === 'card' ? (params.cardHolder || '').trim() : null,
    cardLast4: sanitizedCardLast4,
    cardBrand: sanitizedCardBrand,
    bankName: effectiveMode === 'bank_transfer' ? (params.bankName || '').trim() : null,
    accountHolder: effectiveMode === 'bank_transfer' ? (params.accountHolder || '').trim() : null,
    transferReference: effectiveMode === 'bank_transfer' ? (params.transferReference || '').trim() : null,
    transferDate: effectiveMode === 'bank_transfer' ? (params.transferDate || '').trim() : null,
    campaignId: params.campaignId || null,
    chainId: params.chainId ?? null,
    paymentMethodId: resolvedMethodId,
    paymentMethodName: resolvedMethodName,
    providerType: effectiveMode,
    providerConfigured: resolvedProvider === 'feexpay' ? feexpayConfigured : true,
    feexBaseUrl,
    isSandbox,
    paymentUrl,
  };

  db.prepare(`
    INSERT INTO payments (
      id, user_id, provider, payment_method_id, payment_method_name,
      external_ref, idempotency_key, currency, amount_minor, status, metadata_json, created_at, confirmed_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, NULL)
  `).run(
    paymentId,
    params.userId,
    resolvedProvider,
    resolvedMethodId,
    resolvedMethodName,
    feexReference || (effectiveMode === 'bank_transfer' ? (params.transferReference || '').trim() : null) || params.txHash || null,
    params.idempotencyKey,
    params.currency,
    params.amountMinor,
    JSON.stringify(safeMetadata),
    now
  );

  // Notify finance admins when a bank transfer is declared
  if (effectiveMode === 'bank_transfer') {
    const admins = db
      .prepare("SELECT id FROM users WHERE role IN ('super_admin', 'finance_admin', 'financier') AND status = 'active'")
      .all() as Array<{ id: string }>;
    for (const admin of admins) {
      sendNotification({
        userId: admin.id,
        title: `Virement bancaire déclaré · ${params.amountMinor} ${params.currency}`,
        body: `Banque: ${safeMetadata.bankName} · Titulaire: ${safeMetadata.accountHolder} · Réf: ${safeMetadata.transferReference}`,
        channel: 'in_app',
        dedupKey: `bank_decl_${paymentId}_${admin.id}`,
      });
    }
  }

  // Sandbox confirmation ONLY in non-production environments when explicitly requested
  const allowSandboxAutoConfirm =
    process.env.NODE_ENV !== 'production' &&
    isSandbox &&
    effectiveMode !== 'bank_transfer' &&
    effectiveMode !== 'walletconnect_onchain' &&
    params.autoConfirmInSandbox === true;

  if (allowSandboxAutoConfirm) {
    confirmDepositPayment(paymentId);
    return {
      paymentId,
      status: 'confirmed',
      confirmed: true,
      paymentMethodName: resolvedMethodName,
      paymentUrl,
      feexReference,
      adapterMessage: `Paiement ${resolvedMethodName || 'FeexPay'} validé (mode test / sandbox). Votre portefeuille a été crédité de ${params.amountMinor} ${params.currency}.`,
    };
  }

  return {
    paymentId,
    status: 'pending',
    paymentMethodName: resolvedMethodName,
    paymentUrl,
    feexReference,
    requiresExternalConfirmation: true,
    isSandbox,
    adapterMessage:
      paymentUrl
        ? `Lien de paiement sécurisé généré avec succès. Redirection en cours...`
        : externalMessage ||
          (effectiveMode === 'bank_transfer'
            ? `Déclaration de virement enregistrée (Réf : ${safeMetadata.transferReference}). Votre solde sera crédité dès réception et rapprochement par la trésorerie.`
            : effectiveMode === 'walletconnect_onchain'
            ? `Déclaration de transfert crypto enregistrée (TxHash : ${(params.txHash || '').trim()}). Votre portefeuille sera crédité après vérification de la transaction par la trésorerie.`
            : effectiveMode === 'card'
            ? `Demande de paiement par carte ${sanitizedCardBrand} (•••• ${sanitizedCardLast4}) transmise. En attente de confirmation.`
            : `Demande Mobile Money (${operatorKey.toUpperCase()}) envoyée sur le ${cleanPhone}. Confirmez avec votre code PIN sur votre téléphone.`),
  };
}

export function confirmDepositPayment(paymentId: string) {
  const db = getDb();
  const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId) as
    | {
        id: string;
        user_id: string;
        currency: string;
        amount_minor: number;
        status: string;
        payment_method_name: string | null;
        metadata_json: string | null;
      }
    | undefined;

  if (!payment) {
    throw new Error('Paiement introuvable.');
  }

  if (payment.status !== 'confirmed') {
    const now = new Date().toISOString();
    withTransaction((database) => {
      database.prepare("UPDATE payments SET status = 'confirmed', confirmed_at = ? WHERE id = ?").run(now, paymentId);
      depositToAdvertiserWallet({
        userId: payment.user_id,
        currency: payment.currency,
        amountMinor: payment.amount_minor,
        idempotencyKey: `deposit_confirm_${paymentId}`,
        paymentId,
        description: `Crédit ${payment.payment_method_name || 'FeexPay'} (${paymentId})`,
      });
    });

    sendNotification({
      userId: payment.user_id,
      title: 'Paiement confirmé',
      body: `Votre portefeuille a été crédité de ${payment.amount_minor} ${payment.currency}.`,
      channel: 'in_app',
      dedupKey: `dep_notif_${paymentId}`,
    });
  }

  return {
    confirmed: true,
    paymentId,
    status: 'confirmed',
    amountMinor: payment.amount_minor,
    currency: payment.currency,
  };
}

export async function checkFeexPayPaymentStatus(paymentId: string) {
  const db = getDb();
  const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId) as
    | {
        id: string;
        user_id: string;
        external_ref: string | null;
        status: string;
        currency: string;
        amount_minor: number;
      }
    | undefined;

  if (!payment) throw new Error('Paiement introuvable.');
  if (payment.status === 'confirmed') return { status: 'confirmed', payment };

  const feexCfg = getFeexPayRuntimeConfig();
  const feexApiKey = feexCfg.apiKey;
  const feexBaseUrl = feexCfg.baseUrl;

  if (feexApiKey && payment.external_ref) {
    try {
      const res = await fetch(`${feexBaseUrl}/api/transactions/public/status/${encodeURIComponent(payment.external_ref)}`, {
        headers: {
          'Authorization': `Bearer ${feexApiKey}`,
        },
        signal: AbortSignal.timeout(15000),
      });
      if (res.ok) {
        const data = (await res.json()) as Record<string, unknown>;
        const st = String(data.status || '').toUpperCase();
        if (st === 'SUCCESSFUL' || st === 'SUCCESS' || st === 'PAID') {
          return confirmDepositPayment(paymentId);
        }
      }
    } catch (err: unknown) {
      console.warn('FeexPay status query deferred:', err instanceof Error ? err.message : err);
    }
  }

  return { status: payment.status, payment };
}

function readFinanceSettingsMap() {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT key, value FROM system_settings
      WHERE key IN (
        'promo_low_payout_limit_count',
        'promo_min_payout_minor',
        'standard_min_payout_minor',
        'min_withdrawal_minor',
        'payout_fee_bps',
        'fast_track_enabled',
        'fast_track_payout_max_minor',
        'fast_track_min_trust_score',
        'payout_late_sla_hours',
        'dual_approval_threshold_minor'
      )
    `)
    .all() as Array<{ key: string; value: string }>;
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

function sanitizeMobileOperatorLabel(provider: string): string {
  const cleaned = String(provider || 'Mobile Money')
    .replace(/feexpay/gi, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.toLowerCase() === 'mobile money') return 'Mobile Money';
  return cleaned;
}

function inferFeexPayPayoutNetwork(provider: string, countryCode: string): {
  endpoint: string;
  network: string;
  isMobileMoney: boolean;
} {
  const low = String(provider || '').toLowerCase();
  const cc = String(countryCode || 'BJ').toUpperCase();
  if (
    low.includes('bank') ||
    low.includes('virement') ||
    low.includes('iban') ||
    low.includes('crypto') ||
    low.includes('usdt') ||
    low.includes('usdc') ||
    low.includes('carte') ||
    low.includes('card') ||
    low.includes('cash')
  ) {
    return { endpoint: '', network: 'MANUAL', isMobileMoney: false };
  }

  if (cc === 'CI' && low.includes('mtn')) {
    return { endpoint: '/api/payouts/public/mtn_ci', network: 'MTN_CI', isMobileMoney: true };
  }
  if (cc === 'CG' && low.includes('mtn')) {
    return { endpoint: '/api/payouts/public/mtn_cg', network: 'MTN_CG', isMobileMoney: true };
  }
  if (low.includes('moov') || low.includes('flooz')) {
    return { endpoint: '/api/payouts/public/transfer/global', network: cc === 'CI' ? 'MOOV_CI' : cc === 'TG' ? 'MOOV_TG' : 'MOOV', isMobileMoney: true };
  }
  if (low.includes('celtiis')) {
    return { endpoint: '/api/payouts/public/transfer/global', network: 'CELTIIS', isMobileMoney: true };
  }
  if (low.includes('wave')) {
    return { endpoint: '/api/payouts/public/transfer/global', network: cc === 'SN' ? 'WAVE_SN' : 'WAVE_CI', isMobileMoney: true };
  }
  if (low.includes('orange')) {
    return { endpoint: '/api/payouts/public/transfer/global', network: cc === 'SN' ? 'ORANGE_SN' : 'ORANGE_CI', isMobileMoney: true };
  }
  if (low.includes('tmoney') || low.includes('t-money') || low.includes('yas') || low.includes('mixx')) {
    return { endpoint: '/api/payouts/public/transfer/global', network: 'TMONEY', isMobileMoney: true };
  }
  return { endpoint: '/api/payouts/public/transfer/global', network: 'MTN', isMobileMoney: true };
}

function computeNextBatchWaveLabel(nowDate = new Date()): string {
  // Africa/Porto-Novo & West Africa (UTC+1) daily waves at 10h, 15h, 20h
  const utcPlus1Hour = (nowDate.getUTCHours() + 1) % 24;
  if (utcPlus1Hour < 10) return 'Vague 10h00 (UTC+1)';
  if (utcPlus1Hour < 15) return 'Vague 15h00 (UTC+1)';
  if (utcPlus1Hour < 20) return 'Vague 20h00 (UTC+1)';
  return 'Vague Demain 10h00 (UTC+1)';
}

export interface PublisherWithdrawalPolicy {
  effectiveMinMinor: number;
  promoMinMinor: number;
  standardMinMinor: number;
  promoLimitCount: number;
  pioneerSlotsUsed: number;
  pioneerSlotsRemaining: number;
  pioneerEligible: boolean;
  hasPriorPayout: boolean;
  payoutFeeBps: number;
  fastTrackEnabled: boolean;
  fastTrackEligible: boolean;
  fastTrackMaxMinor: number;
  fastTrackMinTrustScore: number;
  trustScore: number;
  slaHours: number;
  nextBatchWaveLabel: string;
  currency: string;
}

export function getPublisherWithdrawalPolicy(
  userId: string,
  publisherId: string,
  _countryCode = 'BJ',
  currency = 'XOF'
): PublisherWithdrawalPolicy {
  const db = getDb();
  const map = readFinanceSettingsMap();
  const effectiveCurrency = normalizeCurrencyCode(currency);
  const currencyPolicy = getCurrencyPricingPolicy(effectiveCurrency);

  const promoLimitCount = Math.max(0, Math.round(Number(map.promo_low_payout_limit_count ?? 100)));
  const promoMinMinor = Math.max(1, Math.round(currencyPolicy.promoMinPayoutMinor));
  const standardMinMinor = Math.max(promoMinMinor, Math.round(currencyPolicy.standardMinPayoutMinor));
  const payoutFeeBps = Math.max(0, Math.min(1000, Math.round(Number(map.payout_fee_bps ?? 150))));
  const fastTrackEnabled = (map.fast_track_enabled ?? 'true') !== 'false';
  const fastTrackMaxMinor = Math.max(0, Math.round(currencyPolicy.fastTrackMaxMinor));
  const fastTrackMinTrustScore = Math.max(0, Math.min(100, Math.round(Number(map.fast_track_min_trust_score ?? 75))));
  const slaHours = Math.max(1, Math.round(Number(map.payout_late_sla_hours ?? 24)));

  const usedRow = db
    .prepare(`
      SELECT COUNT(DISTINCT publisher_id) as cnt
      FROM payouts
      WHERE status IN ('requested', 'first_approved', 'processing', 'completed', 'paid')
    `)
    .get() as { cnt: number };
  const pioneerSlotsUsed = Number(usedRow?.cnt || 0);

  const priorRow = db
    .prepare(`
      SELECT 1 as ok
      FROM payouts
      WHERE publisher_id = ?
        AND status IN ('requested', 'first_approved', 'processing', 'completed', 'paid')
      LIMIT 1
    `)
    .get(publisherId) as { ok: number } | undefined;
  const hasPriorPayout = Boolean(priorRow);

  const pioneerEligible = !hasPriorPayout && pioneerSlotsUsed < promoLimitCount;
  const pioneerSlotsRemaining = Math.max(0, promoLimitCount - pioneerSlotsUsed);
  const effectiveMinMinor = pioneerEligible ? promoMinMinor : standardMinMinor;

  const pubRow = db
    .prepare('SELECT COALESCE(trust_score, 50) as trust_score FROM publisher_profiles WHERE id = ?')
    .get(publisherId) as { trust_score: number } | undefined;
  const trustScore = Number(pubRow?.trust_score ?? 50);

  const openDispute = db
    .prepare("SELECT 1 as ok FROM disputes WHERE publisher_id = ? AND status = 'open' LIMIT 1")
    .get(publisherId) as { ok: number } | undefined;
  const openFraud = db
    .prepare("SELECT 1 as ok FROM fraud_alerts WHERE user_id = ? AND status = 'open' LIMIT 1")
    .get(userId) as { ok: number } | undefined;

  const fastTrackEligible =
    fastTrackEnabled && trustScore >= fastTrackMinTrustScore && !openDispute && !openFraud;

  return {
    effectiveMinMinor,
    promoMinMinor,
    standardMinMinor,
    promoLimitCount,
    pioneerSlotsUsed,
    pioneerSlotsRemaining,
    pioneerEligible,
    hasPriorPayout,
    payoutFeeBps,
    fastTrackEnabled,
    fastTrackEligible,
    fastTrackMaxMinor,
    fastTrackMinTrustScore,
    trustScore,
    slaHours,
    nextBatchWaveLabel: computeNextBatchWaveLabel(),
    currency,
  };
}

export interface PayoutTimelineStep {
  step: 1 | 2 | 3 | 4;
  title: string;
  subtitle: string;
  status: 'done' | 'active' | 'pending' | 'failed';
  timestamp: string | null;
}

export function buildPayoutTimelineSteps(payout: {
  status: string;
  provider?: string | null;
  fast_track?: number | boolean | null;
  created_at?: string | null;
  processing_started_at?: string | null;
  completed_at?: string | null;
  updated_at?: string | null;
  batch_wave_label?: string | null;
  rejection_reason?: string | null;
}): PayoutTimelineStep[] {
  const st = String(payout.status || 'requested').toLowerCase();
  const isCompleted = st === 'completed' || st === 'paid';
  const isProcessing = st === 'processing';
  const isRejected = st === 'rejected' || st === 'cancelled';
  const isFirstApproved = st === 'first_approved';
  const isFastTrack = Number(payout.fast_track || 0) === 1 || payout.fast_track === true;
  const operatorLabel = sanitizeMobileOperatorLabel(String(payout.provider || 'Mobile Money'));

  return [
    {
      step: 1,
      title: 'Demande reçue & fonds réservés',
      subtitle: 'Solde sécurisé sur le Grand Livre WhatsAds',
      status: 'done',
      timestamp: payout.created_at || null,
    },
    {
      step: 2,
      title: 'Contrôle sécurité WhatsAds',
      subtitle: isRejected
        ? payout.rejection_reason || 'Demande non validée — fonds restitués sur votre solde'
        : isFastTrack
        ? 'Validé automatiquement (Fast-Track Confiance)'
        : isFirstApproved
        ? '1ère validation effectuée · En attente 2e contrôle'
        : isProcessing || isCompleted
        ? 'Contrôle anti-fraude validé'
        : payout.batch_wave_label
        ? `File prioritaire · ${payout.batch_wave_label}`
        : 'Vérification conformité en cours',
      status: isRejected
        ? 'failed'
        : isCompleted || isProcessing || isFirstApproved || isFastTrack
        ? 'done'
        : 'active',
      timestamp: isCompleted || isProcessing || isFastTrack ? payout.processing_started_at || payout.updated_at || payout.created_at || null : null,
    },
    {
      step: 3,
      title: `Ordre transmis à l’opérateur Mobile Money (${operatorLabel})`,
      subtitle: isRejected
        ? 'Transmission annulée'
        : isCompleted
        ? `Transfert confirmé par ${operatorLabel}`
        : isProcessing
        ? `Traitement en cours auprès de ${operatorLabel}`
        : 'En attente de validation avant envoi',
      status: isRejected ? 'failed' : isCompleted ? 'done' : isProcessing ? 'active' : 'pending',
      timestamp: isProcessing || isCompleted ? payout.processing_started_at || payout.updated_at || null : null,
    },
    {
      step: 4,
      title: 'Reçu sur votre téléphone',
      subtitle: isRejected
        ? 'Montant recrédité sur votre portefeuille disponible'
        : isCompleted
        ? 'Fonds crédités sur votre compte bénéficiaire'
        : 'Notification instantanée dès réception',
      status: isRejected ? 'failed' : isCompleted ? 'done' : 'pending',
      timestamp: isCompleted ? payout.completed_at || payout.updated_at || null : null,
    },
  ];
}

export function finalizeProcessingPayout(payoutId: string, actorId: string, actorRole = 'system') {
  const db = getDb();
  const payout = db.prepare('SELECT * FROM payouts WHERE id = ?').get(payoutId) as
    | {
        id: string;
        user_id: string;
        currency: string;
        amount_minor: number;
        net_minor: number;
        fee_minor: number;
        status: string;
        sla_late_waiver_applied?: number;
      }
    | undefined;
  if (!payout) throw new Error('Retrait introuvable.');
  if (payout.status === 'completed' || payout.status === 'paid') {
    return { status: 'completed', deduplicated: true };
  }
  if (payout.status === 'rejected' || payout.status === 'cancelled') {
    throw new Error('Impossible de finaliser un retrait déjà annulé.');
  }

  const now = new Date().toISOString();
  const pubWalletId = ensureUserWallet('publisher', payout.user_id, payout.currency);
  const platWalletId = ensureUserWallet('platform', 'whatsads_platform', payout.currency);

  withTransaction((database) => {
    const postings: LedgerPosting[] = [
      { walletId: pubWalletId, bucket: 'reserved_minor', direction: 'DEBIT', amountMinor: payout.amount_minor },
      { walletId: pubWalletId, bucket: 'paid_minor', direction: 'CREDIT', amountMinor: payout.net_minor },
    ];
    if (payout.fee_minor > 0) {
      postings.push({
        walletId: platWalletId,
        bucket: 'fees_minor',
        direction: 'CREDIT',
        amountMinor: payout.fee_minor,
      });
    }

    postDoubleEntryTransaction({
      idempotencyKey: `payout_complete_${payout.id}`,
      txType: 'PUBLISHER_PAYOUT_COMPLETED',
      referenceType: 'payout',
      referenceId: payout.id,
      currency: payout.currency,
      description: `Décaissement validé retrait ${payout.id}`,
      createdBy: actorId,
      postings,
    });

    database
      .prepare(
        "UPDATE payouts SET status = 'completed', provider_status = 'SUCCESSFUL', completed_at = ?, second_approved_by = COALESCE(second_approved_by, ?), updated_at = ? WHERE id = ?"
      )
      .run(now, actorId, now, payout.id);
  });

  sendNotification({
    userId: payout.user_id,
    title: 'Retrait versé avec succès',
    body: `Votre retrait de ${payout.net_minor} ${payout.currency} net vient d’être confirmé sur votre compte bénéficiaire${
      Number(payout.sla_late_waiver_applied || 0) === 1 ? ' (frais offerts — Garantie SLA 24h appliquée pour retard interne WhatsAds)' : ''
    }.`,
    channel: 'in_app',
    dedupKey: `payout_done_${payout.id}`,
    linkView: 'wallet',
  });

  logAudit({
    actorUserId: actorId,
    actorRole,
    action: 'PAYOUT_COMPLETED',
    targetType: 'payout',
    targetId: payout.id,
  });

  return { status: 'completed', deduplicated: false };
}

export function refundFailedPayout(payoutId: string, reason: string, actorId = 'system', actorRole = 'system') {
  const db = getDb();
  const payout = db.prepare('SELECT * FROM payouts WHERE id = ?').get(payoutId) as
    | { id: string; user_id: string; currency: string; amount_minor: number; status: string }
    | undefined;
  if (!payout) throw new Error('Retrait introuvable.');
  if (payout.status === 'rejected' || payout.status === 'cancelled') {
    return { status: 'rejected', deduplicated: true };
  }
  if (payout.status === 'completed' || payout.status === 'paid') {
    throw new Error('Ce retrait est déjà versé.');
  }

  const now = new Date().toISOString();
  const pubWalletId = ensureUserWallet('publisher', payout.user_id, payout.currency);

  const cleanReason = String(reason || '').trim() || 'Échec du transfert signalé par l’opérateur Mobile Money';

  withTransaction((database) => {
    postDoubleEntryTransaction({
      idempotencyKey: `payout_refund_${payout.id}`,
      txType: 'PUBLISHER_PAYOUT_REJECTED_COMPENSATION',
      referenceType: 'payout',
      referenceId: payout.id,
      currency: payout.currency,
      description: `Annulation retrait ${payout.id} : ${cleanReason}`,
      createdBy: actorId,
      postings: [
        { walletId: pubWalletId, bucket: 'reserved_minor', direction: 'DEBIT', amountMinor: payout.amount_minor },
        { walletId: pubWalletId, bucket: 'available_minor', direction: 'CREDIT', amountMinor: payout.amount_minor },
      ],
    });

    database
      .prepare("UPDATE payouts SET status = 'rejected', provider_status = 'FAILED', rejection_reason = ?, updated_at = ? WHERE id = ?")
      .run(cleanReason, now, payout.id);
  });

  sendNotification({
    userId: payout.user_id,
    title: 'Retrait rejeté — fonds restitués',
    body: `Votre demande de retrait de ${payout.amount_minor} ${payout.currency} n’a pas abouti. Motif : « ${cleanReason} ». Le montant intégral a été recrédité sur votre solde disponible.`,
    channel: 'in_app',
    dedupKey: `payout_refund_notif_${payout.id}`,
    linkView: 'wallet',
  });

  logAudit({
    actorUserId: actorId,
    actorRole,
    action: 'PAYOUT_REJECTED',
    targetType: 'payout',
    targetId: payout.id,
    details: { reason: cleanReason },
  });

  return { status: 'rejected', deduplicated: false, reason: cleanReason };
}

export async function dispatchFeexPayOutboundPayout(
  payoutId: string,
  actorId: string,
  rawDestinationOverride?: string,
  actorRole = 'system'
): Promise<{
  status: 'completed' | 'processing' | 'rejected';
  externalRef: string | null;
  providerStatus: string;
}> {
  const db = getDb();
  const payout = db.prepare('SELECT * FROM payouts WHERE id = ?').get(payoutId) as
    | {
        id: string;
        user_id: string;
        provider: string;
        payout_method_type?: string | null;
        payout_account_name?: string | null;
        destination_masked: string;
        country_code: string;
        currency: string;
        amount_minor: number;
        net_minor: number;
        provider_payload_json?: string | null;
        status: string;
      }
    | undefined;
  const preDispatchError = (message: string) => {
    const err = new Error(message) as Error & { definiteNonDispatch?: boolean };
    err.definiteNonDispatch = true;
    return err;
  };
  if (!payout) throw preDispatchError('Retrait introuvable.');
  if (['completed', 'paid', 'rejected', 'cancelled'].includes(payout.status)) {
    throw preDispatchError('Ce retrait est déjà clôturé.');
  }

  const nowClaim = new Date().toISOString();
  if (payout.status !== 'processing') {
    const claimRes = db
      .prepare("UPDATE payouts SET status = 'processing', processing_started_at = COALESCE(processing_started_at, ?), updated_at = ? WHERE id = ? AND status IN ('requested', 'pending', 'first_approved')")
      .run(nowClaim, nowClaim, payout.id);
    if (claimRes.changes !== 1) {
      throw preDispatchError('Ce retrait est déjà en cours de traitement par une autre opération.');
    }
  }

  let rawDestination = (rawDestinationOverride || '').trim();
  if (!rawDestination && payout.provider_payload_json) {
    try {
      const parsed = JSON.parse(payout.provider_payload_json) as { encryptedDestination?: string };
      if (parsed.encryptedDestination) {
        rawDestination = decryptSensitivePii(parsed.encryptedDestination);
      }
    } catch (decryptErr) {
      console.warn('[payments] Failed to parse/decrypt payout destination for', payout.id, decryptErr instanceof Error ? decryptErr.message : decryptErr);
    }
  }
  if (!rawDestination) {
    const savedPref = getUserPayoutPreference(payout.user_id);
    if (savedPref?.account) rawDestination = savedPref.account;
  }
  if (!rawDestination) rawDestination = payout.destination_masked;

  const netInfo = inferFeexPayPayoutNetwork(payout.provider, payout.country_code);
  const now = new Date().toISOString();

  // Manual bank/crypto/card payouts complete via direct ledger approval
  if (!netInfo.isMobileMoney || (payout.payout_method_type && payout.payout_method_type !== 'mobile_money')) {
    finalizeProcessingPayout(payout.id, actorId, actorRole);
    return { status: 'completed', externalRef: `MANUAL-${payout.id.slice(0, 8).toUpperCase()}`, providerStatus: 'SUCCESSFUL' };
  }

  const feexCfg = getFeexPayRuntimeConfig();
  const feexApiKey = feexCfg.apiKey;
  const feexShopId = feexCfg.shopId;
  const feexConfigured = feexCfg.configured;
  const feexBaseUrl = feexCfg.baseUrl;

  // Local test / unconfigured FeexPay sandbox fallback
  if (!feexConfigured) {
    const sandboxRef = `FP-OUT-SANDBOX-${payout.id.slice(0, 8).toUpperCase()}`;
    db.prepare('UPDATE payouts SET external_ref = ?, provider_status = ?, processing_started_at = COALESCE(processing_started_at, ?), updated_at = ? WHERE id = ?')
      .run(sandboxRef, 'SUCCESSFUL', now, now, payout.id);
    finalizeProcessingPayout(payout.id, actorId, actorRole);
    return { status: 'completed', externalRef: sandboxRef, providerStatus: 'SUCCESSFUL' };
  }

  const cleanPhone = rawDestination.replace(/[\s()-]/g, '');
  const payload = {
    shop: feexShopId,
    phoneNumber: cleanPhone,
    amount: payout.net_minor,
    network: netInfo.network,
    custom_id: payout.id,
    motif: `WhatsAds Retrait Gains ${payout.id.slice(0, 8)}`,
    beneficiaryName: payout.payout_account_name || 'Editeur WhatsAds',
    callback_url: `${resolvePublicBaseUrl()}/api/v1/finance/webhooks/feexpay`,
  };

  const resp = await fetch(`${feexBaseUrl}${netInfo.endpoint}`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${feexApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });

  let respData: Record<string, unknown> = {};
  try {
    respData = (await resp.json()) as Record<string, unknown>;
  } catch {
    respData = {};
  }

  if (!resp.ok) {
    const msg = String(respData.message || respData.error || `Erreur transfert (${resp.status})`);
    const err = new Error(
      resp.status === 400 && /low\s*balance|solde/i.test(msg)
        ? 'Solde marchand FeexPay insuffisant pour exécuter le décaissement. Veuillez recharger votre compte FeexPay puis réessayer.'
        : msg
    ) as Error & { definiteNonDispatch?: boolean };
    if (resp.status >= 400 && resp.status < 500) {
      err.definiteNonDispatch = true;
    }
    throw err;
  }

  const externalRef = String(respData.reference || respData.ref || respData.id || `FP-OUT-${payout.id.slice(0, 8).toUpperCase()}`);
  const st = String(respData.status || 'PENDING').toUpperCase();

  db.prepare(`
    UPDATE payouts
    SET external_ref = ?, provider_status = ?, processing_started_at = COALESCE(processing_started_at, ?), updated_at = ?
    WHERE id = ?
  `).run(externalRef, st, now, now, payout.id);

  if (st === 'SUCCESSFUL' || st === 'SUCCESS' || st === 'COMPLETED') {
    finalizeProcessingPayout(payout.id, actorId, actorRole);
    return { status: 'completed', externalRef, providerStatus: st };
  }

  if (st === 'FAILED' || st === 'REJECTED' || st === 'CANCELLED') {
    refundFailedPayout(payout.id, String(respData.message || 'Transfert refusé par l’opérateur'), actorId, actorRole);
    return { status: 'rejected', externalRef, providerStatus: st };
  }

  db.prepare("UPDATE payouts SET status = 'processing', updated_at = ? WHERE id = ?").run(now, payout.id);
  sendNotification({
    userId: payout.user_id,
    title: 'Ordre de retrait transmis à l’opérateur',
    body: `Votre virement de ${payout.net_minor} ${payout.currency} est en cours de livraison vers ${payout.destination_masked}.`,
    channel: 'in_app',
    dedupKey: `payout_proc_${payout.id}`,
    linkView: 'wallet',
  });

  return { status: 'processing', externalRef, providerStatus: st };
}

export async function checkFeexPayPayoutStatus(payoutId: string) {
  const db = getDb();
  const payout = db.prepare('SELECT * FROM payouts WHERE id = ?').get(payoutId) as
    | {
        id: string;
        user_id: string;
        net_minor: number;
        currency: string;
        external_ref: string | null;
        status: string;
        provider_status: string | null;
      }
    | undefined;
  if (!payout) throw new Error('Retrait introuvable.');
  if (payout.status === 'completed' || payout.status === 'paid' || payout.status === 'rejected') {
    return { status: payout.status, providerStatus: payout.provider_status, payout };
  }

  const feexCfg = getFeexPayRuntimeConfig();
  const feexApiKey = feexCfg.apiKey;
  const feexBaseUrl = feexCfg.baseUrl;

  if (feexApiKey && payout.external_ref) {
    try {
      const res = await fetch(`${feexBaseUrl}/api/payouts/status/public/${encodeURIComponent(payout.external_ref)}`, {
        headers: { 'Authorization': `Bearer ${feexApiKey}` },
        signal: AbortSignal.timeout(15000),
      });
      if (res.ok) {
        const data = (await res.json()) as Record<string, unknown>;
        const st = String(data.status || '').toUpperCase();
        db.prepare('UPDATE payouts SET provider_status = ?, updated_at = ? WHERE id = ?').run(
          st || payout.provider_status || 'PENDING',
          new Date().toISOString(),
          payout.id
        );
        if (st === 'SUCCESSFUL' || st === 'SUCCESS' || st === 'COMPLETED') {
          finalizeProcessingPayout(payout.id, 'feexpay_poll', 'system');
          return { status: 'completed', providerStatus: st, payout: db.prepare('SELECT * FROM payouts WHERE id = ?').get(payoutId) };
        }
        if (st === 'FAILED' || st === 'REJECTED' || st === 'CANCELLED') {
          refundFailedPayout(payout.id, String(data.message || 'Échec signalé par opérateur'), 'feexpay_poll', 'system');
          return { status: 'rejected', providerStatus: st, payout: db.prepare('SELECT * FROM payouts WHERE id = ?').get(payoutId) };
        }
        if (st && st !== (payout.provider_status || '').toUpperCase()) {
          sendNotification({
            userId: payout.user_id,
            title: `Suivi retrait : statut opérateur ${st}`,
            body: `Votre retrait de ${payout.net_minor} ${payout.currency} net est actuellement au statut « ${st} » auprès de la passerelle Mobile Money.`,
            channel: 'in_app',
            dedupKey: `payout_provider_${payout.id}_${st}`,
            linkView: 'wallet',
          });
        }
      }
    } catch (err: unknown) {
      console.warn('FeexPay payout status query deferred:', err instanceof Error ? err.message : err);
    }
  }

  return { status: payout.status, providerStatus: payout.provider_status, payout };
}

export async function requestPublisherWithdrawal(params: {
  userId: string;
  publisherId: string;
  countryCode: string;
  currency: string;
  amountMinor: number;
  provider: string;
  destinationMasked: string;
  payoutMethodType?: string;
  accountName?: string;
  saveAsDefaultPayout?: boolean;
}) {
  const db = getDb();
  if (!Number.isInteger(params.amountMinor) || params.amountMinor <= 0) {
    throw new Error('Montant de retrait invalide.');
  }

  const policy = getPublisherWithdrawalPolicy(
    params.userId,
    params.publisherId,
    params.countryCode,
    params.currency
  );
  if (params.amountMinor < policy.effectiveMinMinor) {
    const formattedMin = formatSmartCurrencyAmount(policy.effectiveMinMinor, params.currency);
    throw new Error(
      policy.pioneerEligible
        ? `Montant minimum Pioneer 100 requis : ${formattedMin}.`
        : `Le seuil minimum de retrait est de ${formattedMin}.`
    );
  }

  const savedPref = getUserPayoutPreference(params.userId);
  const resolvedProvider = (params.provider || savedPref?.provider || 'MTN Mobile Money').trim();
  const resolvedDestination = (params.destinationMasked || savedPref?.account || '').trim();
  const resolvedMethodType = (params.payoutMethodType || savedPref?.methodType || 'mobile_money').trim();
  const resolvedAccountName = (params.accountName || savedPref?.accountName || '').trim();

  if (!resolvedDestination || resolvedDestination.length < 3) {
    throw new Error('Veuillez renseigner ou configurer dans votre profil un compte de retrait valide.');
  }

  const user = db.prepare('SELECT kyc_status FROM users WHERE id = ?').get(params.userId) as { kyc_status: string };
  const compliance = db
    .prepare('SELECT kyc_threshold_minor, high_payout_dual_approval_minor FROM countries_compliance WHERE country_code = ?')
    .get(params.countryCode.toUpperCase()) as
    | { kyc_threshold_minor: number; high_payout_dual_approval_minor: number }
    | undefined;

  const kycThreshold = compliance?.kyc_threshold_minor ?? 500000;
  const sysDualRow = db
    .prepare("SELECT value FROM system_settings WHERE key = 'dual_approval_threshold_minor'")
    .get() as { value: string } | undefined;
  const sysDualThreshold = Number(sysDualRow?.value || 0);
  const complianceDualThreshold = compliance?.high_payout_dual_approval_minor ?? 1000000;
  const dualApprovalThreshold =
    Number.isFinite(sysDualThreshold) && sysDualThreshold > 0
      ? Math.min(sysDualThreshold, complianceDualThreshold)
      : complianceDualThreshold;

  if (params.amountMinor >= kycThreshold && user.kyc_status !== 'verified') {
    throw new Error(`Vérification KYC requise pour tout retrait >= ${kycThreshold} ${params.currency}.`);
  }

  const communityRow = db
    .prepare('SELECT free_withdrawals_remaining FROM community_profiles WHERE user_id = ?')
    .get(params.userId) as { free_withdrawals_remaining: number } | undefined;
  const hasFreeWithdrawal = Number(communityRow?.free_withdrawals_remaining || 0) > 0;

  const feeMinor = hasFreeWithdrawal ? 0 : Math.max(0, Math.round((params.amountMinor * policy.payoutFeeBps) / 10000));
  const netMinor = params.amountMinor - feeMinor;
  const requiresDualApproval = params.amountMinor >= dualApprovalThreshold ? 1 : 0;
  const payoutId = randomUUID();
  const now = new Date().toISOString();
  const pubWalletId = ensureUserWallet('publisher', params.userId, params.currency);
  const maskedDestination = maskSensitiveAccount(resolvedDestination);

  const shouldFastTrack =
    policy.fastTrackEligible &&
    requiresDualApproval === 0 &&
    params.amountMinor <= policy.fastTrackMaxMinor &&
    resolvedMethodType === 'mobile_money';
  const batchWaveLabel = shouldFastTrack ? 'Fast-Track Instantané' : policy.nextBatchWaveLabel;
  const encryptedPayloadJson = JSON.stringify({
    encryptedDestination: encryptSensitivePii(resolvedDestination),
    pioneerApplied: policy.pioneerEligible,
  });

  withTransaction((database) => {
    // Move available -> reserved during payout processing
    postDoubleEntryTransaction({
      idempotencyKey: `payout_reserve_${payoutId}`,
      txType: 'PUBLISHER_PAYOUT_RESERVE',
      referenceType: 'payout',
      referenceId: payoutId,
      currency: params.currency,
      description: `Demande de retrait ${payoutId}`,
      createdBy: params.userId,
      postings: [
        { walletId: pubWalletId, bucket: 'available_minor', direction: 'DEBIT', amountMinor: params.amountMinor },
        { walletId: pubWalletId, bucket: 'reserved_minor', direction: 'CREDIT', amountMinor: params.amountMinor },
      ],
    });

    if (hasFreeWithdrawal) {
      database
        .prepare(
          'UPDATE community_profiles SET free_withdrawals_remaining = CASE WHEN free_withdrawals_remaining > 0 THEN free_withdrawals_remaining - 1 ELSE 0 END, updated_at = ? WHERE user_id = ?'
        )
        .run(now, params.userId);
    }

    database
      .prepare(`
        INSERT INTO payouts (
          id, user_id, publisher_id, provider, payout_method_type, payout_account_name,
          destination_masked, country_code, currency, amount_minor, fee_minor, net_minor,
          requires_dual_approval, fast_track, batch_wave_label, provider_payload_json, status, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'requested', ?, ?)
      `)
      .run(
        payoutId,
        params.userId,
        params.publisherId,
        resolvedProvider,
        resolvedMethodType,
        resolvedAccountName || null,
        maskedDestination,
        params.countryCode.toUpperCase(),
        params.currency,
        params.amountMinor,
        feeMinor,
        netMinor,
        requiresDualApproval,
        shouldFastTrack ? 1 : 0,
        batchWaveLabel,
        encryptedPayloadJson,
        now,
        now
      );
  });

  // Sync back to profile if requested or if no default payout was saved yet
  if (params.saveAsDefaultPayout || !savedPref) {
    try {
      upsertUserPayoutPreference(params.userId, {
        methodType: resolvedMethodType,
        provider: resolvedProvider,
        account: resolvedDestination,
        accountName: resolvedAccountName,
      });
    } catch {
      // non-blocking sync
    }
  }

  let hasNewAnomaly = false;
  try {
    const anom = checkWithdrawalAnomaly({
      userId: params.userId,
      payoutId,
      amountMinor: params.amountMinor,
      currency: params.currency,
    });
    hasNewAnomaly = Boolean((anom as { flagged?: boolean } | undefined)?.flagged);
  } catch {
    // non-blocking anomaly check
  }

  let finalStatus: string = 'requested';
  let externalRef: string | null = null;
  if (shouldFastTrack && !hasNewAnomaly) {
    try {
      const dispatchRes = await dispatchFeexPayOutboundPayout(payoutId, params.userId, resolvedDestination, 'publisher');
      finalStatus = dispatchRes.status;
      externalRef = dispatchRes.externalRef;
    } catch {
      // If gateway dispatch throws (e.g. merchant low balance), return cleanly to requested queue for manual treasury review
      db.prepare("UPDATE payouts SET status = 'requested', fast_track = 0, batch_wave_label = ?, updated_at = ? WHERE id = ? AND status = 'processing' AND external_ref IS NULL").run(
        policy.nextBatchWaveLabel,
        new Date().toISOString(),
        payoutId
      );
      finalStatus = 'requested';
    }
  }

  sendNotification({
    userId: params.userId,
    title: 'Demande de retrait enregistrée',
    body: `Votre demande de ${netMinor} ${params.currency} net (${hasFreeWithdrawal ? '0 frais — avantage WhatsAds Community appliqué' : `${feeMinor} ${params.currency} de frais`}) via ${sanitizeMobileOperatorLabel(resolvedProvider)} a bien été reçue (${finalStatus === 'requested' ? batchWaveLabel : 'Traitement Fast-Track lancé'}).`,
    channel: 'in_app',
    dedupKey: `payout_requested_${payoutId}`,
    linkView: 'wallet',
  });

  return {
    payoutId,
    netMinor,
    feeMinor,
    freeWithdrawalApplied: hasFreeWithdrawal,
    requiresDualApproval: requiresDualApproval === 1,
    dualApprovalThreshold,
    fastTrack: finalStatus !== 'requested' && shouldFastTrack,
    pioneerApplied: policy.pioneerEligible,
    batchWaveLabel,
    externalRef,
    status: finalStatus,
    provider: resolvedProvider,
    destinationMasked: maskedDestination,
  };
}

export type PayoutDelayCause = 'internal' | 'external_operator' | 'recipient_error' | 'compliance_hold' | 'force_majeure';

const VALID_PAYOUT_DELAY_CAUSES: readonly PayoutDelayCause[] = [
  'internal',
  'external_operator',
  'recipient_error',
  'compliance_hold',
  'force_majeure',
];

export async function approveOrRejectPayout(params: {
  payoutId: string;
  adminUserId: string;
  adminRole: string;
  action: 'approve' | 'reject';
  reason?: string;
  delayCause?: PayoutDelayCause;
}) {
  const now = new Date().toISOString();

  if (params.action === 'reject') {
    const trimmedReason = String(params.reason || '').trim();
    if (trimmedReason.length < 3) {
      throw new Error('Un motif officiel de rejet (minimum 3 caractères) est obligatoire.');
    }
    const db = getDb();
    const existing = db.prepare('SELECT id, status FROM payouts WHERE id = ?').get(params.payoutId) as
      | { id: string; status: string }
      | undefined;
    if (!existing) throw new Error('Retrait introuvable.');
    if (['completed', 'paid', 'rejected', 'cancelled'].includes(existing.status)) {
      throw new Error('Ce retrait est déjà clôturé.');
    }
    if (existing.status === 'processing') {
      throw new Error('Ce retrait est déjà en cours de décaissement chez l’opérateur.');
    }
    refundFailedPayout(existing.id, trimmedReason, params.adminUserId, params.adminRole);
    return { status: 'rejected', reason: trimmedReason, message: `Demande de retrait rejetée : ${trimmedReason}` };
  }

  const sysMap = readFinanceSettingsMap();
  const slaHours = Math.max(1, Math.round(Number(sysMap.payout_late_sla_hours ?? 24)));
  const resolvedCause: PayoutDelayCause = VALID_PAYOUT_DELAY_CAUSES.includes(params.delayCause as PayoutDelayCause)
    ? (params.delayCause as PayoutDelayCause)
    : 'internal';

  const claimOutcome = withTransaction((database) => {
    const payout = database.prepare('SELECT * FROM payouts WHERE id = ?').get(params.payoutId) as
      | {
          id: string;
          user_id: string;
          currency: string;
          amount_minor: number;
          net_minor: number;
          fee_minor: number;
          requires_dual_approval: number;
          first_approved_by: string | null;
          sla_late_waiver_applied?: number;
          sla_delay_cause?: string | null;
          created_at: string;
          status: string;
        }
      | undefined;

    if (!payout) throw new Error('Retrait introuvable.');
    if (['completed', 'paid', 'rejected', 'cancelled'].includes(payout.status)) {
      throw new Error('Ce retrait est déjà clôturé.');
    }
    if (payout.status === 'processing') {
      throw new Error('Ce retrait est déjà en cours de traitement par un autre administrateur.');
    }

    if (payout.requires_dual_approval === 1 && !payout.first_approved_by) {
      const updFirst = database
        .prepare("UPDATE payouts SET status = 'first_approved', first_approved_by = ?, updated_at = ? WHERE id = ? AND status IN ('requested', 'pending') AND first_approved_by IS NULL")
        .run(params.adminUserId, now, payout.id);
      if (updFirst.changes !== 1) {
        throw new Error('Ce retrait vient d’être modifié par un autre administrateur.');
      }
      return {
        stage: 'first_approved' as const,
        payout,
        isOverdue: false,
        waiverApplied: false,
      };
    }

    if (payout.requires_dual_approval === 1 && payout.first_approved_by === params.adminUserId) {
      throw new Error('Double validation requise : un second administrateur distinct doit approuver ce retrait élevé.');
    }

    const ageMs = Date.now() - new Date(payout.created_at).getTime();
    const isOverdue = ageMs >= slaHours * 3600 * 1000;
    const applyWaiver = isOverdue && resolvedCause === 'internal' && payout.fee_minor > 0 && Number(payout.sla_late_waiver_applied || 0) === 0;

    const claimSql = applyWaiver
      ? "UPDATE payouts SET status = 'processing', fee_minor = 0, net_minor = amount_minor, sla_late_waiver_applied = 1, sla_delay_cause = 'internal', processing_started_at = COALESCE(processing_started_at, ?), updated_at = ? WHERE id = ? AND status IN ('requested', 'pending', 'first_approved')"
      : isOverdue
      ? "UPDATE payouts SET status = 'processing', sla_delay_cause = ?, processing_started_at = COALESCE(processing_started_at, ?), updated_at = ? WHERE id = ? AND status IN ('requested', 'pending', 'first_approved')"
      : "UPDATE payouts SET status = 'processing', processing_started_at = COALESCE(processing_started_at, ?), updated_at = ? WHERE id = ? AND status IN ('requested', 'pending', 'first_approved')";

    const claimArgs = applyWaiver
      ? [now, now, payout.id]
      : isOverdue
      ? [resolvedCause, now, now, payout.id]
      : [now, now, payout.id];

    const claimRes = database.prepare(claimSql).run(...claimArgs);
    if (claimRes.changes !== 1) {
      throw new Error('Ce retrait est déjà en cours de traitement par une autre opération.');
    }

    return {
      stage: 'claimed_for_dispatch' as const,
      payout,
      isOverdue,
      waiverApplied: applyWaiver,
    };
  });

  if (claimOutcome.stage === 'first_approved') {
    const { payout } = claimOutcome;
    sendNotification({
      userId: payout.user_id,
      title: 'Retrait : 1ère validation administrative approuvée',
      body: `Votre demande de retrait de ${payout.net_minor} ${payout.currency} net a passé le 1er contrôle de sécurité. Elle est en attente de la 2e validation finale avant décaissement.`,
      channel: 'in_app',
      dedupKey: `payout_first_approved_${payout.id}`,
      linkView: 'wallet',
    });
    logAudit({
      actorUserId: params.adminUserId,
      actorRole: params.adminRole,
      action: 'PAYOUT_FIRST_APPROVAL',
      targetType: 'payout',
      targetId: payout.id,
    });
    return { status: 'first_approved', message: 'Première validation enregistrée. Une seconde validation par un autre administrateur est requise.' };
  }

  const { payout, isOverdue, waiverApplied } = claimOutcome;
  if (isOverdue) {
    if (resolvedCause === 'compliance_hold') {
      sendNotification({
        userId: payout.user_id,
        title: 'Retrait en cours de contrôle anti-fraude',
        body: `Votre demande de retrait (${waiverApplied ? payout.amount_minor : payout.net_minor} ${payout.currency}) a nécessité une vérification de conformité étendue avant décaissement.`,
        channel: 'in_app',
        dedupKey: `payout_compliance_hold_${payout.id}`,
        linkView: 'wallet',
      });
    }
    logAudit({
      actorUserId: params.adminUserId,
      actorRole: params.adminRole,
      action: resolvedCause === 'internal' ? 'PAYOUT_SLA_INTERNAL_WAIVER' : 'PAYOUT_SLA_EXTERNAL_DELAY_RECORDED',
      targetType: 'payout',
      targetId: payout.id,
      details: { delayCause: resolvedCause, waiverApplied: resolvedCause === 'internal' },
    });
  }

  try {
    const dispatchRes = await dispatchFeexPayOutboundPayout(payout.id, params.adminUserId, undefined, params.adminRole);
    return {
      status: dispatchRes.status,
      externalRef: dispatchRes.externalRef,
      providerStatus: dispatchRes.providerStatus,
      slaDelayCause: isOverdue ? resolvedCause : null,
      slaWaiverApplied: isOverdue && resolvedCause === 'internal',
    };
  } catch (err) {
    const db = getDb();
    const isDefiniteNonDispatch = Boolean(
      err && typeof err === 'object' && (err as { definiteNonDispatch?: boolean }).definiteNonDispatch === true
    );
    if (isDefiniteNonDispatch) {
      db.prepare("UPDATE payouts SET status = ?, updated_at = ? WHERE id = ? AND status = 'processing' AND external_ref IS NULL").run(
        payout.status,
        new Date().toISOString(),
        payout.id
      );
      throw err;
    }
    db.prepare(
      "UPDATE payouts SET provider_status = 'UNKNOWN_PENDING_RECONCILIATION', updated_at = ? WHERE id = ? AND status = 'processing' AND external_ref IS NULL"
    ).run(new Date().toISOString(), payout.id);
    logAudit({
      actorUserId: params.adminUserId,
      actorRole: params.adminRole,
      action: 'PAYOUT_DISPATCH_OUTCOME_UNKNOWN',
      targetType: 'payout',
      targetId: payout.id,
      details: { error: err instanceof Error ? err.message : String(err) },
    });
    throw new Error(
      'Réponse opérateur incertaine (délai dépassé ou erreur réseau). Le retrait reste bloqué en cours de traitement pour éviter tout double paiement — vérifiez auprès de FeexPay avant de relancer.'
    );
  }
}

export async function processScheduledAutoPayouts(options?: {
  forceRun?: boolean;
  targetUserId?: string;
}): Promise<{
  checked: number;
  triggered: number;
  skipped: number;
  results: Array<{ userId: string; status: 'triggered' | 'skipped'; reason?: string; payoutId?: string; amountMinor?: number }>;
}> {
  const db = getDb();
  const nowDate = new Date();
  const dayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const currentDay = dayNames[nowDate.getUTCDay()];
  const currentHour = nowDate.getUTCHours();

  const rows = db
    .prepare(`
      SELECT
        pp.id as publisher_id,
        pp.user_id,
        pp.country_code,
        pp.currency,
        pp.auto_payout_enabled,
        pp.auto_payout_day,
        pp.auto_payout_min_minor,
        pp.last_auto_payout_at,
        w.available_minor
      FROM publisher_profiles pp
      JOIN wallets w ON w.owner_type = 'publisher' AND w.owner_id = pp.user_id AND w.currency = pp.currency
      WHERE pp.auto_payout_enabled = 1
        ${options?.targetUserId ? 'AND pp.user_id = ?' : ''}
    `)
    .all(...(options?.targetUserId ? [options.targetUserId] : [])) as Array<{
    publisher_id: string;
    user_id: string;
    country_code: string;
    currency: string;
    auto_payout_enabled: number;
    auto_payout_day: string;
    auto_payout_min_minor: number;
    last_auto_payout_at: string | null;
    available_minor: number;
  }>;

  const results: Array<{ userId: string; status: 'triggered' | 'skipped'; reason?: string; payoutId?: string; amountMinor?: number }> = [];
  let triggered = 0;
  let skipped = 0;

  for (const row of rows) {
    const preferredDay = String(row.auto_payout_day || 'friday').toLowerCase();
    const isWindowMatch = options?.forceRun || (currentDay === preferredDay && currentHour >= 18);
    if (!isWindowMatch) {
      skipped += 1;
      results.push({ userId: row.user_id, status: 'skipped', reason: 'Hors fenêtre hebdomadaire programmée' });
      continue;
    }

    if (row.last_auto_payout_at && !options?.forceRun) {
      const elapsedMs = nowDate.getTime() - new Date(row.last_auto_payout_at).getTime();
      if (elapsedMs < 5 * 24 * 60 * 60 * 1000) {
        skipped += 1;
        results.push({ userId: row.user_id, status: 'skipped', reason: 'Déjà exécuté cette semaine' });
        continue;
      }
    }

    const policy = getPublisherWithdrawalPolicy(row.user_id, row.publisher_id, row.country_code || 'BJ', row.currency || 'XOF');
    const minThreshold = Math.max(policy.effectiveMinMinor, Number(row.auto_payout_min_minor || policy.effectiveMinMinor));
    if (Number(row.available_minor || 0) < minThreshold) {
      skipped += 1;
      results.push({ userId: row.user_id, status: 'skipped', reason: 'Solde disponible inférieur au seuil minimum' });
      continue;
    }

    const pref = getUserPayoutPreference(row.user_id);
    if (!pref || !pref.account) {
      skipped += 1;
      results.push({ userId: row.user_id, status: 'skipped', reason: 'Aucun compte de retrait configuré' });
      continue;
    }

    try {
      const payoutRes = await requestPublisherWithdrawal({
        userId: row.user_id,
        publisherId: row.publisher_id,
        countryCode: row.country_code || 'BJ',
        currency: row.currency || 'XOF',
        amountMinor: Number(row.available_minor),
        provider: pref.provider || 'MTN Mobile Money',
        destinationMasked: pref.account,
        payoutMethodType: pref.methodType,
        accountName: pref.accountName,
      });
      db.prepare('UPDATE publisher_profiles SET last_auto_payout_at = ?, updated_at = ? WHERE id = ?').run(
        nowDate.toISOString(),
        nowDate.toISOString(),
        row.publisher_id
      );
      triggered += 1;
      results.push({
        userId: row.user_id,
        status: 'triggered',
        payoutId: payoutRes.payoutId,
        amountMinor: Number(row.available_minor),
      });
    } catch (err: unknown) {
      skipped += 1;
      results.push({
        userId: row.user_id,
        status: 'skipped',
        reason: err instanceof Error ? err.message : 'Erreur Auto-Payout',
      });
    }
  }

  return {
    checked: rows.length,
    triggered,
    skipped,
    results,
  };
}
