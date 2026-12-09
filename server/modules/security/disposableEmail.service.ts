import { resolveMx, resolve4 } from 'node:dns/promises';
import { getDb } from '../../db/client.ts';

// Level 1: Comprehensive curated static blacklist of disposable, temporary, relay, and burner email providers
const DISPOSABLE_EMAIL_DOMAINS = new Set<string>([
  '10minutemail.com',
  '10minutemail.net',
  '10minutemail.org',
  '10minutemail.co.uk',
  '10minemail.com',
  '10mail.org',
  '20minutemail.com',
  '20minutemail.it',
  '33mail.com',
  '027168.com',
  'abavala.com',
  'addy.io',
  'anonaddy.com',
  'anonbox.net',
  'anonymbox.com',
  'armyspy.com',
  'bccto.me',
  'binkmail.com',
  'bio-muesli.net',
  'bobmail.info',
  'boximail.com',
  'brefmail.com',
  'burnermail.io',
  'byom.de',
  'chacuo.net',
  'chammy.info',
  'cool.fr.nf',
  'courriel.fr.nf',
  'crazymailing.com',
  'cuvox.de',
  'dacoolest.com',
  'dandikmail.com',
  'dayrep.com',
  'deadaddress.com',
  'despam.it',
  'devnullmail.com',
  'discard.email',
  'discardmail.com',
  'discardmail.de',
  'disposable-email.ml',
  'disposableaddress.com',
  'disposableemailaddresses.com',
  'disposableinbox.com',
  'disposablemail.com',
  'disposeamail.com',
  'disposemail.com',
  'dispostable.com',
  'dodgeit.com',
  'dodgit.com',
  'dontreg.com',
  'dontsendmespam.de',
  'dropmail.me',
  'duck.com',
  'dump-email.info',
  'dumpmail.de',
  'dumpyemail.com',
  'e4ward.com',
  'easytrashmail.com',
  'einrot.com',
  'email60.com',
  'emaildienst.de',
  'emailfake.com',
  'emailgo.de',
  'emailias.com',
  'emailigo.de',
  'emailinfive.com',
  'emaillime.com',
  'emailmiser.com',
  'emailna.co',
  'emailondeck.com',
  'emailproxsy.com',
  'emailsensei.com',
  'emailtemporario.com.br',
  'emailto.de',
  'emailwarden.com',
  'emailx.at.hm',
  'emailxfer.com',
  'emz.net',
  'enterto.com',
  'ephemail.net',
  'etranquil.com',
  'etranquil.net',
  'etranquil.org',
  'explodemail.com',
  'express.net.ua',
  'eyepaste.com',
  'fakeinbox.com',
  'fakeinformation.com',
  'fakemail.fr',
  'fakemail.net',
  'fakemailgenerator.com',
  'fansworldwide.de',
  'fastacura.com',
  'fastchevy.com',
  'fastchrysler.com',
  'fastkawasaki.com',
  'fastmazda.com',
  'fastmitsubishi.com',
  'fastnissan.com',
  'fastsubaru.com',
  'fastsuzuki.com',
  'fasttoyota.com',
  'fastyamaha.com',
  'filzmail.com',
  'fizmail.com',
  'fleckens.hu',
  'fr33mail.info',
  'frapmail.com',
  'front14.org',
  'fux0ringduh.com',
  'garbagemail.org',
  'garliclife.com',
  'generator.email',
  'get1mail.com',
  'get2mail.fr',
  'getairmail.com',
  'getmails.eu',
  'getnada.com',
  'getonemail.com',
  'getonemail.net',
  'ghosttexter.de',
  'girlsundertheinfluence.com',
  'gishpuppy.com',
  'goemailgo.com',
  'gorillaswithdirtyarmpits.com',
  'gotmail.net',
  'gotmail.org',
  'gotti.otherinbox.com',
  'great-host.in',
  'greensloth.com',
  'grr.la',
  'gsrv.co.uk',
  'guerillamail.biz',
  'guerillamail.com',
  'guerillamail.de',
  'guerillamail.net',
  'guerillamail.org',
  'guerrillamail.biz',
  'guerrillamail.com',
  'guerrillamail.de',
  'guerrillamail.info',
  'guerrillamail.net',
  'guerrillamail.org',
  'guerrillamailblock.com',
  'gustr.com',
  'harakirimail.com',
  'hat-geld.de',
  'hatespam.org',
  'herp.in',
  'hidemail.de',
  'hidzz.com',
  'hmamail.com',
  'hopemail.biz',
  'hotpop.com',
  'hulapla.de',
  'ieatspam.eu',
  'ieatspam.info',
  'ihateyoualot.info',
  'iheartspam.org',
  'imails.info',
  'inbax.tk',
  'inbox.si',
  'inboxalias.com',
  'inboxbear.com',
  'inboxclean.com',
  'inboxclean.org',
  'inboxes.com',
  'inboxkitten.com',
  'incognitomail.com',
  'incognitomail.net',
  'incognitomail.org',
  'insorg-mail.info',
  'instant-mail.de',
  'instantemailaddress.com',
  'internxt.com',
  'ip6.li',
  'irish2me.com',
  'iwi.net',
  'jetable.com',
  'jetable.fr.nf',
  'jetable.net',
  'jetable.org',
  'jnxjn.com',
  'jourrapide.com',
  'jsrsolutions.com',
  'junk1e.com',
  'kasmail.com',
  'kaspop.com',
  'keepmymail.com',
  'killmail.com',
  'killmail.net',
  'kir.ch.tc',
  'klassmaster.com',
  'klzlk.com',
  'koszmail.pl',
  'kurzepost.de',
  'letthemeatspam.com',
  'lhsdv.com',
  'lifebyfood.com',
  'link2mail.net',
  'linshi-email.com',
  'litedrop.com',
  'lol.ovpn.to',
  'lortemail.dk',
  'lovemeleaveme.com',
  'lr78.com',
  'lroid.com',
  'lukop.dk',
  'm4ilweb.info',
  'maboard.com',
  'mail-temporaire.fr',
  'mail.by',
  'mail.gw',
  'mail.mezimages.net',
  'mail.tm',
  'mail.zp.ua',
  'mail1a.de',
  'mail21.cc',
  'mail2rss.org',
  'mail333.com',
  'mail4trash.com',
  'mailbidon.com',
  'mailbiz.biz',
  'mailblocks.com',
  'mailbucket.org',
  'mailcat.biz',
  'mailcatch.com',
  'mailde.de',
  'mailde.info',
  'maildrop.cc',
  'maildx.com',
  'maileater.com',
  'mailed.ro',
  'mailexpire.com',
  'mailfa.tk',
  'mailforspam.com',
  'mailfreeonline.com',
  'mailguard.me',
  'mailin8r.com',
  'mailinater.com',
  'mailinator.com',
  'mailinator.net',
  'mailinator.org',
  'mailinator2.com',
  'mailincubator.com',
  'mailismagic.com',
  'mailme.lv',
  'mailme24.com',
  'mailmetrash.com',
  'mailmoat.com',
  'mailms.com',
  'mailnesia.com',
  'mailnull.com',
  'mailorg.org',
  'mailpick.biz',
  'mailpoof.com',
  'mailproxsy.com',
  'mailquack.com',
  'mailrock.biz',
  'mailsac.com',
  'mailscrap.com',
  'mailshell.com',
  'mailsiphon.com',
  'mailtemp.info',
  'mailtome.de',
  'mailtothis.com',
  'mailtrash.net',
  'mailtv.net',
  'mailtv.tv',
  'mailzilla.com',
  'makemetheking.com',
  'manybrain.com',
  'mbx.cc',
  'mega.zik.dj',
  'meinspamschutz.de',
  'meltmail.com',
  'messagebeamer.de',
  'mezimages.net',
  'mierdamail.com',
  'mintemail.com',
  'misterpinball.de',
  'moakt.com',
  'moakt.ws',
  'mohmal.com',
  'mohmal.im',
  'mohmal.in',
  'moncourrier.fr.nf',
  'monemail.fr.nf',
  'monmail.fr.nf',
  'monumentmail.com',
  'mozmail.com',
  'mt2009.com',
  'mt2014.com',
  'my10minutemail.com',
  'mycard.net.ua',
  'mycleaninbox.net',
  'mypartyclip.de',
  'myphantomemail.com',
  'mysamp.de',
  'mytemp.email',
  'mytempemail.com',
  'mytempmail.com',
  'mytrashmail.com',
  'nada.email',
  'nada.ltd',
  'neomailbox.com',
  'nepwk.com',
  'nervmich.net',
  'nervtmich.net',
  'netmails.com',
  'netmails.net',
  'netzidiot.de',
  'neverbox.com',
  'nice-4u.com',
  'nincsmail.hu',
  'nnh.com',
  'no-spam.ws',
  'noblepioneer.com',
  'nobulk.com',
  'noclickemail.com',
  'nogmailspam.info',
  'nomail.pw',
  'nomail.xl.cx',
  'nomail2me.com',
  'nomorespamemails.com',
  'nospam.ze.tc',
  'nospam4.us',
  'nospamfor.us',
  'nospammail.net',
  'notmailinator.com',
  'nowhere.org',
  'nowmymail.com',
  'nurfuerspam.de',
  'nus.edu.sg',
  'objectmail.com',
  'obobbo.com',
  'odnorazovoe.ru',
  'oneoffemail.com',
  'onewaymail.com',
  'onlatedotcom.info',
  'online.ms',
  'oopi.org',
  'opayq.com',
  'ordinaryamerican.net',
  'otherinbox.com',
  'ourklips.com',
  'outlawspam.com',
  'ovpn.to',
  'owlpic.com',
  'pancakemail.com',
  'paplease.com',
  'pcusers.otherinbox.com',
  'pjjkp.com',
  'plexolan.de',
  'poczta.onet.pl',
  'politikerclub.de',
  'poofy.org',
  'pookmail.com',
  'privacy.net',
  'privatdemail.net',
  'proxymail.eu',
  'prtnx.com',
  'putthisinyourspamdatabase.com',
  'qq.com',
  'quickinbox.com',
  'rcpt.at',
  'reallymymail.com',
  'realtyalerts.ca',
  'recode.me',
  'recursor.net',
  'regbypass.com',
  'rejectmail.com',
  'relay.firefox.com',
  'rhyta.com',
  'rmqkr.net',
  'royal.net',
  'rppkn.com',
  'rtrtr.com',
  's0ny.net',
  'safe-mail.net',
  'safersignup.de',
  'safetymail.info',
  'safetypost.de',
  'sandelf.de',
  'saynotospams.com',
  'schafmail.de',
  'schrott-email.de',
  'secretemail.de',
  'secure-mail.biz',
  'selfdestructingmail.com',
  'sendspamhere.com',
  'sharklasers.com',
  'shieldemail.com',
  'shiftmail.com',
  'shitmail.me',
  'shitware.nl',
  'shmeriously.com',
  'shortmail.net',
  'sibmail.com',
  'simplelogin.com',
  'simplelogin.io',
  'sinnlos-mail.de',
  'skeefmail.com',
  'slapsfromlastnight.com',
  'slaskpost.se',
  'slopsbox.com',
  'smashmail.de',
  'smellfear.com',
  'snakemail.com',
  'sneakemail.com',
  'sneakmail.de',
  'snkmail.com',
  'sofimail.com',
  'sofort-mail.de',
  'sogetthis.com',
  'soodonims.com',
  'spam.la',
  'spam.su',
  'spam4.me',
  'spamavert.com',
  'spambob.com',
  'spambob.net',
  'spambob.org',
  'spambog.com',
  'spambog.de',
  'spambog.ru',
  'spambox.info',
  'spambox.irishspringrealty.com',
  'spambox.us',
  'spamcannon.com',
  'spamcannon.net',
  'spamcon.org',
  'spamcorptastic.com',
  'spamcowboy.com',
  'spamcowboy.net',
  'spamcowboy.org',
  'spamday.com',
  'spamex.com',
  'spamfree.eu',
  'spamfree24.com',
  'spamfree24.de',
  'spamfree24.eu',
  'spamfree24.info',
  'spamfree24.net',
  'spamfree24.org',
  'spamgoes.in',
  'spamgourmet.com',
  'spamgourmet.net',
  'spamgourmet.org',
  'spamherelots.com',
  'spamhereplease.com',
  'spamhole.com',
  'spamify.com',
  'spaminator.de',
  'spamkill.info',
  'spaml.com',
  'spaml.de',
  'spammotel.com',
  'spamobox.com',
  'spamoff.de',
  'spamslicer.com',
  'spamspot.com',
  'spamthis.co.uk',
  'spamthisplease.com',
  'spamtrail.com',
  'spamtroll.net',
  'speed.1s.fr',
  'spoofmail.de',
  'stuffmail.de',
  'super-auswahl.de',
  'supergreatmail.com',
  'supermailer.jp',
  'superrito.com',
  'superstachel.de',
  'suremail.info',
  'talkinator.com',
  'teewars.org',
  'teleworm.com',
  'teleworm.us',
  'temp-mail.org',
  'temp-mail.ru',
  'tempail.com',
  'tempalias.com',
  'tempe-mail.com',
  'tempemail.biz',
  'tempemail.co.za',
  'tempemail.com',
  'tempemail.net',
  'tempinbox.co.uk',
  'tempinbox.com',
  'tempmail.co',
  'tempmail.com',
  'tempmail.de',
  'tempmail.eu',
  'tempmail.it',
  'tempmail.net',
  'tempmail.plus',
  'tempmail.us',
  'tempmail2.com',
  'tempmailaddress.com',
  'tempmaildemo.com',
  'tempmailer.com',
  'tempmailer.de',
  'tempmailgen.com',
  'tempmailo.com',
  'tempomail.fr',
  'temporarily.de',
  'temporarioemail.com.br',
  'temporaryemail.net',
  'temporaryemail.us',
  'temporaryforwarding.com',
  'temporaryinbox.com',
  'temporarymailaddress.com',
  'tempr.email',
  'thanksnospam.info',
  'thankyou2010.com',
  'thisisnotmyrealemail.com',
  'throwam.com',
  'throwawayemailaddress.com',
  'throwawaymail.com',
  'tilien.com',
  'tmail.ws',
  'tmailinator.com',
  'tmpmail.net',
  'tmpmail.org',
  'tradermail.info',
  'trash-amil.com',
  'trash-mail.at',
  'trash-mail.com',
  'trash-mail.de',
  'trash2009.com',
  'trashdevil.com',
  'trashemail.de',
  'trashmail.at',
  'trashmail.com',
  'trashmail.de',
  'trashmail.io',
  'trashmail.me',
  'trashmail.net',
  'trashmail.org',
  'trashmail.ws',
  'trashmailer.com',
  'trashymail.com',
  'trillianpro.com',
  'turual.com',
  'twinmail.de',
  'txen.de',
  'tyldd.com',
  'uggsrock.com',
  'upliftnow.com',
  'uplipht.com',
  'uroid.com',
  'venompen.com',
  'veryrealemail.com',
  'viditag.com',
  'viewcastmedia.com',
  'viewcastmedia.net',
  'viewcastmedia.org',
  'webm4il.info',
  'wegwerfadresse.de',
  'wegwerfemail.de',
  'wegwerfmail.de',
  'wegwerfmail.net',
  'wegwerfmail.org',
  'wegwerpmailadres.nl',
  'wetrainbayarea.com',
  'wetrainbayarea.org',
  'wh4f.org',
  'whyspam.me',
  'willselfdestruct.com',
  'winemaven.info',
  'wronghead.com',
  'wuzup.net',
  'wuzupmail.net',
  'wwwnew.eu',
  'xagloo.com',
  'xemaps.com',
  'xents.com',
  'xmaily.com',
  'xoxy.net',
  'yep.it',
  'yogamaven.com',
  'yopmail.com',
  'yopmail.fr',
  'yopmail.gq',
  'yopmail.net',
  'yuurok.com',
  'zehnminutenmail.de',
  'zillamail.com',
  'zippymail.info',
  'zoemail.net',
  'zoemail.org',
]);

