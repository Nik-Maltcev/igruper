#!/usr/bin/env python3
"""
Пакетная генерация уникальных ретро-карточек для всех авто из cars_data.json
прямо на Python 3 (без сторонних библиотек — только стандартный urllib).

Поддерживает два провайдера:
  1) Pollinations (бесплатный ключ на https://enter.pollinations.ai):
       $env:POLLINATIONS_API_KEY="ваш_ключ"
       python scripts/generate_retro_cars.py --provider pollinations --limit 5
       python scripts/generate_retro_cars.py --provider pollinations --year 1960
       python scripts/generate_retro_cars.py --provider pollinations

  2) Gemini API (https://aistudio.google.com/apikey):
       $env:GEMINI_API_KEY="ваш_ключ"
       python scripts/generate_retro_cars.py --provider gemini --limit 5

Флаги:
  --provider <pollinations|gemini>  провайдер (по умолчанию pollinations)
  --style <16bit|32bit>             стиль графики (по умолчанию 16bit)
  --year <YYYY>                     только указанный год (напр. 1960)
  --limit <N>                       ограничить число генераций за запуск
  --delay <сек>                     пауза между запросами (по умолчанию 1.5)
  --force                           перегенерировать существующие файлы
"""

import argparse
import base64
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CARS_PATH = ROOT / "cars_data.json"
OUT_DIR = ROOT / "public" / "retro_cars_unique"

PAINT_COLORS = [
    "deep crimson red",
    "metallic cobalt blue",
    "british racing green",
    "warm sunburst yellow",
    "burnt tangerine orange",
    "pearl silver-grey",
    "midnight navy blue",
    "metallic burgundy wine",
    "vibrant turquoise teal",
    "cream ivory white",
    "gunmetal charcoal",
    "electric royal purple",
]


def pick_color(key: str) -> str:
    h = 0
    for ch in key:
        h = (h * 31 + ord(ch)) & 0x7FFFFFFF
    return PAINT_COLORS[h % len(PAINT_COLORS)]


def build_prompt(car: dict, style: str) -> str:
    tags = [str(t).lower() for t in (car.get("tags") or [])]

    def has(word: str) -> bool:
        return any(word in t for t in tags)

    body_desc = "sports coupe"
    if has("внедорожник"):
        body_desc = "4x4 off-road utility SUV"
    elif has("hot hatch"):
        body_desc = "sporty hot-hatch compact performance car"
    elif has("хэтчб"):
        body_desc = "compact hatchback car"
    elif has("седан"):
        body_desc = "4-door touring sedan"
    elif has("muscle"):
        body_desc = "muscular fastback muscle car"
    elif has("комфорт"):
        body_desc = "luxury grand touring sedan"

    extras = []
    if has("автоспорт"):
        extras.append("track motorsport aero, wide fender flares, rear wing")
    if has("widow maker") or car.get("carClass") in ("S", "R"):
        extras.append("exotic low-slung supercar stance, side air intakes")

    origin = ""
    if has("франция"):
        origin = "French"
    elif has("италия"):
        origin = "Italian"
    elif has("германия"):
        origin = "German"
    elif has("сша"):
        origin = "American"
    elif has("япония"):
        origin = "Japanese"

    base_name = re.sub(r"\s*#\d+\s*$", "", str(car.get("name") or "")).strip()
    color = pick_color(str(car.get("id") or base_name))

    if style == "32bit":
        style_desc = (
            "Crisp 32-bit retro PlayStation era racing game illustration "
            "(Gran Turismo 1 / Ridge Racer Type 4 style), rich reflections"
        )
    else:
        style_desc = (
            "Crisp 16-bit retro arcade pixel art illustration "
            "(SNES Top Gear / OutRun style), clean pixel shading"
        )

    parts = [
        f"{style_desc}, 16:9 widescreen.",
        f'Fictional debadged {car.get("year") or 1970} {origin} {body_desc} '
        f'loosely inspired by era proportions of "{base_name}", painted in {color}.',
    ]
    if extras:
        parts.append("Details: " + "; ".join(extras) + ".")
    parts.append(
        "3/4 front-left view on dark asphalt in moody dark indigo neon garage (#0d0d1a) "
        "with cyan and amber rim lighting. NO logos, NO badges, NO emblems, NO text, NO numbers."
    )
    return " ".join(parts)


