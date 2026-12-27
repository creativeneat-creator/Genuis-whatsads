import { Router } from 'express';
import { schedulePostgresTablesSync } from '../db/sync.service.ts';
import { ensureOperationalTablesFreshFromSupabase, sendJsonWithEtag } from '../db/supabaseCache.service.ts';
import { authenticateSession, type AuthRequest } from '../modules/identity/auth.middleware.ts';
import { getWorldTrafficAnalytics, saveUserGeoMatrixPrefs } from '../modules/tracking/telemetry.service.ts';
import { recordTrackingEvent, verifyPostbackSignature, verifyTrackingSharedSecret } from '../modules/tracking/tracking.service.ts';
import { recordForensicIncident } from '../modules/security/forensicDossier.service.ts';

export const trackingAndDocsRouter = Router();

// OpenAPI 3.1 Specification for WhatsAds (/api/v1/openapi.json)
trackingAndDocsRouter.get('/openapi.json', (req, res) => {
  sendJsonWithEtag(req, res, {
    openapi: '3.1.0',
    info: {
      title: 'WhatsAds API',
      version: '1.0.0',
      description:
        'API centralisée WhatsAds (Greenfield • Cloudflare R2 • Tracking WhatsAds • Zéro Firebase). Montants financiers strictement en unités entières.',
    },
    servers: [{ url: '/api/v1' }],
    paths: {
      '/auth/register': { post: { summary: 'Inscription Annonceur, Éditeur ou Agence avec OTP et consentement versionné' } },
      '/auth/login': { post: { summary: 'Connexion sécurisée avec support MFA TOTP' } },
      '/campaigns': { get: { summary: 'Liste des campagnes de l’utilisateur' }, post: { summary: 'Création Express 3 min ou Avancée 15 étapes' } },
      '/campaigns/forecast': { post: { summary: 'Calcul Campaign Forecast (Prudent / Central / Optimiste)' } },
      '/campaigns/simulate/advertiser': { post: { summary: 'Simulateur rentabilité Annonceur (sans effet wallet)' } },
      '/campaigns/simulate/publisher': { post: { summary: 'Simulateur revenus nets Éditeur (sans effet wallet)' } },
      '/campaigns/studio/assist': { post: { summary: 'Smart Creative Studio IA côté serveur avec quotas et cache' } },
      '/publishers/marketplace': { get: { summary: 'Marketplace publique des éditeurs sans PII privée' } },
      '/publishers/reservations/{reservationId}/respond': { post: { summary: 'Acceptation et génération payload partage natif WhatsApp + QR' } },
      '/finance/wallet': { get: { summary: 'Portefeuille cantonné et grand livre à double entrée' } },
      '/finance/deposit': { post: { summary: 'Initiation dépôt FeexPay / WalletConnect On-Chain' } },
      '/finance/withdraw': { post: { summary: 'Demande de retrait éditeur avec contrôle KYC et double validation' } },
      '/tracking/impression': { post: { summary: 'Mesure réelle d’impression/vue (sites web, réseaux sociaux, canaux hors Statut WhatsApp)' } },
      '/tracking/lead': { post: { summary: 'Capture de lead validé par Tracking WhatsAds' } },
      '/tracking/postback': { post: { summary: 'Postback de conversion signé HMAC-SHA256' } },
      '/tracking/world-traffic': { get: { summary: 'Analytics géographiques & techniques temps réel sur Carte Monde' } },
      '/admin/overview': { get: { summary: 'Console Back-Office Web Admin exhaustive & réconciliation ledger' } },
      '/v2/flags': { get: { summary: 'Feature flags d’isolation des domaines (Social / Web / Local Commerce)' } },
      '/v2/overview': { get: { summary: 'Tableau de bord Admin Écosystème V2, Low-Egress & transparence RMND' } },
      '/v2/my-assets': { get: { summary: 'Registre des actifs numériques de l’utilisateur' }, post: { summary: 'Déclarer un site, profil social ou lien canonique pour GENIUS/GENIIS SEO' } },
      '/local-commerce/my-businesses': { get: { summary: 'Vitrines Local Commerce & créations Studio Créa liées' } },
      '/web-ads/tag.js': { get: { summary: 'Script éditeur léger /whatsads.js (zéro-CLS, asynchrone)' } },
      '/web-ads/my-sites': { get: { summary: 'Sites et emplacements Web de l’éditeur' } },
      '/web-ads/sites/{id}/verify': { post: { summary: 'Vérification SSRF-safe de propriété du domaine (Meta/DNS/Fichier)' } },
      '/web-ads/sites/{id}/analyze': { post: { summary: 'Analyse qualité technique, vitesse TTFB, mobile & SEO d’un site éditeur' } },
      '/web-ads/marketplace': { get: { summary: 'Marketplace Direct Deal Express & Sponsorships' } },
      '/web-ads/forecast': { post: { summary: 'Prévisions Web indicatives (Prudent / Central / Favorable)' } },
      '/web-ads/campaigns': { post: { summary: 'Création campagne Web (CPM/vCPM/CPC/CPA/CPL/CPV/CPD/Forfait & both_auto)' } },
      '/web-ads/track': { post: { summary: 'Tracking événements Web & conversions avec Quality Shield & déduplication' } },
      '/web-ads/my-analytics': { get: { summary: 'Analytics éditeur Web, répartition pays/carte Leaflet & journal des validations' } },
      '/web-ads/admin/overview': { get: { summary: 'Admin Web Center : gestion des sites, emplacements, campagnes Web & trafic global' } },
      '/web-ads/admin/sites/{id}': { patch: { summary: 'Validation, suspension, score qualité et part éditeur d’un site (Admin)' } },
      '/web-ads/admin/placements/{id}': { patch: { summary: 'Activation, floor CPM et type de deal d’un emplacement (Admin)' } },
      '/web-ads/admin/campaigns/{id}': { patch: { summary: 'Contrôle du statut d’une campagne Web (Admin)' } },
      '/sdk/sdk.js': { get: { summary: 'SDK universel App Growth & Consentement (/whatsads-sdk.js)' } },
      '/sdk/apps': { get: { summary: 'Applications Web/Mobile enregistrées' }, post: { summary: 'Enregistrer une application et générer sa clé appKey' } },
      '/sdk/apps/{id}': { patch: { summary: 'Configurer le mode de consentement, formats applicatifs et statut' } },
      '/sdk/apps/{id}/analytics': { get: { summary: 'Événements et consentement d’une application SDK' } },
      '/sdk/events': { post: { summary: 'Ingestion d’événements SDK (respectant opt_in / opt_out)' } },
      '/sdk/admin/overview': { get: { summary: 'Vue Admin globale des applications SDK et événements' } },
      '/smart-links': { get: { summary: 'Liste des Smart Links & QR' }, post: { summary: 'Créer un Smart Link avec routage pays/Android/iOS/WhatsApp & UTM' } },
      '/smart-links/{id}': { delete: { summary: 'Supprimer un Smart Link' } },
      '/smart-links/{id}/qr': { get: { summary: 'Générer le QR code PNG d’un Smart Link ou produit' } },
      '/smart-links/analytics': { get: { summary: 'Analytics Smart Links avec coordonnées pays pour carte Leaflet' } },
      '/smart-links/admin/overview': { get: { summary: 'Vue Admin globale des Smart Links' } },
      '/s/{code}': { get: { summary: 'Redirection publique Smart Link sécurisée (http/https uniquement)' } },
      '/web-intel/matching': { get: { summary: 'Smart Matching explicable (0-100) avec équité petits éditeurs' } },
      '/web-intel/revenue-policy/simulate': { post: { summary: 'Simulation Shadow Mode de la politique de partage éditeur adaptative' } },
      '/web-intel/sites/{id}/auto-place': { post: { summary: 'Propositions d’Auto-Placement assisté (sans auto-publication)' } },
      '/web-intel/sites/{id}/quality-breakdown': { get: { summary: 'Détail 8 critères pondérés du score qualité éditeur' } },
      '/web-intel/sites/{id}/contest': { post: { summary: 'Dépôt d’une contestation de score qualité pour révision humaine' } },
      '/web-intel/budget-guard/scan': { post: { summary: 'Scan Ad-to-SEO Budget Guard des pages de destination' } },
      '/bridge/assets': { get: { summary: 'Snapshot des actifs canoniques (incl. wa_platform_self) pour GENIUS/GENIIS SEO' } },
      '/bridge/intelligence': { get: { summary: 'Snapshot agrégé cross-produit sans PII ni données financières pour GENIUS/GENIIS SEO' } },
    },
  });
});