// Suspicious burner domain pattern heuristic (catches newly registered lookalikes)
const BURNER_DOMAIN_HEURISTIC =
  /^(temp-?mail|trash-?mail|fake-?mail|junk-?mail|spam-?mail|burner-?mail|throwaway|disposable|10min|minute-?inbox|guerrilla-?mail|yop-?mail)[a-z0-9-]*\./i;

// Known disposable MX exchange hostnames
const DISPOSABLE_MX_PATTERNS = [
  /mailinator/i,
  /yopmail/i,
  /guerrillamail/i,
  /guerillamail/i,
  /trashmail/i,
  /getnada/i,
  /temp-?mail/i,
  /dispostable/i,
  /sharklasers/i,
  /inboxkitten/i,
  /maildrop\.cc/i,
  /mailsac/i,
  /moakt/i,
  /mohmal/i,
  /dropmail/i,
  /burnermail/i,
  /simplelogin/i,
  /anonaddy/i,
  /mozmail/i,
];

const COMMON_SAFE_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.fr',
  'outlook.com',
  'outlook.fr',
  'hotmail.com',
  'hotmail.fr',
  'live.com',
  'live.fr',
  'icloud.com',
  'me.com',
  'proton.me',
  'protonmail.com',
  'orange.fr',
  'free.fr',
  'sfr.fr',
  'laposte.net',
  'gmx.com',
  'gmx.fr',
  'aol.com',
]);

