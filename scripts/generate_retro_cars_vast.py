#!/usr/bin/env python3
"""
Генератор 1077 уникальных ретро-карточек авто на Vast.ai GPU (RTX 3090 / 4090, 24+ GB VRAM).
Модель: black-forest-labs/FLUX.1-schnell (Apache 2.0, без токена HuggingFace).

Запуск на инстансе Vast.ai (в Jupyter Terminal или SSH):
  pip install -q diffusers transformers accelerate safetensors sentencepiece protobuf pillow
  curl -sL https://raw.githubusercontent.com/Nik-Maltcev/igruper/main/scripts/generate_retro_cars_vast.py -o gen.py
  python3 gen.py --limit 10          # быстрая проба (10 авто, ~25 сек)
  python3 gen.py                     # весь каталог 1077 авто (~25-35 мин)
  python3 gen.py --style 32bit       # 32-битный стиль (PS1 / Gran Turismo 1)

Готовый архив сохраняется в /workspace/retro_cars_unique.zip
"""

import argparse
import json
import re
import shutil
import time
import urllib.request
from pathlib import Path

import torch
from diffusers import FluxPipeline
from PIL import Image

CARS_URL = "https://raw.githubusercontent.com/Nik-Maltcev/igruper/main/cars_data.json"
REPO_OUT = Path.cwd() / "public" / "retro_cars_unique"
REPO_CARS = Path.cwd() / "cars_data.json"
if REPO_CARS.exists():
    WORK_DIR = Path.cwd()
    CARS_PATH = REPO_CARS
    OUT_DIR = REPO_OUT
else:
    WORK_DIR = Path("/workspace") if Path("/workspace").exists() else Path.cwd()
    CARS_PATH = WORK_DIR / "cars_data.json"
    OUT_DIR = WORK_DIR / "retro_cars_unique"