// Lightweight zero-cache RTT ping endpoint for edge latency verification
trackingAndDocsRouter.get('/ping', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.json({ ok: true, serverTs: Date.now() });
});

// Real-Time World Traffic Map & Multi-Dimensional Telemetry (Scoped by user role)
trackingAndDocsRouter.get('/world-traffic', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'world_traffic',
      [
        'tracking_events',
        'campaigns',
        'publisher_profiles',
        'agency_clients',
        'web_ad_events',
        'websites',
        'web_campaigns',
        'smart_links',
        'smart_link_events',
        'businesses',
        'business_events',
      ],
      15_000
    );
    const {
      windowMinutes,
      eventType,
      status,
      countryCode,
      campaignId,
      clientId,
      trafficSource,
      publisherId,
      domainScope,
      websiteId,
    } = req.query;
    const scopeStr = domainScope ? String(domainScope) : undefined;
    const normalizedScope =
      scopeStr === 'social' ||
      scopeStr === 'web_ads' ||
      scopeStr === 'smart_links' ||
      scopeStr === 'local_commerce' ||
      scopeStr === 'all'
        ? scopeStr
        : undefined;
    const data = getWorldTrafficAnalytics({
      userId: req.user!.id,
      role: req.user!.role,
      windowMinutes: windowMinutes ? Number(windowMinutes) : undefined,
      eventType: eventType ? String(eventType) : undefined,
      status: status ? String(status) : undefined,
      countryCode: countryCode ? String(countryCode) : undefined,
      campaignId: campaignId ? String(campaignId) : undefined,
      clientId: clientId ? String(clientId) : undefined,
      trafficSource: trafficSource ? String(trafficSource) : undefined,
      publisherId: publisherId ? String(publisherId) : undefined,
      domainScope: normalizedScope,
      websiteId: websiteId ? String(websiteId) : undefined,
    });
    res.json(data);
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement carte trafic.' });
  }
});