// Bounded in-memory DNS cache (TTL: 1 hour, max 5000 domains)
const dnsMxCache = new Map<string, { hasMx: boolean; isDisposableMx: boolean; cachedAt: number }>();
const CACHE_TTL_MS = 60 * 60 * 1000;
const MAX_DNS_CACHE = 5000;
const DNS_TIMEOUT_MS = 3500;

function isDynamicDisposableDomain(domain: string): boolean {
  try {
    const db = getDb();
    const rows = db
      .prepare("SELECT pattern FROM brand_safety_rules WHERE rule_type = 'disposable_domain' AND active = 1")
      .all() as Array<{ pattern: string }>;
    for (const r of rows) {
      const p = String(r.pattern || '').trim().toLowerCase();
      if (!p) continue;
      if (domain === p || domain.endsWith(`.${p}`)) {
        return true;
      }
    }
  } catch {
    // DB might not be initialized in standalone unit tests
  }
  return false;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const err = new Error('DNS lookup timeout') as Error & { code?: string };
      err.code = 'ETIMEDOUT';
      reject(err);
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export function canonicalizeEmail(rawEmail: string): string {
  const clean = String(rawEmail || '').trim().toLowerCase();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return clean;
  let local = clean.slice(0, atIdx);
  let domain = clean.slice(atIdx + 1);
  if (domain === 'googlemail.com') {
    domain = 'gmail.com';
  }
  const plusIdx = local.indexOf('+');
  if (plusIdx > 0) {
    local = local.slice(0, plusIdx);
  }
  if (domain === 'gmail.com') {
    local = local.replace(/\./g, '');
  }
  return `${local}@${domain}`;
}

export function analyzeLocalPartEntropy(localPart: string): {
  entropy: number;
  looksAutomated: boolean;
  reason?: string;
} {
  const clean = localPart.toLowerCase();
  // Calculate Shannon entropy over characters
  const counts = new Map<string, number>();
  for (const ch of clean) {
    counts.set(ch, (counts.get(ch) || 0) + 1);
  }
  let entropy = 0;
  for (const c of counts.values()) {
    const p = c / clean.length;
    entropy -= p * Math.log2(p);
  }

  const alphaOnly = clean.replace(/[^a-z]/g, '');
  const vowels = (alphaOnly.match(/[aeiouy]/g) || []).length;
  const vowelRatio = alphaOnly.length > 0 ? vowels / alphaOnly.length : 0;
  const alnumTransitions = (clean.match(/[a-z]\d|\d[a-z]/g) || []).length;
  const hasBotSuffix = /_[0-9]{1,3}$/.test(clean) && alnumTransitions >= 2;

  // Detect high-entropy random/scripted strings like "xj89k21a_0" or "q9w8e7r6t5z4"
  const isScripted =
    (clean.length >= 9 && entropy >= 3.25 && alnumTransitions >= 3 && vowelRatio <= 0.28) ||
    (clean.length >= 8 && hasBotSuffix && entropy >= 3.0) ||
    (alphaOnly.length >= 10 && vowelRatio < 0.12 && entropy >= 3.1);

  if (isScripted) {
    return {
      entropy: Number(entropy.toFixed(2)),
      looksAutomated: true,
      reason: 'Cette adresse e-mail semble générée automatiquement par un script. Veuillez utiliser une adresse personnelle ou professionnelle authentique.',
    };
  }

  return { entropy: Number(entropy.toFixed(2)), looksAutomated: false };
}

export function isQuickDisposableEmail(rawEmail: string): {
  disposable: boolean;
  reason?: string;
  canonicalEmail: string;
} {
  const email = String(rawEmail || '').trim().toLowerCase();
  const canonicalEmail = canonicalizeEmail(email);
  if (!email || !email.includes('@')) {
    return { disposable: true, reason: 'Format d’adresse e-mail invalide.', canonicalEmail };
  }
  const parts = email.split('@');
  if (parts.length !== 2) {
    return { disposable: true, reason: 'Adresse e-mail malformée.', canonicalEmail };
  }
  const [localPart, domain] = parts;
  if (!localPart || !domain || domain.length < 3 || !domain.includes('.')) {
    return { disposable: true, reason: 'Domaine e-mail invalide.', canonicalEmail };
  }
  if (localPart.includes('+')) {
    return {
      disposable: true,
      reason: 'Les alias avec « + » ne sont pas éligibles à l’essai gratuit.',
      canonicalEmail,
    };
  }
  const dotCount = (localPart.match(/\./g) || []).length;
  if ((domain === 'gmail.com' || domain === 'googlemail.com') && dotCount >= 3) {
    return {
      disposable: true,
      reason: 'Abus de points Gmail détecté : utilisez votre adresse principale.',
      canonicalEmail,
    };
  }
  if (DISPOSABLE_EMAIL_DOMAINS.has(domain) || isDynamicDisposableDomain(domain)) {
    return {
      disposable: true,
      reason: `Domaine e-mail temporaire (${domain}) non éligible à l’essai gratuit.`,
      canonicalEmail,
    };
  }
  for (const disp of DISPOSABLE_EMAIL_DOMAINS) {
    if (domain.endsWith(`.${disp}`)) {
      return {
        disposable: true,
        reason: 'Sous-domaine d’e-mail temporaire non éligible à l’essai gratuit.',
        canonicalEmail,
      };
    }
  }
  if (BURNER_DOMAIN_HEURISTIC.test(domain)) {
    return {
      disposable: true,
      reason: `Le domaine « ${domain} » correspond à un service d’e-mails temporaires.`,
      canonicalEmail,
    };
  }
  const entropyCheck = analyzeLocalPartEntropy(localPart);
  if (entropyCheck.looksAutomated) {
    return {
      disposable: true,
      reason: entropyCheck.reason,
      canonicalEmail,
    };
  }
  return { disposable: false, canonicalEmail };
}

export async function validateEmailRealness(rawEmail: string): Promise<{
  valid: boolean;
  reason?: string;
  normalizedEmail: string;
  canonicalEmail: string;
}> {
  const email = String(rawEmail || '').trim().toLowerCase();
  const canonicalEmail = canonicalizeEmail(email);

  if (!email || !email.includes('@')) {
    return { valid: false, reason: 'Format d’adresse e-mail invalide.', normalizedEmail: email, canonicalEmail };
  }

  const parts = email.split('@');
  if (parts.length !== 2) {
    return { valid: false, reason: 'Adresse e-mail malformée.', normalizedEmail: email, canonicalEmail };
  }

  const [localPart, domain] = parts;
  if (!localPart || !domain || domain.length < 3 || !domain.includes('.')) {
    return { valid: false, reason: 'Nom de domaine de messagerie invalide.', normalizedEmail: email, canonicalEmail };
  }

  // 1. Strict RFC syntax sanity
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)) {
    return { valid: false, reason: 'Caractères non autorisés dans l’adresse e-mail.', normalizedEmail: email, canonicalEmail };
  }

  if (localPart.startsWith('.') || localPart.endsWith('.') || localPart.includes('..')) {
    return {
      valid: false,
      reason: 'Format de partie locale invalide (points consécutifs ou mal placés).',
      normalizedEmail: email,
      canonicalEmail,
    };
  }

  // Level 3A: Anti-Aliasing & Dot-Spam abuse defense (+alias & artificial Gmail dot-spam)
  if (localPart.includes('+')) {
    return {
      valid: false,
      reason: 'Les alias avec « + » (sous-adressage) ne sont pas autorisés afin d’éviter la création de comptes multiples.',
      normalizedEmail: email,
      canonicalEmail,
    };
  }

  const dotCount = (localPart.match(/\./g) || []).length;
  if ((domain === 'gmail.com' || domain === 'googlemail.com') && dotCount >= 3) {
    return {
      valid: false,
      reason: 'Abus de points artificiels détecté sur l’adresse Gmail. Utilisez votre adresse principale.',
      normalizedEmail: email,
      canonicalEmail,
    };
  }
  if (dotCount >= 4) {
    return {
      valid: false,
      reason: 'Nombre de points excessif dans l’adresse e-mail.',
      normalizedEmail: email,
      canonicalEmail,
    };
  }

  // Level 3B: Script-generated / High-entropy local-part detection
  const entropyCheck = analyzeLocalPartEntropy(localPart);
  if (entropyCheck.looksAutomated) {
    return {
      valid: false,
      reason: entropyCheck.reason,
      normalizedEmail: email,
      canonicalEmail,
    };
  }

  // Level 1: Static + Dynamic Blacklist & Burner Heuristic check (0ms)
  if (DISPOSABLE_EMAIL_DOMAINS.has(domain) || isDynamicDisposableDomain(domain)) {
    return {
      valid: false,
      reason: `Les adresses e-mails temporaires ou jetables (${domain}) sont strictement interdites sur WhatsAds. Veuillez utiliser une adresse permanente.`,
      normalizedEmail: email,
      canonicalEmail,
    };
  }

  for (const disp of DISPOSABLE_EMAIL_DOMAINS) {
    if (domain.endsWith(`.${disp}`)) {
      return {
        valid: false,
        reason: 'Ce domaine appartient à un service d’adresses jetables non autorisé.',
        normalizedEmail: email,
        canonicalEmail,
      };
    }
  }

  if (BURNER_DOMAIN_HEURISTIC.test(domain)) {
    return {
      valid: false,
      reason: `Le domaine « ${domain} » correspond à un fournisseur d’e-mails temporaires non autorisé.`,
      normalizedEmail: email,
      canonicalEmail,
    };
  }

  // Level 2: Live DNS MX verification (with bounded cache & timeout)
  const now = Date.now();
  const cached = dnsMxCache.get(domain);
  if (cached && now - cached.cachedAt < CACHE_TTL_MS) {
    if (!cached.hasMx || cached.isDisposableMx) {
      return {
        valid: false,
        reason: cached.isDisposableMx
          ? 'Ce serveur de messagerie est associé à un service d’e-mails jetables.'
          : `Le domaine « ${domain} » ne dispose d’aucun serveur de réception d’e-mails valide (enregistrement MX manquant).`,
        normalizedEmail: email,
        canonicalEmail,
      };
    }
    return { valid: true, normalizedEmail: email, canonicalEmail };
  }

  const cacheSet = (entry: { hasMx: boolean; isDisposableMx: boolean; cachedAt: number }) => {
    if (dnsMxCache.size >= MAX_DNS_CACHE) {
      const oldestKey = dnsMxCache.keys().next().value;
      if (oldestKey) dnsMxCache.delete(oldestKey);
    }
    dnsMxCache.set(domain, entry);
  };

  try {
    const mxRecords = await withTimeout(resolveMx(domain), DNS_TIMEOUT_MS);

    // RFC 7505 Null MX check (exchange === '.' or empty string means domain explicitly accepts NO email)
    const activeMx = (mxRecords || []).filter(
      (r) => r.exchange && r.exchange.trim() !== '' && r.exchange.trim() !== '.'
    );

    if (activeMx.length === 0) {
      if (mxRecords && mxRecords.length > 0) {
        // Explicit Null MX (RFC 7505)
        cacheSet({ hasMx: false, isDisposableMx: false, cachedAt: now });
        return {
          valid: false,
          reason: `Le domaine « ${domain} » refuse explicitement la réception d’e-mails (Null MX).`,
          normalizedEmail: email,
          canonicalEmail,
        };
      }
      // Fallback check: RFC 5321 implicit MX via A record
      const aRecords = await withTimeout(resolve4(domain), DNS_TIMEOUT_MS).catch(() => []);
      if (aRecords.length === 0) {
        cacheSet({ hasMx: false, isDisposableMx: false, cachedAt: now });
        return {
          valid: false,
          reason: `Le domaine « ${domain} » est inactif ou introuvable (aucun serveur MX ou adresse IP détecté).`,
          normalizedEmail: email,
          canonicalEmail,
        };
      }
    }

    // Check MX hostnames against known disposable relay patterns
    for (const record of activeMx) {
      const exchange = record.exchange.toLowerCase();
      if (DISPOSABLE_MX_PATTERNS.some((pat) => pat.test(exchange))) {
        cacheSet({ hasMx: true, isDisposableMx: true, cachedAt: now });
        return {
          valid: false,
          reason: 'Le serveur MX de ce domaine pointe vers un fournisseur d’e-mails jetables non autorisé.',
          normalizedEmail: email,
          canonicalEmail,
        };
      }
    }

    cacheSet({ hasMx: true, isDisposableMx: false, cachedAt: now });
  } catch (err: unknown) {
    const errCode = (err as { code?: string })?.code;
    if (errCode === 'ENOTFOUND' || errCode === 'ENODATA' || errCode === 'SERVFAIL' || errCode === 'EREFUSED') {
      cacheSet({ hasMx: false, isDisposableMx: false, cachedAt: now });
      return {
        valid: false,
        reason: `Le domaine « ${domain} » n’existe pas ou ne possède aucun serveur de messagerie actif.`,
        normalizedEmail: email,
        canonicalEmail,
      };
    }
    if (COMMON_SAFE_DOMAINS.has(domain)) {
      return { valid: true, normalizedEmail: email, canonicalEmail };
    }
    // Fail-closed for unknown domains if DNS resolution fails or times out
    return {
      valid: false,
      reason: `Impossible de vérifier le serveur de messagerie (MX) du domaine « ${domain} ». Veuillez utiliser un fournisseur e-mail fiable.`,
      normalizedEmail: email,
      canonicalEmail,
    };
  }

  return { valid: true, normalizedEmail: email, canonicalEmail };
}
