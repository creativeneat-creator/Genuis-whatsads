export type ExtendedStudioAudioMood =
  | 'afrobeats_upbeat'
  | 'promo_flash'
  | 'luxury_minimal'
  | 'street_energetic'
  | 'soft_corporate'
  | 'electro_shop'
  | 'acoustic_warm'
  | 'trap_urban';

export interface AudioTrackSynthesisRecipe {
  rootFreq: number;
  scaleIntervals: number[];
  pulseDivider: number;
  harmonicMix: number;
  brightness: number;
  seed: number;
}

export interface StudioAudioCatalogItem {
  id: string;
  title: string;
  mood: ExtendedStudioAudioMood;
  categoryLabel: string;
  bpm: number;
  durationSec: number;
  tags: string[];
  estimatedKb: number;
  isOfficial: boolean;
  audioUrl: string;
  recipe: AudioTrackSynthesisRecipe;
}

export const AUDIO_MOOD_METADATA: Record<
  ExtendedStudioAudioMood,
  {
    label: string;
    baseBpm: number;
    bpmSpread: number;
    rootFreqs: number[];
    scales: number[][];
    adjectives: string[];
    nouns: string[];
    tags: string[];
  }
> = {
  afrobeats_upbeat: {
    label: 'Afrobeats & Groove Boutique',
    baseBpm: 108,
    bpmSpread: 18,
    rootFreqs: [110, 116.54, 123.47, 130.81, 146.83],
    scales: [
      [1, 1.122, 1.26, 1.498, 1.682],
      [1, 1.189, 1.335, 1.498, 1.782],
      [1, 1.122, 1.335, 1.498, 1.888],
    ],
    adjectives: [
      'Soleil', 'Dakar', 'Abidjan', 'Cotonou', 'Lagos', 'Doré', 'Tropic', 'Festif', 'Velours', 'Kora', 'Palmier',
    ],
    nouns: [
      'Groove', 'Boutique', 'Market', 'Statut', 'Vibration', 'Rythme', 'Spotlight', 'Vibe', 'Pulse', 'Horizon',
    ],
    tags: ['afro', 'whatsapp', 'boutique', 'positif', 'mode'],
  },
  promo_flash: {
    label: 'Promo Flash & Urgence',
    baseBpm: 124,
    bpmSpread: 18,
    rootFreqs: [130.81, 138.59, 146.83, 164.81],
    scales: [
      [1, 1.26, 1.498, 2.0],
      [1, 1.189, 1.498, 1.782],
      [1, 1.26, 1.587, 2.0],
    ],
    adjectives: [
      'Flash', 'Turbo', 'Express', 'Chrono', 'Impact', 'Méga', 'Boost', 'Direct', 'Top', 'Éclair', 'Sprint',
    ],
    nouns: [
      'Promo', 'Deals', 'Destock', 'Offre', 'Vente', 'Alerte', 'Drop', 'Panier', 'Remise', 'Live',
    ],
    tags: ['promo', 'tiktok', 'urgence', 'ecommerce', 'flash'],
  },
  luxury_minimal: {
    label: 'Luxe, Beauté & Mode Premium',
    baseBpm: 88,
    bpmSpread: 16,
    rootFreqs: [98.0, 103.83, 110.0, 123.47],
    scales: [
      [1, 1.189, 1.498, 1.782],
      [1, 1.26, 1.498, 1.888],
      [1, 1.122, 1.498, 1.682],
    ],
    adjectives: [
      'Satin', 'Diamant', 'Or', 'Éclat', 'Prestige', 'Élixir', 'Pure', 'Soie', 'Nacre', 'Élite', 'Nocturne',
    ],
    nouns: [
      'Atelier', 'Couture', 'Maison', 'Lounge', 'Parfum', 'Collection', 'Beauté', 'Essence', 'Galeries', 'Aura',
    ],
    tags: ['luxe', 'beaute', 'parfum', 'bijoux', 'instagram'],
  },
  street_energetic: {
    label: 'Urbain, Sneakers & Street Food',
    baseBpm: 118,
    bpmSpread: 20,
    rootFreqs: [87.31, 92.5, 98.0, 110.0],
    scales: [
      [1, 1.189, 1.335, 1.498, 1.782],
      [1, 1.122, 1.335, 1.498, 1.682],
      [1, 1.189, 1.414, 1.498, 1.782],
    ],
    adjectives: [
      'Street', 'Fresh', 'Banger', 'Block', 'Néon', 'Grill', 'Hype', 'Spicy', 'Dynamic', 'Crush', 'Raw',
    ],
    nouns: [
      'Session', 'Kitchen', 'Sneakers', 'Bounce', 'Style', 'Reel', 'Show', 'District', 'Jam', 'Heat',
    ],
    tags: ['urbain', 'food', 'sneakers', 'reels', 'tiktok'],
  },
  soft_corporate: {
    label: 'Corporate, Services & Confiance',
    baseBpm: 98,
    bpmSpread: 14,
    rootFreqs: [130.81, 146.83, 164.81, 174.61],
    scales: [
      [1, 1.122, 1.26, 1.498, 1.682],
      [1, 1.26, 1.498, 1.682, 2.0],
      [1, 1.122, 1.335, 1.498, 1.888],
    ],
    adjectives: [
      'Clair', 'Pro', 'Confiance', 'Horizon', 'Serein', 'Vision', 'Élan', 'Nexus', 'Capital', 'Accord', 'Prisme',
    ],
    nouns: [
      'Business', 'Conseil', 'Agence', 'Solution', 'Expertise', 'Partenaire', 'Immo', 'Finances', 'Académie', 'Bilan',
    ],
    tags: ['corporate', 'service', 'immo', 'education', 'youtube'],
  },
  electro_shop: {
    label: 'High-Tech, Gadgets & E-Commerce',
    baseBpm: 120,
    bpmSpread: 16,
    rootFreqs: [110.0, 123.47, 130.81, 146.83],
    scales: [
      [1, 1.189, 1.498, 1.782, 2.0],
      [1, 1.26, 1.498, 1.888, 2.0],
      [1, 1.122, 1.498, 1.682, 2.0],
    ],
    adjectives: [
      'Cyber', 'Pixel', 'Smart', 'Laser', 'Matrix', 'Digital', 'Nano', 'Quantum', 'Hyper', 'Optic', 'Spark',
    ],
    nouns: [
      'Tech', 'Store', 'Unbox', 'Wave', 'Gadget', 'System', 'Drive', 'Studio', 'Circuit', 'Flow',
    ],
    tags: ['tech', 'gadgets', 'ecommerce', 'youtube', 'facebook'],
  },
  acoustic_warm: {
    label: 'Acoustique Doux, Cuisine & Artisanat',
    baseBpm: 92,
    bpmSpread: 16,
    rootFreqs: [146.83, 164.81, 174.61, 196.0],
    scales: [
      [1, 1.122, 1.26, 1.498, 1.682],
      [1, 1.26, 1.498, 1.682, 1.888],
      [1, 1.122, 1.335, 1.498, 1.682],
    ],
    adjectives: [
      'Miel', 'Karité', 'Terre', 'Saveur', 'Nature', 'Matin', 'Artisan', 'Douceur', 'Brise', 'Cacao', 'Jardin',
    ],
    nouns: [
      'Table', 'Saveurs', 'Récolte', 'Maison', 'Bistro', 'Sérénité', 'Création', 'Bio', 'Souvenir', 'Cocon',
    ],
    tags: ['cuisine', 'bio', 'artisanat', 'cosmetique', 'whatsapp'],
  },
  trap_urban: {
    label: 'Trap Commercial & Lancement Fort',
    baseBpm: 132,
    bpmSpread: 14,
    rootFreqs: [73.42, 82.41, 87.31, 98.0],
    scales: [
      [1, 1.189, 1.335, 1.498, 1.587],
      [1, 1.059, 1.335, 1.498, 1.782],
      [1, 1.189, 1.498, 1.587, 1.888],
    ],
    adjectives: [
      'Apex', 'Shadow', 'Chrome', 'Vortex', 'King', 'Prime', 'Titan', 'Onyx', 'Velocity', 'Alpha', 'Crown',
    ],
    nouns: [
      'Drop', 'Launch', 'Bass', 'Squad', 'Edition', 'Empire', 'Flex', 'Arena', 'Signal', 'Peak',
    ],
    tags: ['lancement', 'mode', 'sport', 'tiktok', 'youtube'],
  },
};