// Save Geo-Matrix Pro profile mode, active layers, and physical store/delivery anchor
trackingAndDocsRouter.put('/geo-matrix-prefs', authenticateSession, (req: AuthRequest, res) => {
  try {
    const saved = saveUserGeoMatrixPrefs(req.user!.id, req.user!.role, req.body ?? {});
    schedulePostgresTablesSync(['users', 'advertiser_profiles', 'publisher_profiles'], 200);
    res.json({ ok: true, geoMatrixPrefs: saved });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur sauvegarde Geo-Matrix.' });
  }
});

// Record Impression via Tracking WhatsAds (Web Partners, Blogs, Channels, API)
trackingAndDocsRouter.post('/impression', (req, res) => {
  try {
    const { trackingCode, idempotencyKey, metadata, source, countryCode } = req.body ?? {};
    const result = recordTrackingEvent({
      trackingCode: String(trackingCode || ''),
      eventType: 'impression',
      idempotencyKey: idempotencyKey ? String(idempotencyKey) : undefined,
      ip: req.ip || '0.0.0.0',
      userAgent: req.headers['user-agent'] || '',
      headers: req.headers,
      countryCode: countryCode ? String(countryCode) : null,
      explicitSource: source ? String(source) : null,
      metadata: metadata || {},
    });
    schedulePostgresTablesSync(
      ['tracking_events', 'tracking_links', 'campaigns', 'reservations', 'wallets', 'ledger_transactions', 'ledger_entries'],
      250
    );
    res.status(201).json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur Tracking impression.' });
  }
});

