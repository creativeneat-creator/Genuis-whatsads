export type AudioTrackType = 'instru' | 'musique';

export type ExtendedStudioAudioMood =
  | 'afrobeats_upbeat'
  | 'promo_flash'
  | 'luxury_minimal'
  | 'street_energetic'
  | 'soft_corporate'
  | 'electro_shop'
  | 'acoustic_warm'
  | 'trap_urban';

export type LeadInstrumentVoice =
  | 'kora_marimba'
  | 'rhodes_piano'
  | 'synth_pop'
  | 'nylon_guitar'
  | 'brass_pluck'
  | 'grand_piano'
  | 'pad_only';

export type DrumGrooveStyle = 'afro' | 'pop' | 'trap' | 'minimal' | 'house' | 'corporate';

export interface AudioTrackSynthesisRecipe {
  trackType: AudioTrackType;
  rootFreq: number;
  scaleIntervals: number[];
  pulseDivider: number;
  harmonicMix: number;
  brightness: number;
  seed: number;
  leadVoice: LeadInstrumentVoice;
  drumStyle: DrumGrooveStyle;
  chordProgression: number[][];
  melodyPattern: number[];
}

export interface StudioAudioCatalogItem {
  id: string;
  title: string;
  trackType: AudioTrackType;
  mood: ExtendedStudioAudioMood;
  categoryLabel: string;
  genre: string;
  sectorTags: string[];
  bpm: number;
  durationSec: number;
  tags: string[];
  estimatedKb: number;
  isOfficial: boolean;
  sourceEngine: 'polyphonic_studio' | 'lyria_ai' | 'admin_upload';
  audioUrl: string;
  recipe: AudioTrackSynthesisRecipe;
}

const CHORD_PROGRESSIONS: number[][][] = [
  [[0, 2, 4], [3, 5, 7], [4, 6, 8], [2, 4, 6]], // I - IV - V - iii
  [[0, 2, 4], [4, 6, 8], [5, 7, 9], [3, 5, 7]], // I - V - vi - IV (Pop hit)
  [[5, 7, 9], [3, 5, 7], [0, 2, 4], [4, 6, 8]], // vi - IV - I - V (Afropop / Modern)
  [[1, 3, 5], [4, 6, 8], [0, 2, 4], [0, 2, 4]], // ii - V - I - I (Lounge / Soul)
  [[0, 2, 4], [2, 4, 6], [3, 5, 7], [4, 6, 8]], // I - iii - IV - V (Uplifting)
];

const MELODY_PATTERNS: number[][] = [
  [0, -1, 2, 4, -1, 3, 2, 1, 2, -1, 4, 5, 4, -1, 2, 0],
  [4, 4, -1, 5, 4, 2, 0, -1, 1, 2, -1, 3, 2, -1, 0, -1],
  [0, 2, 4, -1, 5, 4, 2, -1, 3, 2, 1, 2, 0, -1, -1, -1],
  [5, -1, 4, 2, 4, -1, 2, 0, 1, 2, 4, -1, 5, 7, 5, 4],
  [2, -1, 4, -1, 5, 4, 3, 2, 0, -1, 2, 4, 3, 2, 1, 0],
  [0, 4, 2, 5, 4, -1, 2, 1, 0, 2, 3, 4, 5, -1, 4, 2],
];

export const AUDIO_MOOD_METADATA: Record<
  ExtendedStudioAudioMood,
  {
    label: string;
    genreMusique: string;
    genreInstru: string;
    baseBpm: number;
    bpmSpread: number;
    rootFreqs: number[];
    scales: number[][];
    leadVoices: LeadInstrumentVoice[];
    drumStyle: DrumGrooveStyle;
    sectorTags: string[];
    adjectives: string[];
    nounsMusique: string[];
    nounsInstru: string[];
    tags: string[];
  }
