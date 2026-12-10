import { Car } from '../types';

export type CarArtMode = 'retro' | 'synth' | 'photo';

export type CarArchetype =
  | 'coupe_classic'
  | 'coupe_80s90s'
  | 'coupe_modern'
  | 'supercar'
  | 'muscle'
  | 'motorsport_classic'
  | 'motorsport_modern'
  | 'hatch_classic'
  | 'hot_hatch'
  | 'sedan_classic'
  | 'sedan_modern'
  | 'offroad_classic'
  | 'offroad_modern';

const STORAGE_KEY = 'skm_car_art_mode';

function readInitialMode(): CarArtMode {
  if (typeof localStorage === 'undefined') return 'retro';
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === 'photo' || saved === 'synth' || saved === 'retro') return saved;
  return 'retro';
}

let currentMode: CarArtMode = readInitialMode();

const listeners = new Set<(mode: CarArtMode) => void>();

export function getCarArtMode(): CarArtMode {
  return currentMode;
}

export function setCarArtMode(mode: CarArtMode): void {
  currentMode = mode;
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    /* приватный режим */
  }
  listeners.forEach((fn) => fn(mode));
}

export function subscribeCarArtMode(fn: (mode: CarArtMode) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function isClassicEra(car: Pick<Car, 'epoch' | 'year'>): boolean {
  if (car.year !== undefined) return car.year < 1990;
  if (car.epoch !== undefined) return car.epoch === 60 || car.epoch === 70 || car.epoch === 80;
  return true;
}

export function getCarArchetype(
  car: Pick<Car, 'tags' | 'epoch' | 'year' | 'carClass' | 'stats'>,
): CarArchetype {
  const tags = (car.tags || []).map((t) => t.toLowerCase());
  const has = (needle: string) => tags.some((t) => t === needle || t.includes(needle));
  const classic = isClassicEra(car);

  if (has('автоспорт')) {
    return classic ? 'motorsport_classic' : 'motorsport_modern';
  }
  if (has('внедорожник')) {
    return classic ? 'offroad_classic' : 'offroad_modern';
  }
  if (has('muscle')) {
    return 'muscle';
  }

  const isSedan = has('седан') || has('комфорт');
  const isHatch = has('хэтчб') || has('hot hatch');
  const power = car.stats?.power || 0;
  const cls = (car.carClass || '').toUpperCase();

  if (
    cls === 'S' ||
    cls === 'R' ||
    (has('widow maker') && power >= 320) ||
    (power >= 550 && !isSedan && !isHatch)
  ) {
    return 'supercar';
  }

  if (has('hot hatch')) {
    return 'hot_hatch';
  }
  if (isHatch) {
    return classic ? 'hatch_classic' : 'hot_hatch';
  }
  if (isSedan) {
    return classic ? 'sedan_classic' : 'sedan_modern';
  }

  // Купе и прочие кузова — делим по эпохе
  const year = car.year;
  const epoch = car.epoch;
  if ((year !== undefined && year < 1980) || epoch === 60 || epoch === 70) {
    return 'coupe_classic';
  }
  if ((year !== undefined && year < 2000) || epoch === 80 || epoch === 90) {
    return 'coupe_80s90s';
  }
  return 'coupe_modern';
}

// Варианты спрайтов для каждого архетипа: соседние машины одного кузова
// в автосалоне и гараже получают разные силуэты и цвета покраски.
export const ARCHETYPE_VARIANTS: Record<CarArchetype, string[]> = {
  coupe_classic: ['coupe_classic', 'coupe_classic_2', 'coupe_classic_3'],
  coupe_80s90s: ['coupe_80s90s', 'coupe_80s90s_2'],
  coupe_modern: ['coupe_modern', 'coupe_modern_2'],
  supercar: ['supercar', 'supercar_2'],
  muscle: ['muscle', 'muscle_2'],
  motorsport_classic: ['motorsport_classic'],
  motorsport_modern: ['motorsport_modern'],
  hatch_classic: ['hatch_classic', 'hatch_classic_2'],
  hot_hatch: ['hot_hatch'],
  sedan_classic: ['sedan_classic', 'sedan_classic_2'],
  sedan_modern: ['sedan_modern'],
  offroad_classic: ['offroad_classic', 'offroad_classic_2'],
  offroad_modern: ['offroad_modern'],
};

function hashKey(key: string): number {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

export function getRetroCarImagePath(
  car: Pick<Car, 'tags' | 'epoch' | 'year' | 'carClass' | 'stats'> & Partial<Pick<Car, 'id' | 'originalId' | 'name'>>,
): string {
  const archetype = getCarArchetype(car);
  const variants = ARCHETYPE_VARIANTS[archetype] || [archetype];
  const key = car.originalId || car.name || car.id || archetype;
  const picked = variants[hashKey(key) % variants.length];
  return `/retro_cars/${picked}.jpg`;
}

// Путь к уникальной ретро-карточке конкретной машины (генерируется скриптом
// scripts/generate-retro-cars.mjs в public/retro_cars_unique/<id>.jpg).
// Если файл ещё не сгенерирован, CarImage автоматически откатывается на архетип.
export function getUniqueRetroCarImagePath(
  car: Pick<Car, 'id' | 'originalId'>,
): string | null {
  const key = car.originalId || car.id;
  if (!key) return null;
  return `/retro_cars_unique/${encodeURIComponent(key)}.jpg`;
}

// Путь к альтернативному синтвейв-паку (Cloudflare FLUX.1-schnell, public/retro_cars_cf/<id>.jpg).
// Если карточка ещё не сгенерирована, CarImage плавно откатывается на retro_cars_unique.
export function getSynthRetroCarImagePath(
  car: Pick<Car, 'id' | 'originalId'>,
): string | null {
  const key = car.originalId || car.id;
  if (!key) return null;
  return `/retro_cars_cf/${encodeURIComponent(key)}.jpg`;
}

// Набор гармоничных сдвигов оттенка, чтобы соседние машины одного кузова
// в автосалоне и гараже отличались цветом кузова
const HUE_ANGLES = [0, 24, -24, 52, -52, 105, 160, 210, -110];

export function getCarHueRotate(car: Pick<Car, 'id' | 'originalId' | 'name'>): number {
  const key = car.originalId || car.name || car.id || '';
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0;
  }
  return HUE_ANGLES[Math.abs(hash) % HUE_ANGLES.length];
}
