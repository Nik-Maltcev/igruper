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

  3) Replicate API (https://replicate.com/account/api-tokens, ~$0.003/картинка на FLUX.1-schnell):
       $env:REPLICATE_API_TOKEN="r8_ваш_токен"
       python scripts/generate_retro_cars.py --provider replicate --style 32bit --limit 5

  4) Cloudflare Workers AI (БЕСПЛАТНО без карты, 10 000 Neurons/день на FLUX.1-schnell):
       $env:CLOUDFLARE_ACCOUNT_ID="ваш_account_id"
       $env:CLOUDFLARE_API_TOKEN="ваш_api_token"
       python scripts/generate_retro_cars.py --provider cloudflare --style 32bit --limit 5

Флаги:
  --provider <cloudflare|replicate|pollinations|gemini>  провайдер (по умолчанию cloudflare)
  --style <16bit|32bit>                       стиль графики (по умолчанию 32bit)
  --year <YYYY>                               только указанный год (напр. 1960)
  --limit <N>                                 ограничить число генераций за запуск
  --workers <N>                               параллельных потоков (по умолчанию 4)
  --delay <сек>                               пауза между запросами в потоке (по умолчанию 0.2)
  --force                                     перегенерировать существующие файлы
"""

import argparse
import base64
from concurrent.futures import ThreadPoolExecutor, as_completed
import io
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    Image = None


def optimize_car_card(raw_bytes: bytes, target_w: int = 560, target_h: int = 280) -> bytes:
    """Обрезает по центру под 2:1 (формат карточки 336x168) и сжимает в компактный JPEG (~25-35 КБ)."""
    if Image is None:
        return raw_bytes
    img = Image.open(io.BytesIO(raw_bytes)).convert("RGB")
    w, h = img.size
    target_ratio = target_w / target_h
    cur_ratio = w / h
    if cur_ratio < target_ratio:
        new_h = int(round(w / target_ratio))
        top = max(0, (h - new_h) // 2)
        img = img.crop((0, top, w, top + new_h))
    elif cur_ratio > target_ratio:
        new_w = int(round(h * target_ratio))
        left = max(0, (w - new_w) // 2)
        img = img.crop((left, 0, left + new_w, h))
    img = img.resize((target_w, target_h), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=84, optimize=True)
    return buf.getvalue()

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
            "Clean stylized arcade racing game car render (Need for Speed / Gran Turismo / Forza garage card style), "
            "sharp symmetrical automotive geometry, perfectly round wheels, crisp metallic reflections"
        )
    else:
        style_desc = (
            "Crisp 16-bit retro arcade pixel art illustration "
            "(SNES Top Gear / OutRun style), clean symmetrical car proportions, crisp pixel shading"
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


def _encode_multipart(fields: dict) -> tuple[bytes, str]:
    boundary = "----IgruperBoundary7MA4YWxkTrZu0gW"
    chunks = []
    for k, v in fields.items():
        chunks.append(f"--{boundary}\r\n".encode("utf-8"))
        chunks.append(f'Content-Disposition: form-data; name="{k}"\r\n\r\n'.encode("utf-8"))
        chunks.append(f"{v}\r\n".encode("utf-8"))
    chunks.append(f"--{boundary}--\r\n".encode("utf-8"))
    return b"".join(chunks), f"multipart/form-data; boundary={boundary}"


def gen_cloudflare(prompt: str, account_id: str, api_token: str, model: str, steps: int = 8) -> bytes:
    url = f"https://api.cloudflare.com/client/v4/accounts/{urllib.parse.quote(account_id)}/ai/run/{model}"
    if "flux-2" in model:
        payload, content_type = _encode_multipart(
            {
                "prompt": prompt,
                "width": 1024,
                "height": 576,
                "steps": max(4, min(28, steps)),
            }
        )
    else:
        body_obj = {"prompt": prompt}
        if "flux-1-schnell" in model:
            body_obj["steps"] = max(1, min(8, steps))
        elif "leonardo" in model:
            body_obj["width"] = 1024
            body_obj["height"] = 576
            body_obj["num_steps"] = max(4, min(25, steps))
        payload = json.dumps(body_obj).encode("utf-8")
        content_type = "application/json"

    req = urllib.request.Request(
        url,
        data=payload,
        headers={
            "Authorization": f"Bearer {api_token}",
            "Content-Type": content_type,
            "User-Agent": "igruper-retro-gen/1.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=90) as resp:
        ctype = (resp.headers.get("Content-Type") or "").lower()
        raw = resp.read()
    if "application/json" in ctype:
        data = json.loads(raw.decode("utf-8"))
        b64 = (data.get("result") or {}).get("image")
        if not b64:
            raise RuntimeError(f"Нет image в ответе Cloudflare: {str(data)[:300]}")
        return base64.b64decode(b64)
    return raw


def gen_replicate(prompt: str, api_token: str, model: str, seed: int) -> bytes:
    url = f"https://api.replicate.com/v1/models/{model}/predictions"
    payload = json.dumps(
        {
            "input": {
                "prompt": prompt,
                "aspect_ratio": "16:9",
                "output_format": "jpg",
                "output_quality": 86,
                "num_outputs": 1,
                "go_fast": True,
                "megapixels": "0.25",
                "seed": seed,
            }
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=payload,
        headers={
            "Authorization": f"Bearer {api_token}",
            "Content-Type": "application/json",
            "Prefer": "wait=60",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=90) as resp:
        pred = json.loads(resp.read().decode("utf-8"))

    # Если не успело за Prefer: wait — дожидаемся поллингом
    poll_url = pred.get("urls", {}).get("get")
    while pred.get("status") in ("starting", "processing") and poll_url:
        time.sleep(1.5)
        preq = urllib.request.Request(
            poll_url,
            headers={"Authorization": f"Bearer {api_token}"},
        )
        with urllib.request.urlopen(preq, timeout=60) as presp:
            pred = json.loads(presp.read().decode("utf-8"))

    if pred.get("status") != "succeeded":
        raise RuntimeError(f"Replicate status={pred.get('status')}: {pred.get('error')}")

    output = pred.get("output")
    img_url = output[0] if isinstance(output, list) and output else output
    if not img_url or not isinstance(img_url, str):
        raise RuntimeError(f"Нет URL картинки в ответе Replicate: {pred}")

    with urllib.request.urlopen(urllib.request.Request(img_url), timeout=60) as iresp:
        return iresp.read()


def generate_with_retry(car: dict, args, api_key: str, account_id: str = "") -> bytes:
    prompt = build_prompt(car, args.style)
    seed = abs(hash(car.get("id") or car.get("name"))) % 1_000_000
    for attempt in range(1, 5):
        try:
            if args.provider == "cloudflare":
                return gen_cloudflare(prompt, account_id, api_key, args.model, args.steps)
            if args.provider == "replicate":
                return gen_replicate(prompt, api_key, args.model, seed)
            if args.provider == "pollinations":
                return gen_pollinations(prompt, api_key, args.model, seed)
            return gen_gemini(prompt, api_key, args.model)
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and attempt < 4:
                wait = attempt * 3
                print(f"  ⏳ {car['id']}: HTTP {e.code}, повтор через {wait}с...", flush=True)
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
    parser.add_argument("--provider", choices=["cloudflare", "replicate", "pollinations", "gemini"], default="cloudflare")
    parser.add_argument("--style", choices=["16bit", "32bit"], default="32bit")
    parser.add_argument("--year", type=int, default=0)
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--workers", type=int, default=3)
    parser.add_argument("--delay", type=float, default=0.3)
    parser.add_argument("--steps", type=int, default=8)
    parser.add_argument("--model", type=str, default="")
    parser.add_argument("--out", type=str, default="")
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()

    out_dir = Path(args.out) if args.out else OUT_DIR
    if not out_dir.is_absolute():
        out_dir = ROOT / out_dir

    if not args.model:
        if args.provider == "cloudflare":
            args.model = "@cf/black-forest-labs/flux-1-schnell"
        elif args.provider == "replicate":
            args.model = "black-forest-labs/flux-schnell"
        elif args.provider == "pollinations":
            args.model = "flux"
        else:
            args.model = "gemini-2.5-flash-image"

    env_name = {
        "cloudflare": "CLOUDFLARE_API_TOKEN",
        "replicate": "REPLICATE_API_TOKEN",
        "pollinations": "POLLINATIONS_API_KEY",
        "gemini": "GEMINI_API_KEY",
    }[args.provider]
    api_key = os.environ.get(env_name, "").strip()
    account_id = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "").strip()
    if not api_key or (args.provider == "cloudflare" and not account_id):
        if args.provider == "cloudflare":
            print("❌ Не заданы CLOUDFLARE_ACCOUNT_ID и/или CLOUDFLARE_API_TOKEN.")
            print("PowerShell:")
            print('  $env:CLOUDFLARE_ACCOUNT_ID="ваш_account_id"')
            print('  $env:CLOUDFLARE_API_TOKEN="ваш_api_token"')
            print('  python scripts/generate_retro_cars.py --provider cloudflare --style 32bit --limit 5')
        else:
            print(f"❌ Не задан {env_name}.")
            print(f'PowerShell: $env:{env_name}="ваш_ключ"; python scripts/generate_retro_cars.py --provider {args.provider} --style {args.style} --limit 5')
        sys.exit(1)

    out_dir.mkdir(parents=True, exist_ok=True)
    cars = json.loads(CARS_PATH.read_text(encoding="utf-8"))

    queue = [c for c in cars if (not args.year or int(c.get("year") or 0) == args.year)]
    if not args.force:
        queue = [c for c in queue if not (out_dir / f"{c['id']}.jpg").exists()]
    if args.limit > 0:
        queue = queue[: args.limit]

    print(
        f"🎨 Старт ({args.provider}, {args.style}, модель {args.model}, потоков {args.workers}): "
        f"к обработке {len(queue)} из {len(cars)} авто -> {out_dir}",
        flush=True,
    )

    done = 0
    failed = 0
    consecutive_failures = 0
    stop_flag = False
    t0 = time.time()

    def process_one(car: dict):
        if stop_flag:
            return None
        out_file = out_dir / f"{car['id']}.jpg"
        img_bytes = generate_with_retry(car, args, api_key, account_id)
        out_file.write_bytes(optimize_car_card(img_bytes))
        if args.delay > 0:
            time.sleep(args.delay)
        return car, out_file.name

    with ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        futures = {pool.submit(process_one, car): car for car in queue}
        for fut in as_completed(futures):
            car = futures[fut]
            try:
                res = fut.result()
                if res is None:
                    continue
                _, fname = res
                done += 1
                consecutive_failures = 0
                total = done + failed
                rate = total / max(time.time() - t0, 0.1)
                eta_min = (len(queue) - total) / max(rate, 0.01) / 60.0
                print(f"✅ [{total}/{len(queue)}] {car.get('year')} {car.get('name')} -> {fname} (~{eta_min:.1f} мин)", flush=True)
            except Exception as exc:
                failed += 1
                consecutive_failures += 1
                total = done + failed
                msg = str(exc)
                print(f"❌ [{total}/{len(queue)}] {car['id']}: {msg}", flush=True)
                if "3036" in msg or "quota" in msg.lower() or "daily" in msg.lower() or consecutive_failures >= 5:
                    stop_flag = True
                    print("🛑 Дневная бесплатная квота исчерпана — останавливаемся, завтра продолжим с того же места!", flush=True)
                    for pending in futures:
                        pending.cancel()
                    break

    print(f"\n🏁 Готово! Успешно: {done}, ошибок: {failed}. Папка: {out_dir}")


if __name__ == "__main__":
    main()