> = {
  afrobeats_upbeat: {
    label: 'Afrobeats & Afro-Pop Boutique',
    genreMusique: 'Afro-Pop Mélodique',
    genreInstru: 'Instru Afrobeats',
    baseBpm: 106,
    bpmSpread: 16,
    rootFreqs: [110, 116.54, 123.47, 130.81, 146.83],
    scales: [
      [1, 1.122, 1.26, 1.498, 1.682, 2.0, 2.245, 2.52, 2.997, 3.364], // Major Pentatonic 2 octaves
      [1, 1.189, 1.335, 1.498, 1.782, 2.0, 2.378, 2.67, 2.997, 3.564], // Minor Pentatonic
      [1, 1.122, 1.26, 1.335, 1.498, 1.682, 1.888, 2.0, 2.245, 2.52], // Full Major
    ],
    leadVoices: ['kora_marimba', 'rhodes_piano', 'synth_pop'],
    drumStyle: 'afro',
    sectorTags: ['mode', 'ecommerce', 'beaute', 'boissons_cafe', 'voyages_hotel'],
    adjectives: [
      'Soleil', 'Dakar', 'Abidjan', 'Cotonou', 'Lagos', 'Doré', 'Tropic', 'Festif', 'Velours', 'Kora', 'Palmier', 'Éclat',
    ],
    nounsMusique: [
      'Mélodie', 'Sérénade', 'Chanson', 'Symphone', 'Odyssée', 'Brise', 'Rêve', 'Joie', 'Lumière', 'Horizon',
    ],
    nounsInstru: [
      'Groove', 'Beat', 'Rythme', 'Pulse', 'Cadence', 'Bounce', 'Fond Voix', 'Loop',
    ],
    tags: ['afro', 'whatsapp', 'boutique', 'positif', 'mode'],
  },
  promo_flash: {
    label: 'Pop Commerciale & Promo Flash',
    genreMusique: 'Pop Commerciale Chantante',
    genreInstru: 'Instru Promo Rythmée',
    baseBpm: 122,
    bpmSpread: 14,
    rootFreqs: [130.81, 138.59, 146.83, 164.81],
    scales: [
      [1, 1.122, 1.26, 1.335, 1.498, 1.682, 1.888, 2.0, 2.245, 2.52],
      [1, 1.122, 1.26, 1.498, 1.682, 2.0, 2.245, 2.52, 2.997, 3.364],
    ],
    leadVoices: ['synth_pop', 'brass_pluck', 'grand_piano'],
    drumStyle: 'pop',
    sectorTags: ['ecommerce', 'tech', 'electromenager', 'logistique', 'services'],
    adjectives: [
      'Flash', 'Turbo', 'Express', 'Chrono', 'Impact', 'Méga', 'Boost', 'Direct', 'Top', 'Éclair', 'Sprint', 'Star',
    ],
    nounsMusique: [
      'Hymne', 'Refrain', 'Succès', 'Triomphe', 'Fanfare', 'Énergie', 'Overture', 'Coup de Cœur',
    ],
    nounsInstru: [
      'Promo', 'Deals', 'Destock', 'Offre', 'Vente', 'Alerte', 'Drop', 'Panier',
    ],
    tags: ['promo', 'tiktok', 'urgence', 'ecommerce', 'flash'],
  },
  luxury_minimal: {
    label: 'Luxe, Beauté & Piano Lounge',
    genreMusique: 'Lounge Piano & Cordes',
    genreInstru: 'Instru Luxe Minimal',
    baseBpm: 88,
    bpmSpread: 14,
    rootFreqs: [98.0, 103.83, 110.0, 123.47],
    scales: [
      [1, 1.122, 1.189, 1.335, 1.498, 1.587, 1.782, 2.0, 2.245, 2.378], // Natural Minor
      [1, 1.122, 1.26, 1.335, 1.498, 1.682, 1.888, 2.0, 2.245, 2.52],
    ],
    leadVoices: ['grand_piano', 'rhodes_piano', 'nylon_guitar'],
    drumStyle: 'minimal',
    sectorTags: ['beaute', 'bijoux_luxe', 'immobilier', 'mode', 'bien_etre_spa'],
    adjectives: [
      'Satin', 'Diamant', 'Or', 'Éclat', 'Prestige', 'Élixir', 'Pure', 'Soie', 'Nacre', 'Élite', 'Nocturne', 'Velours',
    ],
    nounsMusique: [
      'Sonate', 'Nocturne', 'Élégie', 'Rêverie', 'Sérénade', 'Prélude', 'Ballade', 'Essence',
    ],
    nounsInstru: [
      'Atelier', 'Couture', 'Maison', 'Lounge', 'Parfum', 'Collection', 'Beauté', 'Aura',
    ],
    tags: ['luxe', 'beaute', 'parfum', 'bijoux', 'instagram'],
  },
  street_energetic: {
    label: 'Urbain, R&B & Street Food',
    genreMusique: 'R&B / Funk Mélodique',
    genreInstru: 'Instru Urbaine Groove',
    baseBpm: 112,
    bpmSpread: 18,
    rootFreqs: [87.31, 92.5, 98.0, 110.0],
    scales: [
      [1, 1.189, 1.335, 1.498, 1.782, 2.0, 2.378, 2.67, 2.997, 3.564],
      [1, 1.122, 1.189, 1.335, 1.498, 1.682, 1.782, 2.0, 2.245, 2.378],
    ],
    leadVoices: ['rhodes_piano', 'brass_pluck', 'synth_pop'],
    drumStyle: 'pop',
    sectorTags: ['restaurant', 'mode', 'boissons_cafe', 'fitness_sport'],
    adjectives: [
      'Street', 'Fresh', 'Banger', 'Block', 'Néon', 'Grill', 'Hype', 'Spicy', 'Dynamic', 'Crush', 'Cosy', 'Soul',
    ],
    nounsMusique: [
      'Soul', 'Funk', 'Mélodie', 'Session', 'Vibe', 'Chœur', 'Harmony', 'Swing',
    ],
    nounsInstru: [
      'Kitchen', 'Sneakers', 'Bounce', 'Style', 'Reel', 'Show', 'District', 'Jam',
    ],
    tags: ['urbain', 'food', 'sneakers', 'reels', 'tiktok'],
  },
  soft_corporate: {
    label: 'Corporate, Services & Inspiration',
    genreMusique: 'Inspirant Piano & Guitare',
    genreInstru: 'Instru Corporate Neutre',
    baseBpm: 98,
    bpmSpread: 14,
    rootFreqs: [130.81, 146.83, 164.81, 174.61],
    scales: [
      [1, 1.122, 1.26, 1.335, 1.498, 1.682, 1.888, 2.0, 2.245, 2.52],
      [1, 1.122, 1.26, 1.498, 1.682, 2.0, 2.245, 2.52, 2.997, 3.364],
    ],
    leadVoices: ['grand_piano', 'nylon_guitar', 'rhodes_piano'],
    drumStyle: 'corporate',
    sectorTags: ['services', 'finance_fintech', 'sante', 'education', 'immobilier', 'energie_solaire'],
    adjectives: [
      'Clair', 'Pro', 'Confiance', 'Horizon', 'Serein', 'Vision', 'Élan', 'Nexus', 'Capital', 'Accord', 'Prisme', 'Avenir',
    ],
    nounsMusique: [
      'Inspiration', 'Ascension', 'Harmonie', 'Clarté', 'Équilibre', 'Succès', 'Promesse', 'Trajectoire',
    ],
    nounsInstru: [
      'Business', 'Conseil', 'Agence', 'Solution', 'Expertise', 'Partenaire', 'Immo', 'Académie',
    ],
    tags: ['corporate', 'service', 'immo', 'education', 'youtube'],
  },
  electro_shop: {
    label: 'Électro, High-Tech & SaaS',
    genreMusique: 'Synth-Pop & Deep House',
    genreInstru: 'Instru Électro Tech',
    baseBpm: 120,
    bpmSpread: 12,
    rootFreqs: [110.0, 123.47, 130.81, 146.83],
    scales: [
      [1, 1.189, 1.335, 1.498, 1.782, 2.0, 2.378, 2.67, 2.997, 3.564],
      [1, 1.122, 1.26, 1.498, 1.682, 2.0, 2.245, 2.52, 2.997, 3.364],
    ],
    leadVoices: ['synth_pop', 'rhodes_piano', 'kora_marimba'],
    drumStyle: 'house',
    sectorTags: ['tech', 'saas_digital', 'automobile', 'electromenager', 'ecommerce'],
    adjectives: [
      'Cyber', 'Pixel', 'Smart', 'Laser', 'Matrix', 'Digital', 'Nano', 'Quantum', 'Hyper', 'Optic', 'Spark', 'Future',
    ],
    nounsMusique: [
      'Odyssey', 'Anthem', 'Mirage', 'Aurora', 'Écho', 'Symphonie', 'Onde', 'Étoile',
    ],
    nounsInstru: [
      'Tech', 'Store', 'Unbox', 'Wave', 'Gadget', 'System', 'Drive', 'Circuit',
    ],
    tags: ['tech', 'gadgets', 'ecommerce', 'youtube', 'facebook'],
  },
  acoustic_warm: {
    label: 'Acoustique Guitare, Nature & Terroir',
    genreMusique: 'Guitare & Kora Acoustique',
    genreInstru: 'Instru Douce Nature',
    baseBpm: 92,
    bpmSpread: 14,
    rootFreqs: [146.83, 164.81, 174.61, 196.0],
    scales: [
      [1, 1.122, 1.26, 1.498, 1.682, 2.0, 2.245, 2.52, 2.997, 3.364],
      [1, 1.122, 1.26, 1.335, 1.498, 1.682, 1.888, 2.0, 2.245, 2.52],
    ],
    leadVoices: ['nylon_guitar', 'kora_marimba', 'grand_piano'],
    drumStyle: 'minimal',
    sectorTags: ['agroalimentaire', 'artisanat', 'agriculture', 'bien_etre_spa', 'animalerie', 'boissons_cafe', 'enfants_jouets'],
    adjectives: [
      'Miel', 'Karité', 'Terre', 'Saveur', 'Nature', 'Matin', 'Artisan', 'Douceur', 'Brise', 'Cacao', 'Jardin', 'Soleil',
    ],
    nounsMusique: [
      'Ballade', 'Chanson', 'Matinée', 'Promenade', 'Mélodie', 'Sérénité', 'Douceur', 'Rêve',
    ],
    nounsInstru: [
      'Table', 'Saveurs', 'Récolte', 'Maison', 'Bistro', 'Création', 'Bio', 'Cocon',
    ],
    tags: ['cuisine', 'bio', 'artisanat', 'cosmetique', 'whatsapp'],
  },
  trap_urban: {
    label: 'Trap, Sport & Lancement Fort',
    genreMusique: 'Melodic Trap & Brass',
    genreInstru: 'Instru Trap 808',
    baseBpm: 128,
    bpmSpread: 12,
    rootFreqs: [73.42, 82.41, 87.31, 98.0],
    scales: [
      [1, 1.189, 1.335, 1.498, 1.587, 1.782, 2.0, 2.378, 2.67, 2.997],
      [1, 1.189, 1.335, 1.498, 1.782, 2.0, 2.378, 2.67, 2.997, 3.564],
    ],
    leadVoices: ['brass_pluck', 'synth_pop', 'grand_piano'],
    drumStyle: 'trap',
    sectorTags: ['fitness_sport', 'automobile', 'evenementiel', 'mode'],
    adjectives: [
      'Apex', 'Shadow', 'Chrome', 'Vortex', 'King', 'Prime', 'Titan', 'Onyx', 'Velocity', 'Alpha', 'Crown', 'Legend',
    ],
    nounsMusique: [
      'Hymne', 'Victoire', 'Couronne', 'Légende', 'Symphonie', 'Tonnerre', 'Sommet', 'Gloire',
    ],
    nounsInstru: [
      'Drop', 'Launch', 'Bass', 'Squad', 'Edition', 'Empire', 'Flex', 'Arena',
    ],
    tags: ['lancement', 'mode', 'sport', 'tiktok', 'youtube'],
  },
};

