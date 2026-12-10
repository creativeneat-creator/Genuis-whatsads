import { GoogleGenAI, Type } from '@google/genai';
import { createHash } from 'node:crypto';
import { getDb } from '../../db/client.ts';

const DAILY_USER_AI_QUOTA = 20;

export interface CreativeAssistRequest {
  userId: string;
  taskType: 'variants' | 'reformulate' | 'cta' | 'compliance_check';
  headline: string;
  bodyText: string;
  brandName: string;
  objective: string;
  language: string;
  destinationUrl: string;
}

export async function runSmartCreativeStudio(input: CreativeAssistRequest): Promise<{
  cached: boolean;
  quotaRemaining: number;
  suggestions: {
    variants: Array<{ headline: string; bodyText: string; ctaText: string }>;
    ctaSuggestions: string[];
    complianceWarnings: string[];
    summaryNote: string;
  };
}> {
  const db = getDb();
  const todayPrefix = new Date().toISOString().slice(0, 10);

  // Enforce per-user daily AI cost control quota
  const usageRow = db
    .prepare(`SELECT COUNT(*) as cnt FROM ai_cache_logs WHERE user_id = ? AND created_at LIKE ?`)
    .get(input.userId, `${todayPrefix}%`) as { cnt: number };

  if (usageRow.cnt >= DAILY_USER_AI_QUOTA) {
    throw new Error(`Quota journalier Smart Creative Studio atteint (${DAILY_USER_AI_QUOTA} requêtes/jour).`);
  }

  const promptPayload = JSON.stringify({
    taskType: input.taskType,
    headline: input.headline.trim(),
    bodyText: input.bodyText.trim(),
    brandName: input.brandName.trim(),
    objective: input.objective,
    language: input.language,
    destinationUrl: input.destinationUrl.trim(),
  });

  const promptHash = createHash('sha256').update(promptPayload).digest('hex');

  const cachedRow = db
    .prepare('SELECT response_json FROM ai_cache_logs WHERE prompt_hash = ?')
    .get(promptHash) as { response_json: string } | undefined;

  if (cachedRow) {
    return {
      cached: true,
      quotaRemaining: Math.max(0, DAILY_USER_AI_QUOTA - usageRow.cnt),
      suggestions: JSON.parse(cachedRow.response_json),
    };
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('Clé GEMINI_API_KEY non configurée côté serveur dans Settings > Secrets.');
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const prompt = `Tu es le Smart Creative Studio de WhatsAds.
Tâche demandée : ${input.taskType}.
Langue cible : ${input.language || 'fr'}.
Marque : ${input.brandName || 'Non précisée'}.
Objectif publicitaire : ${input.objective}.
Titre actuel : "${input.headline}"
Texte actuel : "${input.bodyText}"
URL destination : "${input.destinationUrl}"

Consignes strictes :
- Produis 3 variantes sobres, concrètes et conformes (sans promesses de gains garantis, sans discrimination, sans exagération mensongère).
- Propose 4 boutons CTA courts adaptés au mobile/WhatsApp.
- Liste d'éventuels avertissements de conformité ou d'incohérence entre l'annonce et l'URL.
- Réponds uniquement en JSON valide selon le schéma demandé.`;

  const response = await ai.models.generateContent({
    model: 'gemini-3.5-flash-lite',
    contents: prompt,
    config: {
      systemInstruction:
        'Tu assistes des annonceurs réels sur WhatsAds. Garde un ton professionnel, clair, sans jargon ni promesse financière trompeuse.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          variants: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                headline: { type: Type.STRING },
                bodyText: { type: Type.STRING },
                ctaText: { type: Type.STRING },
              },
            },
          },
          ctaSuggestions: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          complianceWarnings: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          summaryNote: { type: Type.STRING },
        },
      },
    },
  });

  const parsed = JSON.parse(response.text ?? '{}');
  const normalized = {
    variants: Array.isArray(parsed.variants) ? parsed.variants.slice(0, 3) : [],
    ctaSuggestions: Array.isArray(parsed.ctaSuggestions) ? parsed.ctaSuggestions.slice(0, 4) : [],
    complianceWarnings: Array.isArray(parsed.complianceWarnings) ? parsed.complianceWarnings : [],
    summaryNote: String(parsed.summaryNote || 'Suggestions générées pour validation humaine par l’annonceur.'),
  };

  db.prepare(`
    INSERT OR REPLACE INTO ai_cache_logs (prompt_hash, user_id, task_type, response_json, tokens_estimated, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(promptHash, input.userId, input.taskType, JSON.stringify(normalized), 450, new Date().toISOString());

  return {
    cached: false,
    quotaRemaining: Math.max(0, DAILY_USER_AI_QUOTA - usageRow.cnt - 1),
    suggestions: normalized,
  };
}
