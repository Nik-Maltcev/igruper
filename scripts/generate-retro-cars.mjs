#!/usr/bin/env node
/**
 * Пакетная генерация уникальных ретро-карточек для всех авто из cars_data.json
 * через Gemini API (без логотипов, шильдиков и текста).
 *
 * Использование:
 *   set GEMINI_API_KEY=ваш_ключ
 *   node scripts/generate-retro-cars.mjs --limit 5              # тест на 5 машинах
 *   node scripts/generate-retro-cars.mjs --year 1960            # только эпоха 1960
 *   node scripts/generate-retro-cars.mjs --style 32bit          # 32-битный стиль (PS1/GT1)
 *   node scripts/generate-retro-cars.mjs                        # весь каталог (с автопродолжением)
 *
 * Флаги:
 *   --limit <N>         ограничить число генераций за запуск
 *   --year <YYYY>       генерировать только указанный год (напр. 1960)
 *   --style <16bit|32bit> стиль графики (по умолчанию 16bit)
 *   --concurrency <N>   параллельных запросов (по умолчанию 2)
 *   --delay <ms>        пауза между запросами в мс (по умолчанию 600)
 *   --model <id>        модель Gemini (по умолчанию gemini-2.5-flash-image)
 *   --force             перегенерировать уже существующие файлы
 */

import fs from 'node:fs';
import path from 'node:path';

const API_KEY = process.env.GEMINI_API_KEY;
if (!API_KEY) {
  console.error('❌ Не задан GEMINI_API_KEY.');
  console.error('PowerShell:  $env:GEMINI_API_KEY="ваш_ключ"; node scripts/generate-retro-cars.mjs --limit 5');
  process.exit(1);
}

// Парсим CLI-аргументы
const argv = process.argv.slice(2);
const getArg = (flag, fallback) => {
  const i = argv.indexOf(flag);
  return i !== -1 && argv[i + 1] ? argv[i + 1] : fallback;
};
const hasFlag = (flag) => argv.includes(flag);

const LIMIT = Number(getArg('--limit', '0')) || 0;
const FILTER_YEAR = Number(getArg('--year', '0')) || 0;
const STYLE = getArg('--style', '16bit');
const CONCURRENCY = Math.max(1, Number(getArg('--concurrency', '2')) || 2);
const DELAY_MS = Math.max(0, Number(getArg('--delay', '600')) || 600);
const MODEL = getArg('--model', 'gemini-2.5-flash-image');
const FORCE = hasFlag('--force');

const ROOT = process.cwd();
const CARS_PATH = path.join(ROOT, 'cars_data.json');
const OUT_DIR = path.join(ROOT, 'public', 'retro_cars_unique');
fs.mkdirSync(OUT_DIR, { recursive: true });

const cars = JSON.parse(fs.readFileSync(CARS_PATH, 'utf-8'));

// Детерминированная палитра покраски, чтобы соседние машины были разных цветов
const PAINT_COLORS = [
  'deep crimson red',
  'metallic cobalt blue',
  'british racing green',
  'warm sunburst yellow',
  'burnt tangerine orange',
  'pearl silver-grey',
  'midnight navy blue',
  'metallic burgundy wine',
  'vibrant turquoise teal',
  'cream ivory white',
  'gunmetal charcoal',
  'electric royal purple',
];

function pickColor(key) {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
  return PAINT_COLORS[Math.abs(h) % PAINT_COLORS.length];
}