const CORE_LEGACY_TRACKS: StudioAudioCatalogItem[] = [
  {
    id: 'wa_track_afrobeats',
    title: 'Soleil Kora Mélodie · Afrobeats Pub',
    trackType: 'musique',
    mood: 'afrobeats_upbeat',
    categoryLabel: AUDIO_MOOD_METADATA.afrobeats_upbeat.label,
    genre: 'Afro-Pop Mélodique',
    sectorTags: ['mode', 'ecommerce', 'beaute'],
    bpm: 112,
    durationSec: 15,
    tags: ['afro', 'melodie', 'musique', 'whatsapp', 'boutique'],
    estimatedKb: 220,
    isOfficial: true,
    sourceEngine: 'polyphonic_studio',
    audioUrl: '/api/v1/ai-studio/audio/wa_track_afrobeats/stream',
    recipe: {
      trackType: 'musique',
      rootFreq: 116.54,
      scaleIntervals: AUDIO_MOOD_METADATA.afrobeats_upbeat.scales[0],
      pulseDivider: 1,
      harmonicMix: 0.45,
      brightness: 0.65,
      seed: 101,
      leadVoice: 'kora_marimba',
      drumStyle: 'afro',
      chordProgression: CHORD_PROGRESSIONS[2],
      melodyPattern: MELODY_PATTERNS[0],
    },
  },
  {
    id: 'wa_track_promo',
    title: 'Pop Commerciale · Fanfare Promo Flash',
    trackType: 'musique',
    mood: 'promo_flash',
    categoryLabel: AUDIO_MOOD_METADATA.promo_flash.label,
    genre: 'Pop Commerciale Chantante',
    sectorTags: ['ecommerce', 'tech', 'logistique'],
    bpm: 124,
    durationSec: 15,
    tags: ['promo', 'musique', 'melodie', 'flash'],
    estimatedKb: 220,
    isOfficial: true,
    sourceEngine: 'polyphonic_studio',
    audioUrl: '/api/v1/ai-studio/audio/wa_track_promo/stream',
    recipe: {
      trackType: 'musique',
      rootFreq: 130.81,
      scaleIntervals: AUDIO_MOOD_METADATA.promo_flash.scales[0],
      pulseDivider: 2,
      harmonicMix: 0.50,
      brightness: 0.75,
      seed: 102,
      leadVoice: 'synth_pop',
      drumStyle: 'pop',
      chordProgression: CHORD_PROGRESSIONS[1],
      melodyPattern: MELODY_PATTERNS[1],
    },
  },
  {
    id: 'wa_track_luxury',
    title: 'Diamant Sonate · Luxe & Beauté Piano',
    trackType: 'musique',
    mood: 'luxury_minimal',
    categoryLabel: AUDIO_MOOD_METADATA.luxury_minimal.label,
    genre: 'Lounge Piano & Cordes',
    sectorTags: ['beaute', 'bijoux_luxe', 'immobilier'],
    bpm: 92,
    durationSec: 15,
    tags: ['luxe', 'piano', 'musique', 'beaute'],
    estimatedKb: 220,
    isOfficial: true,
    sourceEngine: 'polyphonic_studio',
    audioUrl: '/api/v1/ai-studio/audio/wa_track_luxury/stream',
    recipe: {
      trackType: 'musique',
      rootFreq: 110.0,
      scaleIntervals: AUDIO_MOOD_METADATA.luxury_minimal.scales[0],
      pulseDivider: 1,
      harmonicMix: 0.42,
      brightness: 0.48,
      seed: 103,
      leadVoice: 'grand_piano',
      drumStyle: 'minimal',
      chordProgression: CHORD_PROGRESSIONS[3],
      melodyPattern: MELODY_PATTERNS[4],
    },
  },
  {
    id: 'wa_track_street',
    title: 'Street Funk Groove (Instru Voix-Off)',
    trackType: 'instru',
    mood: 'street_energetic',
    categoryLabel: AUDIO_MOOD_METADATA.street_energetic.label,
    genre: 'Instru Urbaine Groove',
    sectorTags: ['restaurant', 'mode'],
    bpm: 118,
    durationSec: 15,
    tags: ['instru', 'urbain', 'food', 'sneakers'],
    estimatedKb: 195,
    isOfficial: true,
    sourceEngine: 'polyphonic_studio',
    audioUrl: '/api/v1/ai-studio/audio/wa_track_street/stream',
    recipe: {
      trackType: 'instru',
      rootFreq: 98.0,
      scaleIntervals: AUDIO_MOOD_METADATA.street_energetic.scales[0],
      pulseDivider: 2,
      harmonicMix: 0.40,
      brightness: 0.58,
      seed: 104,
      leadVoice: 'pad_only',
      drumStyle: 'pop',
      chordProgression: CHORD_PROGRESSIONS[0],
      melodyPattern: MELODY_PATTERNS[2],
    },
  },
  {
    id: 'wa_track_electro',
    title: 'Aurora Digital Anthem · High-Tech & SaaS',
    trackType: 'musique',
    mood: 'electro_shop',
    categoryLabel: AUDIO_MOOD_METADATA.electro_shop.label,
    genre: 'Synth-Pop & Deep House',
    sectorTags: ['tech', 'saas_digital', 'automobile'],
    bpm: 120,
    durationSec: 15,
    tags: ['tech', 'musique', 'melodie', 'saas'],
    estimatedKb: 220,
    isOfficial: true,
    sourceEngine: 'polyphonic_studio',
    audioUrl: '/api/v1/ai-studio/audio/wa_track_electro/stream',
    recipe: {
      trackType: 'musique',
      rootFreq: 110.0,
      scaleIntervals: AUDIO_MOOD_METADATA.electro_shop.scales[0],
      pulseDivider: 2,
      harmonicMix: 0.50,
      brightness: 0.78,
      seed: 105,
      leadVoice: 'synth_pop',
      drumStyle: 'house',
      chordProgression: CHORD_PROGRESSIONS[1],
      melodyPattern: MELODY_PATTERNS[3],
    },
  },
  {
    id: 'wa_track_corp',
    title: 'Horizon Confiance (Instru Corporate)',
    trackType: 'instru',
    mood: 'soft_corporate',
    categoryLabel: AUDIO_MOOD_METADATA.soft_corporate.label,
    genre: 'Instru Corporate Neutre',
    sectorTags: ['services', 'finance_fintech', 'education', 'sante'],
    bpm: 102,
    durationSec: 15,
    tags: ['instru', 'corporate', 'services', 'voix-off'],
    estimatedKb: 195,
    isOfficial: true,
    sourceEngine: 'polyphonic_studio',
    audioUrl: '/api/v1/ai-studio/audio/wa_track_corp/stream',
    recipe: {
      trackType: 'instru',
      rootFreq: 146.83,
      scaleIntervals: AUDIO_MOOD_METADATA.soft_corporate.scales[0],
      pulseDivider: 1,
      harmonicMix: 0.35,
      brightness: 0.45,
      seed: 106,
      leadVoice: 'pad_only',
      drumStyle: 'corporate',
      chordProgression: CHORD_PROGRESSIONS[4],
      melodyPattern: MELODY_PATTERNS[0],
    },
  },
];