const CORE_LEGACY_TRACKS: StudioAudioCatalogItem[] = [
  {
    id: 'wa_track_afrobeats',
    title: 'Afrobeats Soleil & Groove Boutique',
    mood: 'afrobeats_upbeat',
    categoryLabel: AUDIO_MOOD_METADATA.afrobeats_upbeat.label,
    bpm: 116,
    durationSec: 15,
    tags: ['afro', 'whatsapp', 'boutique'],
    estimatedKb: 185,
    isOfficial: true,
    audioUrl: '/api/v1/ai-studio/audio/wa_track_afrobeats/stream',
    recipe: { rootFreq: 116.54, scaleIntervals: [1, 1.122, 1.26, 1.498, 1.682], pulseDivider: 1, harmonicMix: 0.35, brightness: 0.55, seed: 101 },
  },
  {
    id: 'wa_track_promo',
    title: 'Promo Flash Dynamique (Statut 15s)',
    mood: 'promo_flash',
    categoryLabel: AUDIO_MOOD_METADATA.promo_flash.label,
    bpm: 128,
    durationSec: 15,
    tags: ['promo', 'flash', 'urgence'],
    estimatedKb: 185,
    isOfficial: true,
    audioUrl: '/api/v1/ai-studio/audio/wa_track_promo/stream',
    recipe: { rootFreq: 130.81, scaleIntervals: [1, 1.26, 1.498, 2.0], pulseDivider: 2, harmonicMix: 0.45, brightness: 0.72, seed: 102 },
  },
  {
    id: 'wa_track_luxury',
    title: 'Luxe & Beauté Lounge Ambiant',
    mood: 'luxury_minimal',
    categoryLabel: AUDIO_MOOD_METADATA.luxury_minimal.label,
    bpm: 94,
    durationSec: 15,
    tags: ['luxe', 'beaute', 'parfum'],
    estimatedKb: 185,
    isOfficial: true,
    audioUrl: '/api/v1/ai-studio/audio/wa_track_luxury/stream',
    recipe: { rootFreq: 110.0, scaleIntervals: [1, 1.189, 1.498, 1.782], pulseDivider: 1, harmonicMix: 0.25, brightness: 0.38, seed: 103 },
  },
  {
    id: 'wa_track_street',
    title: 'Urbain Énergique Mode & Food',
    mood: 'street_energetic',
    categoryLabel: AUDIO_MOOD_METADATA.street_energetic.label,
    bpm: 122,
    durationSec: 15,
    tags: ['urbain', 'food', 'sneakers'],
    estimatedKb: 185,
    isOfficial: true,
    audioUrl: '/api/v1/ai-studio/audio/wa_track_street/stream',
    recipe: { rootFreq: 98.0, scaleIntervals: [1, 1.189, 1.335, 1.498, 1.782], pulseDivider: 2, harmonicMix: 0.42, brightness: 0.64, seed: 104 },
  },
  {
    id: 'wa_track_electro',
    title: 'Tech & E-Commerce Pulse',
    mood: 'electro_shop',
    categoryLabel: AUDIO_MOOD_METADATA.electro_shop.label,
    bpm: 120,
    durationSec: 15,
    tags: ['tech', 'ecommerce', 'gadgets'],
    estimatedKb: 185,
    isOfficial: true,
    audioUrl: '/api/v1/ai-studio/audio/wa_track_electro/stream',
    recipe: { rootFreq: 110.0, scaleIntervals: [1, 1.189, 1.498, 1.782, 2.0], pulseDivider: 2, harmonicMix: 0.48, brightness: 0.78, seed: 105 },
  },
  {
    id: 'wa_track_corp',
    title: 'Douceur Corporate & Confiance',
    mood: 'soft_corporate',
    categoryLabel: AUDIO_MOOD_METADATA.soft_corporate.label,
    bpm: 104,
    durationSec: 15,
    tags: ['corporate', 'services', 'confiance'],
    estimatedKb: 185,
    isOfficial: true,
    audioUrl: '/api/v1/ai-studio/audio/wa_track_corp/stream',
    recipe: { rootFreq: 146.83, scaleIntervals: [1, 1.122, 1.26, 1.498, 1.682], pulseDivider: 1, harmonicMix: 0.28, brightness: 0.44, seed: 106 },
  },
];