function buildPrompt(car) {
  const tags = (car.tags || []).map((t) => t.toLowerCase());
  const has = (w) => tags.some((t) => t.includes(w));

  let bodyDesc = 'sports coupe';
  if (has('внедорожник')) bodyDesc = '4x4 off-road utility SUV';
  else if (has('hot hatch')) bodyDesc = 'sporty hot-hatch compact performance car';
  else if (has('хэтчб')) bodyDesc = 'compact hatchback car';
  else if (has('седан')) bodyDesc = '4-door touring sedan';
  else if (has('muscle')) bodyDesc = 'muscular fastback muscle car';
  else if (has('комфорт')) bodyDesc = 'luxury grand touring sedan';

  const extras = [];
  if (has('автоспорт')) extras.push('track motorsport aero package, wide fender flares, racing spoiler');
  if (has('widow maker') || car.carClass === 'S' || car.carClass === 'R') {
    extras.push('exotic low-slung supercar stance, aggressive air intakes');
  }

  let origin = '';
  if (has('франция')) origin = 'French';
  else if (has('италия')) origin = 'Italian';
  else if (has('германия')) origin = 'German';
  else if (has('сша')) origin = 'American';
  else if (has('япония')) origin = 'Japanese';

  // Убираем номер дубликата "#1", но используем модель как ориентир пропорций,
  // с жёстким запретом на логотипы, шильдики и текст
  const baseName = String(car.name || '').replace(/\s*#\d+\s*$/, '').trim();
  const color = pickColor(car.id || baseName);

  const styleDesc =
    STYLE === '32bit'
      ? 'Crisp 32-bit retro PlayStation / Sega Saturn era racing game pixel-shaded illustration (like Gran Turismo 1 / Ridge Racer Type 4 / Sega Rally), rich reflections, clean dithering'
      : 'Crisp 16-bit retro arcade pixel art illustration (like SNES Top Gear / OutRun / Horizon Chase), bold readable silhouette, clean pixel shading';

  return [
    `${styleDesc}, 16:9 widescreen aspect ratio.`,
    `Subject: a fictional debadged ${car.year || 1970} ${origin} ${bodyDesc} loosely inspired by the era proportions of "${baseName}", painted in ${color}.`,
    extras.length ? `Details: ${extras.join('; ')}.` : '',
    'Angle: 3/4 front-left view, parked on dark asphalt inside a moody dark indigo retro neon racing garage (#0d0d1a) with subtle cyan and amber rim lighting.',
    'STRICTLY NO real brand logos, NO manufacturer emblems, NO hood badges, NO license plate text, NO racing numbers, NO text or letters anywhere in the image.',
  ]
    .filter(Boolean)
    .join(' ');
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function generateOne(car, attempt = 1) {
  const prompt = buildPrompt(car);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent?key=${encodeURIComponent(API_KEY)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseModalities: ['IMAGE'],
        imageConfig: { aspectRatio: '16:9' },
      },
    }),
  });

  if (res.status === 429 || res.status >= 500) {
    if (attempt <= 4) {
      const wait = attempt * 3000;
      console.warn(`  ⏳ ${car.id}: HTTP ${res.status}, повтор через ${wait / 1000}с...`);
      await sleep(wait);
      return generateOne(car, attempt + 1);
    }
    throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  }

  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  }

  const json = await res.json();
  const parts = json?.candidates?.[0]?.content?.parts || [];
  const imgPart = parts.find((p) => p.inlineData?.data);
  if (!imgPart) {
    throw new Error(`Нет изображения в ответе для ${car.id}`);
  }

  return Buffer.from(imgPart.inlineData.data, 'base64');
}

// Формируем очередь с пропуском уже готовых файлов (resume)
let queue = cars.filter((c) => (!FILTER_YEAR || Number(c.year) === FILTER_YEAR));
if (!FORCE) {
  queue = queue.filter((c) => !fs.existsSync(path.join(OUT_DIR, `${c.id}.jpg`)));
}
if (LIMIT > 0) {
  queue = queue.slice(0, LIMIT);
}

console.log(
  `🎨 Генерация ретро-карточек (${STYLE}, модель: ${MODEL}): к обработке ${queue.length} из ${cars.length} авто.`,
);

let done = 0;
let failed = 0;
let cursor = 0;

async function worker() {
  while (cursor < queue.length) {
    const idx = cursor++;
    const car = queue[idx];
    const outFile = path.join(OUT_DIR, `${car.id}.jpg`);
    try {
      const buf = await generateOne(car);
      fs.writeFileSync(outFile, buf);
      done++;
      console.log(`✅ [${done + failed}/${queue.length}] ${car.year} ${car.name} -> ${car.id}.jpg`);
    } catch (err) {
      failed++;
      console.error(`❌ [${done + failed}/${queue.length}] ${car.id}: ${err.message}`);
    }
    if (DELAY_MS > 0) await sleep(DELAY_MS);
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
console.log(`\n🏁 Готово! Успешно: ${done}, ошибок: ${failed}. Файлы сохранены в public/retro_cars_unique/`);