let cachedCatalog: StudioAudioCatalogItem[] | null = null;
let cachedCatalogMap: Map<string, StudioAudioCatalogItem> | null = null;

function buildFullRoyaltyFreeAudioCatalog(): StudioAudioCatalogItem[] {
  if (cachedCatalog) return cachedCatalog;
  const items: StudioAudioCatalogItem[] = [...CORE_LEGACY_TRACKS];
  const moods = Object.keys(AUDIO_MOOD_METADATA) as ExtendedStudioAudioMood[];
  const durations = [15, 20, 30];

  // Generate 80 deterministic royalty-free tracks per mood = 640 catalog tracks + 6 core = 646 tracks
  // Ratio: 65% rich full melodies ('musique', ~420 tracks) + 35% clean backing grooves ('instru', ~226 tracks)
  let globalIndex = 1;
  for (const mood of moods) {
    const meta = AUDIO_MOOD_METADATA[mood];
    for (let i = 0; i < 80; i++) {
      const isMusique = i % 20 < 13; // 13 out of every 20 tracks are full melodic 'musique', 7 are 'instru'
      const trackType: AudioTrackType = isMusique ? 'musique' : 'instru';
      const adj = meta.adjectives[i % meta.adjectives.length];
      const nounPool = isMusique ? meta.nounsMusique : meta.nounsInstru;
      const noun = nounPool[(Math.floor(i / meta.adjectives.length) * 3 + i) % nounPool.length];
      const variantNum = Math.floor(i / nounPool.length) + 1;
      const bpm = meta.baseBpm + ((i * 3) % meta.bpmSpread);
      const durationSec = durations[i % durations.length];
      const rootFreq = meta.rootFreqs[i % meta.rootFreqs.length];
      const scaleIntervals = meta.scales[i % meta.scales.length];
      const leadVoice: LeadInstrumentVoice = isMusique
        ? meta.leadVoices[i % meta.leadVoices.length]
        : 'pad_only';
      const chordProgression = CHORD_PROGRESSIONS[i % CHORD_PROGRESSIONS.length];
      const melodyPattern = MELODY_PATTERNS[(i + Math.floor(i / 5)) % MELODY_PATTERNS.length];

      const id = `wa_cat_${String(globalIndex).padStart(4, '0')}`;
      const suffix = variantNum > 1 ? ` Vol.${variantNum}` : '';
      const typePrefix = isMusique ? '' : 'Instru · ';
      const title = `${typePrefix}${adj} ${noun}${suffix} (${durationSec}s)`;

      items.push({
        id,
        title,
        trackType,
        mood,
        categoryLabel: meta.label,
        genre: isMusique ? meta.genreMusique : meta.genreInstru,
        sectorTags: meta.sectorTags,
        bpm,
        durationSec,
        tags: [
          ...meta.tags,
          trackType,
          leadVoice,
          durationSec === 15 ? 'statut_rapide' : durationSec === 30 ? 'video_longue' : 'reel_20s',
        ],
        estimatedKb: Math.round(durationSec * (isMusique ? 15 : 13)),
        isOfficial: true,
        sourceEngine: 'polyphonic_studio',
        audioUrl: `/api/v1/ai-studio/audio/${id}/stream`,
        recipe: {
          trackType,
          rootFreq,
          scaleIntervals,
          pulseDivider: (i % 3) + 1,
          harmonicMix: 0.32 + ((i % 6) * 0.04),
          brightness: 0.42 + ((i % 8) * 0.05),
          seed: 1000 + globalIndex,
          leadVoice,
          drumStyle: meta.drumStyle,
          chordProgression,
          melodyPattern,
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

export function getAudioCatalogTrackTypeCounts(): { all: number; musique: number; instru: number } {
  const all = buildFullRoyaltyFreeAudioCatalog();
  let musique = 0;
  let instru = 0;
  for (const t of all) {
    if (t.trackType === 'instru') instru += 1;
    else musique += 1;
  }
  return { all: all.length, musique, instru };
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
  trackType?: string;
  mood?: string;
  sector?: string;
  q?: string;
  durationSec?: number;
  page?: number;
  limit?: number;
}): {
  tracks: StudioAudioCatalogItem[];
  total: number;
  counts: { all: number; musique: number; instru: number };
  page: number;
  totalPages: number;
  categories: Array<{ mood: ExtendedStudioAudioMood; label: string; count: number }>;
} {
  const all = buildFullRoyaltyFreeAudioCatalog();
  const qLower = String(params.q || '').trim().toLowerCase();
  const typeFilter = String(params.trackType || '').trim().toLowerCase();
  const moodFilter = String(params.mood || '').trim();
  const sectorFilter = String(params.sector || '').trim();
  const durationFilter = params.durationSec ? Number(params.durationSec) : 0;

  const filtered = all.filter((track) => {
    if (typeFilter === 'instru' && track.trackType !== 'instru') return false;
    if (typeFilter === 'musique' && track.trackType !== 'musique') return false;
    if (moodFilter && moodFilter !== 'all' && track.mood !== moodFilter) return false;
    if (sectorFilter && sectorFilter !== 'all' && !track.sectorTags.includes(sectorFilter)) {
      // Allow still if query empty? Only filter strictly when explicitly selected
      return false;
    }
    if (durationFilter > 0 && track.durationSec !== durationFilter) return false;
    if (qLower) {
      const hay = `${track.title} ${track.genre} ${track.trackType} ${track.categoryLabel} ${track.tags.join(' ')} ${track.sectorTags.join(' ')} ${track.bpm}`.toLowerCase();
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
    counts: getAudioCatalogTrackTypeCounts(),
    page,
    totalPages,
    categories: getAudioCatalogCategories(),
  };
}