let cachedCatalog: StudioAudioCatalogItem[] | null = null;
let cachedCatalogMap: Map<string, StudioAudioCatalogItem> | null = null;

function buildFullRoyaltyFreeAudioCatalog(): StudioAudioCatalogItem[] {
  if (cachedCatalog) return cachedCatalog;
  const items: StudioAudioCatalogItem[] = [...CORE_LEGACY_TRACKS];
  const moods = Object.keys(AUDIO_MOOD_METADATA) as ExtendedStudioAudioMood[];
  const durations = [15, 20, 30];

  // Generate 66 deterministic, royalty-free tracks per mood = 528 catalog tracks + 6 core = 534 tracks
  let globalIndex = 1;
  for (const mood of moods) {
    const meta = AUDIO_MOOD_METADATA[mood];
    for (let i = 0; i < 66; i++) {
      const adj = meta.adjectives[i % meta.adjectives.length];
      const noun = meta.nouns[Math.floor(i / meta.adjectives.length) * 3 + (i % meta.nouns.length)] || meta.nouns[i % meta.nouns.length];
      const variantNum = Math.floor(i / 10) + 1;
      const bpm = meta.baseBpm + ((i * 3) % meta.bpmSpread);
      const durationSec = durations[i % durations.length];
      const rootFreq = meta.rootFreqs[i % meta.rootFreqs.length];
      const scaleIntervals = meta.scales[i % meta.scales.length];
      const id = `wa_cat_${String(globalIndex).padStart(4, '0')}`;
      const suffix = variantNum > 1 ? ` Vol.${variantNum}` : '';
      const title = `${adj} ${noun}${suffix} (${durationSec}s)`;

      items.push({
        id,
        title,
        mood,
        categoryLabel: meta.label,
        bpm,
        durationSec,
        tags: [...meta.tags, durationSec === 15 ? 'statut_rapide' : durationSec === 30 ? 'video_longue' : 'reel_20s'],
        estimatedKb: Math.round(durationSec * 12),
        isOfficial: true,
        audioUrl: `/api/v1/ai-studio/audio/${id}/stream`,
        recipe: {
          rootFreq,
          scaleIntervals,
          pulseDivider: (i % 3) + 1,
          harmonicMix: 0.24 + ((i % 7) * 0.045),
          brightness: 0.35 + ((i % 9) * 0.055),
          seed: 1000 + globalIndex,
        },
      });
      globalIndex += 1;
    }
  }

  cachedCatalog = items;
  cachedCatalogMap = new Map(items.map((item) => [item.id, item]));
  return items;
}