// Record Lead via Tracking WhatsAds
trackingAndDocsRouter.post('/lead', (req, res) => {
  try {
    const { trackingCode, idempotencyKey, metadata, source, countryCode } = req.body ?? {};
    const result = recordTrackingEvent({
      trackingCode: String(trackingCode || ''),
      eventType: 'lead',
      idempotencyKey: idempotencyKey ? String(idempotencyKey) : undefined,
      ip: req.ip || '0.0.0.0',
      userAgent: req.headers['user-agent'] || '',
      headers: req.headers,
      countryCode: countryCode ? String(countryCode) : null,
      explicitSource: source ? String(source) : null,
      metadata: metadata || {},
    });
    schedulePostgresTablesSync(
      ['tracking_events', 'tracking_links', 'campaigns', 'reservations', 'wallets', 'ledger_transactions', 'ledger_entries', 'fraud_alerts', 'notifications'],
      250
    );
    res.status(201).json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur Tracking lead.' });
  }
});

const failedWebhookForensicThrottle = new Map<string, number>();

function shouldRecordFailedWebhookForensic(key: string): boolean {
  const nowMs = Date.now();
  const last = failedWebhookForensicThrottle.get(key) || 0;
  if (nowMs - last < 60_000) return false;
  if (failedWebhookForensicThrottle.size > 1000) {
    for (const [k, ts] of failedWebhookForensicThrottle.entries()) {
      if (nowMs - ts >= 60_000) failedWebhookForensicThrottle.delete(k);
    }
  }
  failedWebhookForensicThrottle.set(key, nowMs);
  return true;
}

// Signed Conversion Postback (S2S HMAC-SHA256)
trackingAndDocsRouter.post('/postback', (req, res) => {
  const sig = req.headers['x-whatsads-signature'] as string | undefined;
  const raw = (req as unknown as { rawBody?: string }).rawBody || JSON.stringify(req.body ?? {});
  if (!verifyPostbackSignature(raw, sig)) {
    if (shouldRecordFailedWebhookForensic(`postback:${req.ip || 'unknown'}`)) {
      recordForensicIncident({
        actorType: 'visitor',
        channelType: 's2s_postback',
        sourceModule: 'tracking_postback',
        incidentCategory: 'signature_tamper',
        methodCode: 'POSTBACK_HMAC_INVALID',
        severity: 'high',
        actionTaken: 'postback_rejected_401',
        cause: 'Signature HMAC postback invalide ou manquante',
        reason: 'Tentative de postback conversion sans signature HMAC-SHA256 valide.',
        ipAddress: req.ip || null,
        userAgent: req.headers['user-agent'] || null,
        requestPath: '/api/v1/tracking/postback',
        httpStatus: 401,
        headers: req.headers,
        rawEvidence: { trackingCode: req.body?.trackingCode || null },
      });
    }
    res.status(401).json({ error: 'Signature HMAC postback invalide ou secret non configuré.' });
    return;
  }

  try {
    const { trackingCode, idempotencyKey, conversionValueMinor, attributionModel, source, countryCode, metadata } = req.body ?? {};
    const result = recordTrackingEvent({
      trackingCode: String(trackingCode || ''),
      eventType: 'conversion',
      idempotencyKey: idempotencyKey ? String(idempotencyKey) : undefined,
      ip: req.ip || '0.0.0.0',
      userAgent: req.headers['user-agent'] || 'S2S-Postback',
      headers: req.headers,
      attributionModel: attributionModel === 'first_click' ? 'first_click' : 'last_click',
      conversionValueMinor: Math.max(0, Math.round(Number(conversionValueMinor || 0))),
      countryCode: countryCode ? String(countryCode) : null,
      explicitSource: source ? String(source) : null,
      metadata: metadata || {},
    });
    schedulePostgresTablesSync(
      ['tracking_events', 'tracking_links', 'campaigns', 'reservations', 'wallets', 'ledger_transactions', 'ledger_entries', 'fraud_alerts', 'notifications'],
      250
    );
    res.status(201).json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur postback conversion.' });
  }
});