def gen_pollinations(prompt: str, api_key: str, model: str, seed: int) -> bytes:
    encoded = urllib.parse.quote(prompt, safe="")
    url = (
        f"https://gen.pollinations.ai/image/{encoded}"
        f"?model={urllib.parse.quote(model)}&width=640&height=360&nologo=true&seed={seed}"
    )
    req = urllib.request.Request(
        url,
        headers={
            "Authorization": f"Bearer {api_key}",
            "User-Agent": "igruper-retro-gen/1.0",
        },
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        return resp.read()


def gen_gemini(prompt: str, api_key: str, model: str) -> bytes:
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{urllib.parse.quote(model)}:generateContent?key={urllib.parse.quote(api_key)}"
    )
    payload = json.dumps(
        {
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {
                "responseModalities": ["IMAGE"],
                "imageConfig": {"aspectRatio": "16:9"},
            },
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    parts = data.get("candidates", [{}])[0].get("content", {}).get("parts", [])
    for p in parts:
        inline = p.get("inlineData") or {}
        if inline.get("data"):
            return base64.b64decode(inline["data"])
    raise RuntimeError("Нет изображения в ответе Gemini")


def generate_with_retry(car: dict, args, api_key: str) -> bytes:
    prompt = build_prompt(car, args.style)
    seed = abs(hash(car.get("id") or car.get("name"))) % 1_000_000
    for attempt in range(1, 5):
        try:
            if args.provider == "pollinations":
                return gen_pollinations(prompt, api_key, args.model, seed)
            return gen_gemini(prompt, api_key, args.model)
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and attempt < 4:
                wait = attempt * 3
                print(f"  ⏳ {car['id']}: HTTP {e.code}, повтор через {wait}с...")
                time.sleep(wait)
                continue
            body = e.read().decode("utf-8", errors="ignore")[:300]
            raise RuntimeError(f"HTTP {e.code}: {body}") from e
        except Exception:
            if attempt < 4:
                time.sleep(attempt * 3)
                continue
            raise
    raise RuntimeError("Не удалось сгенерировать после повторов")


def main():
    parser = argparse.ArgumentParser(description="Генератор уникальных ретро-карточек авто")
    parser.add_argument("--provider", choices=["pollinations", "gemini"], default="pollinations")
    parser.add_argument("--style", choices=["16bit", "32bit"], default="16bit")
    parser.add_argument("--year", type=int, default=0)
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--delay", type=float, default=1.5)
    parser.add_argument("--model", type=str, default="")
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()

    if not args.model:
        args.model = "flux" if args.provider == "pollinations" else "gemini-2.5-flash-image"

    env_name = "POLLINATIONS_API_KEY" if args.provider == "pollinations" else "GEMINI_API_KEY"
    api_key = os.environ.get(env_name, "").strip()
    if not api_key:
        print(f"❌ Не задан {env_name}.")
        if args.provider == "pollinations":
            print("Бесплатный ключ можно получить на https://enter.pollinations.ai")
        else:
            print("Ключ можно получить на https://aistudio.google.com/apikey")
        print(f'PowerShell: $env:{env_name}="ваш_ключ"; python scripts/generate_retro_cars.py --provider {args.provider} --limit 5')
        sys.exit(1)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    cars = json.loads(CARS_PATH.read_text(encoding="utf-8"))

    queue = [c for c in cars if (not args.year or int(c.get("year") or 0) == args.year)]
    if not args.force:
        queue = [c for c in queue if not (OUT_DIR / f"{c['id']}.jpg").exists()]
    if args.limit > 0:
        queue = queue[: args.limit]

    print(
        f"🎨 Старт ({args.provider}, {args.style}, модель {args.model}): "
        f"к обработке {len(queue)} из {len(cars)} авто."
    )

    done = 0
    failed = 0
    for idx, car in enumerate(queue, 1):
        out_file = OUT_DIR / f"{car['id']}.jpg"
        try:
            img_bytes = generate_with_retry(car, args, api_key)
            out_file.write_bytes(img_bytes)
            done += 1
            print(f"✅ [{idx}/{len(queue)}] {car.get('year')} {car.get('name')} -> {out_file.name}")
        except Exception as exc:
            failed += 1
            print(f"❌ [{idx}/{len(queue)}] {car['id']}: {exc}")
        if args.delay > 0 and idx < len(queue):
            time.sleep(args.delay)

    print(f"\n🏁 Готово! Успешно: {done}, ошибок: {failed}. Папка: {OUT_DIR}")


if __name__ == "__main__":
    main()