export function getAudioCatalogCount(): number {
  return buildFullRoyaltyFreeAudioCatalog().length;
}

export function getAudioCatalogCategories(): Array<{ mood: ExtendedStudioAudioMood; label: string; count: number }> {
  const all = buildFullRoyaltyFreeAudioCatalog();
  const counts = new Map<ExtendedStudioAudioMood, number>();
  for (const item of all) {
    counts.set(item.mood, (counts.get(item.mood) || 0) + 1);
  }
  return (Object.keys(AUDIO_MOOD_METADATA) as ExtendedStudioAudioMood[]).map((mood) => ({
    mood,
    label: AUDIO_MOOD_METADATA[mood].label,
    count: counts.get(mood) || 0,
  }));
}

export function getCatalogTrackById(trackId: string): StudioAudioCatalogItem | null {
  buildFullRoyaltyFreeAudioCatalog();
  return cachedCatalogMap?.get(trackId) || null;
}

export function searchAudioCatalog(params: {
  mood?: string;
  q?: string;
  durationSec?: number;
  page?: number;
  limit?: number;
}): {
  tracks: StudioAudioCatalogItem[];
  total: number;
  page: number;
  totalPages: number;
  categories: Array<{ mood: ExtendedStudioAudioMood; label: string; count: number }>;
} {
  const all = buildFullRoyaltyFreeAudioCatalog();
  const qLower = String(params.q || '').trim().toLowerCase();
  const moodFilter = String(params.mood || '').trim();
  const durationFilter = params.durationSec ? Number(params.durationSec) : 0;

  const filtered = all.filter((track) => {
    if (moodFilter && moodFilter !== 'all' && track.mood !== moodFilter) return false;
    if (durationFilter > 0 && track.durationSec !== durationFilter) return false;
    if (qLower) {
      const hay = `${track.title} ${track.categoryLabel} ${track.tags.join(' ')} ${track.bpm}`.toLowerCase();
      if (!hay.includes(qLower)) return false;
    }
    return true;
  });

  const limit = Math.max(6, Math.min(100, Math.round(Number(params.limit || 24))));
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.max(1, Math.min(totalPages, Math.round(Number(params.page || 1))));
  const start = (page - 1) * limit;

  return {
    tracks: filtered.slice(start, start + limit),
    total,
    page,
    totalPages,
    categories: getAudioCatalogCategories(),
  };
}