// Signed Conversion API Webhook (CAPI) for eCommerce, Shopify, WooCommerce, PrestaShop or WhatsApp Cart
trackingAndDocsRouter.post('/conversions/webhook', (req, res) => {
  const raw = (req as unknown as { rawBody?: string }).rawBody || JSON.stringify(req.body ?? {});
  const sig = req.headers['x-whatsads-signature'] as string | undefined;
  const capiSecret = req.headers['x-capi-secret'] as string | undefined;
  const hmacOk = Boolean(sig && verifyPostbackSignature(raw, sig));
  const sharedOk = Boolean(capiSecret && verifyTrackingSharedSecret(capiSecret));
  if (!hmacOk && !sharedOk) {
    if (shouldRecordFailedWebhookForensic(`capi:${req.ip || 'unknown'}`)) {
      recordForensicIncident({
        actorType: 'visitor',
        channelType: 'ecommerce_capi',
        sourceModule: 'conversions_webhook',
        incidentCategory: 'signature_tamper',
        methodCode: 'CAPI_WEBHOOK_AUTH_FAILED',
        severity: 'high',
        actionTaken: 'webhook_rejected_401',
        cause: 'Clé ou signature HMAC webhook e-commerce invalide',
        reason: 'Tentative non authentifiée sur le endpoint de conversion CAPI.',
        ipAddress: req.ip || null,
        userAgent: req.headers['user-agent'] || null,
        requestPath: '/api/v1/tracking/conversions/webhook',
        httpStatus: 401,
        headers: req.headers,
      });
    }
    res.status(401).json({ error: 'Authentification webhook CAPI requise (x-whatsads-signature ou x-capi-secret invalide).' });
    return;
  }
  try {
    const {
      trackingCode,
      orderId,
      amountMinor,
      currency,
      customerPhone,
      customerEmail,
      source,
      countryCode,
      metadata,
    } = req.body ?? {};

    const code = String(trackingCode || '').trim();
    if (!code) {
      res.status(400).json({ error: 'Code tracking WhatsAds (ou slug de lien court) requis.' });
      return;
    }

    const idempotencyKey = orderId ? `capi_order_${orderId}` : undefined;
    const result = recordTrackingEvent({
      trackingCode: code,
      eventType: 'conversion',
      idempotencyKey,
      ip: req.ip || '0.0.0.0',
      userAgent: req.headers['user-agent'] || 'WhatsAds-CAPI-V1',
      headers: req.headers,
      attributionModel: 'last_click',
      conversionValueMinor: Math.max(0, Math.round(Number(amountMinor || 0))),
      countryCode: countryCode ? String(countryCode).toUpperCase() : null,
      explicitSource: source ? String(source) : 'ecommerce_capi',
      metadata: {
        orderId,
        currency: currency ? String(currency).toUpperCase() : 'XOF',
        customerMasked: customerEmail
          ? String(customerEmail).replace(/(.{2})(.*)(@.*)/, '$1***$3')
          : customerPhone
          ? String(customerPhone).slice(-4)
          : null,
        ...(metadata || {}),
      },
    });

    schedulePostgresTablesSync(
      ['tracking_events', 'tracking_links', 'campaigns', 'reservations', 'wallets', 'ledger_transactions', 'ledger_entries', 'fraud_alerts', 'notifications'],
      250
    );

    res.status(201).json({
      success: true,
      tracked: true,
      event: result,
      message: 'Conversion eCommerce CAPI enregistrée et réconciliée avec succès.',
    });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur CAPI conversion.' });
  }
});