PAINT_COLORS = [
    "deep crimson red",
    "metallic cobalt blue",
    "british racing green",
    "warm sunburst yellow",
    "burnt tangerine orange",
    "pearl silver grey",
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
    has = lambda w: any(w in t for t in tags)

    body = "sports coupe"
    if has("внедорожник"):
        body = "4x4 off-road utility SUV"
    elif has("hot hatch"):
        body = "sporty hot-hatch compact performance car"
    elif has("хэтчб"):
        body = "compact hatchback car"
    elif has("седан"):
        body = "4-door touring sedan"
    elif has("muscle"):
        body = "muscular fastback muscle car"
    elif has("комфорт"):
        body = "luxury grand touring sedan"

    extras = []
    if has("автоспорт"):
        extras.append("motorsport widebody aero, rear racing spoiler")
    if has("widow maker") or car.get("carClass") in ("S", "R"):
        extras.append("low-slung exotic mid-engine supercar stance")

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
    year = car.get("year") or 1970

    if style == "32bit":
        style_desc = (
            "Clean stylized arcade racing game car render (Need for Speed / Gran Turismo / Forza garage card style), "
            "sharp symmetrical automotive geometry, perfectly round wheels, crisp metallic reflections"
        )
    else:
        style_desc = (
            "Crisp 16-bit retro arcade pixel art illustration "
            "(SNES Top Gear and OutRun style), clean symmetrical car proportions, bold readable pixel shading"
        )

    parts = [
        f"{style_desc}.",
        f"3/4 front-left view of a fictional debadged {year} {origin} {body} loosely inspired by {base_name} era proportions, painted in {color}.",
        ("Details: " + ", ".join(extras) + ".") if extras else "",
        "Parked on dark asphalt inside a moody dark indigo retro neon racing garage (#0d0d1a) with subtle cyan and amber rim lighting.",
        "Strictly no brand logos, no manufacturer badges, no hood emblems, no license plate text, no numbers, no text anywhere.",
    ]
    return " ".join(p for p in parts if p)


def main():
    parser = argparse.ArgumentParser(description="Vast.ai FLUX.1-schnell retro car card generator")
    parser.add_argument("--style", choices=["16bit", "32bit"], default="32bit")
    parser.add_argument("--steps", type=int, default=6, help="Inference steps (4-8 for FLUX.1-schnell)")
    parser.add_argument("--limit", type=int, default=0, help="0 = all 1077 cars")
    parser.add_argument("--year", type=int, default=0, help="Filter by specific year (e.g. 1960)")
    parser.add_argument("--force", action="store_true", help="Overwrite existing files")
    parser.add_argument("--no-zip", action="store_true", help="Skip creating zip archive at the end")
    args = parser.parse_args()

    assert torch.cuda.is_available(), "❌ CUDA GPU не найден!"
    gpu_name = torch.cuda.get_device_name(0)
    vram_gb = torch.cuda.get_device_properties(0).total_memory / (1024**3)
    print(f"✅ GPU: {gpu_name} ({vram_gb:.1f} GB VRAM)")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    if not CARS_PATH.exists():
        print(f"⬇️ Скачиваем cars_data.json из GitHub...")
        urllib.request.urlretrieve(CARS_URL, CARS_PATH)

    cars = json.loads(CARS_PATH.read_text(encoding="utf-8"))
    queue = [c for c in cars if (not args.year or int(c.get("year") or 0) == args.year)]
    if not args.force:
        queue = [c for c in queue if not (OUT_DIR / f"{c['id']}.jpg").exists()]
    if args.limit > 0:
        queue = queue[: args.limit]

    print(f"📦 Всего в каталоге: {len(cars)} | К генерации: {len(queue)} | Стиль: {args.style}")
    if not queue:
        print("✨ Все машины уже сгенерированы!")
    else:
        print("⬇️ Загружаем black-forest-labs/FLUX.1-schnell (bf16)...")
        pipe = FluxPipeline.from_pretrained(
            "black-forest-labs/FLUX.1-schnell",
            torch_dtype=torch.bfloat16,
        )
        # Безопасно для 24 GB VRAM (RTX 3090/4090); на 48+ GB можно сразу .to("cuda")
        if vram_gb >= 38:
            pipe.to("cuda")
        else:
            pipe.enable_model_cpu_offload()
        pipe.set_progress_bar_config(disable=True)

        t0 = time.time()
        resample = Image.Resampling.NEAREST if args.style == "16bit" else Image.Resampling.LANCZOS

        for i, car in enumerate(queue, 1):
            prompt = build_prompt(car, args.style)
            seed = abs(hash(car["id"])) % (2**31)
            gen = torch.Generator(device="cpu").manual_seed(seed)

            img = pipe(
                prompt=prompt,
                width=1024,
                height=512,
                num_inference_steps=max(1, min(12, args.steps)),
                guidance_scale=0.0,
                max_sequence_length=256,
                generator=gen,
            ).images[0]

            img = img.resize((560, 280), resample)
            out_file = OUT_DIR / f"{car['id']}.jpg"
            img.save(out_file, "JPEG", quality=85, optimize=True)

            if i <= 5 or i % 10 == 0 or i == len(queue):
                elapsed = time.time() - t0
                rate = i / max(elapsed, 0.1)
                eta_min = (len(queue) - i) / max(rate, 0.001) / 60.0
                print(
                    f"✅ [{i}/{len(queue)}] {car.get('year')} {car.get('name')} "
                    f"| {rate:.2f} авто/с | осталось ~{eta_min:.1f} мин",
                    flush=True,
                )

    if not args.no_zip:
        zip_base = WORK_DIR / "retro_cars_unique"
        shutil.make_archive(str(zip_base), "zip", OUT_DIR)
        total_files = len(list(OUT_DIR.glob("*.jpg")))
        size_mb = (WORK_DIR / "retro_cars_unique.zip").stat().st_size / (1024 * 1024)
        print(f"\n🏁 Готово! Архив: {zip_base}.zip ({total_files} картинок, {size_mb:.1f} МБ)")


if __name__ == "__main__":
    main()
