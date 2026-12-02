#!/usr/bin/env python3
"""
Генератор 1077 уникальных ретро-карточек авто на Vast.ai GPU (RTX 3090 / 4090, 24+ GB VRAM).
Поддерживает режим 1-в-1 перерисовки (img2img) из оригинальных фото public/cars_sm/
в двух стилях:
  - 16bit: SDXL + nerijs/pixel-art-xl LoRA (чёткий 16-битный пиксель-арт как в SNES Top Gear / OutRun)
  - 32bit: FLUX.1-schnell img2img (гладкий 32-битный аркадный рендер, ровная геометрия)

Запуск на инстансе Vast.ai:
  git clone --depth 1 https://github.com/Nik-Maltcev/igruper.git && cd igruper
  pip install -q diffusers transformers accelerate safetensors sentencepiece protobuf peft pillow
  python3 scripts/generate_retro_cars_vast.py --style 16bit --limit 6 --force   # проба 16bit img2img
  python3 scripts/generate_retro_cars_vast.py --style 32bit --limit 6 --force   # проба 32bit img2img
  python3 scripts/generate_retro_cars_vast.py --style 16bit --force             # все 1077 авто
"""

import argparse
import json
import re
import shutil
import time
import urllib.parse
from pathlib import Path

import torch
from diffusers import AutoPipelineForImage2Image, FluxImg2ImgPipeline
from PIL import Image

WORK_DIR = Path.cwd()
CARS_PATH = WORK_DIR / "cars_data.json"
SRC_PUBLIC = WORK_DIR / "public"
OUT_DIR_DEFAULT = WORK_DIR / "public" / "retro_cars_unique"


def load_source_image(car: dict, target_w: int, target_h: int) -> Image.Image | None:
    rel = urllib.parse.unquote(str(car.get("image") or "")).lstrip("/")
    src_path = SRC_PUBLIC / rel
    if not src_path.exists():
        return None
    img = Image.open(src_path).convert("RGB")
    # Обрезаем по центру под нужное соотношение (2:1) и приводим к размеру модели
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
    return img.resize((target_w, target_h), Image.Resampling.LANCZOS)


def build_prompt(car: dict, style: str) -> tuple[str, str]:
    base_name = re.sub(r"\s*#\d+\s*$", "", str(car.get("name") or "")).strip()
    year = car.get("year") or 1970

    if style == "16bit":
        prompt = (
            f"pixel art, 16-bit retro arcade racing game sprite of a {year} car, "
            f"exact same car body shape and angle, clean crisp pixel outlines, SNES Top Gear OutRun pixel art style, "
            f"debadged smooth grille, moody dark indigo retro neon garage background with subtle cyan and amber lighting, "
            f"no brand logos, no emblems, no text, no license plate letters"
        )
        negative = (
            "photorealistic, blurry, 3d render, watermark, text, logo, badge, emblem, "
            "deformed wheels, extra wheels, crooked car, low quality"
        )
        return prompt, negative

    prompt = (
        f"Clean stylized 32-bit arcade racing game car illustration (Gran Turismo / Need for Speed garage card style) "
        f"of this exact {year} car, preserving exact car silhouette, proportions, headlights, and camera angle, "
        f"crisp cel-shaded reflections, perfectly round wheels, debadged smooth front grille, "
        f"dark indigo neon garage lighting with subtle cyan and amber rim light, "
        f"strictly no brand logos, no manufacturer badges, no emblems, no text, no license plate text"
    )
    negative = (
        "watermark, text, logo, badge, emblem, deformed wheels, distorted geometry, wrong car body, blurry"
    )
    return prompt, negative


def main():
    parser = argparse.ArgumentParser(description="Vast.ai 1-to-1 img2img retro car card generator")
    parser.add_argument("--style", choices=["16bit", "32bit"], default="16bit")
    parser.add_argument("--strength", type=float, default=0.0, help="Denoising strength (default: 0.62 for 16bit, 0.58 for 32bit)")
    parser.add_argument("--steps", type=int, default=0, help="Inference steps (default: 24 for 16bit SDXL, 8 for 32bit FLUX)")
    parser.add_argument("--limit", type=int, default=0, help="0 = all 1077 cars")
    parser.add_argument("--ids", type=str, default="", help="Comma-separated specific car IDs to generate")
    parser.add_argument("--year", type=int, default=0, help="Filter by specific year")
    parser.add_argument("--out", type=str, default="", help="Custom output directory")
    parser.add_argument("--force", action="store_true", help="Overwrite existing files")
    parser.add_argument("--no-zip", action="store_true", help="Skip creating zip archive at the end")
    args = parser.parse_args()

    assert torch.cuda.is_available(), "❌ CUDA GPU не найден!"
    gpu_name = torch.cuda.get_device_name(0)
    vram_gb = torch.cuda.get_device_properties(0).total_memory / (1024**3)
    print(f"✅ GPU: {gpu_name} ({vram_gb:.1f} GB VRAM)", flush=True)

    out_dir = Path(args.out) if args.out else OUT_DIR_DEFAULT
    out_dir.mkdir(parents=True, exist_ok=True)

    cars = json.loads(CARS_PATH.read_text(encoding="utf-8"))
    if args.ids:
        wanted = {x.strip() for x in args.ids.split(",") if x.strip()}
        queue = [c for c in cars if c["id"] in wanted]
    else:
        queue = [c for c in cars if (not args.year or int(c.get("year") or 0) == args.year)]
        if not args.force:
            queue = [c for c in queue if not (out_dir / f"{c['id']}.jpg").exists()]
        if args.limit > 0:
            queue = queue[: args.limit]

    strength = args.strength if args.strength > 0 else (0.62 if args.style == "16bit" else 0.58)
    steps = args.steps if args.steps > 0 else (24 if args.style == "16bit" else 8)

    print(
        f"📦 Каталог: {len(cars)} | К генерации: {len(queue)} | Стиль: {args.style} (img2img, strength={strength}, steps={steps})",
        flush=True,
    )
    if not queue:
        print("✨ Все машины уже сгенерированы!")
        return

    if args.style == "16bit":
        print("⬇️ Загружаем SDXL + nerijs/pixel-art-xl LoRA...", flush=True)
        pipe = AutoPipelineForImage2Image.from_pretrained(
            "stabilityai/stable-diffusion-xl-base-1.0",
            torch_dtype=torch.float16,
            variant="fp16",
        ).to("cuda")
        pipe.load_lora_weights("nerijs/pixel-art-xl", weight_name="pixel-art-xl.safetensors")
        pipe.fuse_lora(lora_scale=1.1)
        gen_w, gen_h = 1024, 512
    else:
        print("⬇️ Загружаем black-forest-labs/FLUX.1-schnell (img2img, bf16)...", flush=True)
        pipe = FluxImg2ImgPipeline.from_pretrained(
            "black-forest-labs/FLUX.1-schnell",
            torch_dtype=torch.bfloat16,
        )
        if vram_gb >= 38:
            pipe.to("cuda")
        else:
            pipe.enable_model_cpu_offload()
        gen_w, gen_h = 1024, 512

    pipe.set_progress_bar_config(disable=True)

    t0 = time.time()
    for i, car in enumerate(queue, 1):
        src_img = load_source_image(car, gen_w, gen_h)
        if src_img is None:
            print(f"⚠️ [{i}/{len(queue)}] Нет исходника для {car['id']}", flush=True)
            continue

        prompt, negative = build_prompt(car, args.style)
        seed = abs(hash(car["id"])) % (2**31)

        if args.style == "16bit":
            gen = torch.Generator(device="cuda").manual_seed(seed)
            out_img = pipe(
                prompt=prompt,
                negative_prompt=negative,
                image=src_img,
                strength=strength,
                num_inference_steps=steps,
                guidance_scale=7.5,
                generator=gen,
            ).images[0]
            # Лёгкая пикселизация: 280x140 -> 560x280 NEAREST для хрустящего 16-bit вида
            out_img = out_img.resize((280, 140), Image.Resampling.BILINEAR).resize(
                (560, 280), Image.Resampling.NEAREST
            )
        else:
            gen = torch.Generator(device="cpu").manual_seed(seed)
            out_img = pipe(
                prompt=prompt,
                image=src_img,
                strength=strength,
                num_inference_steps=steps,
                guidance_scale=0.0,
                max_sequence_length=256,
                generator=gen,
            ).images[0]
            out_img = out_img.resize((560, 280), Image.Resampling.LANCZOS)

        out_file = out_dir / f"{car['id']}.jpg"
        out_img.save(out_file, "JPEG", quality=86, optimize=True)

        if i <= 6 or i % 10 == 0 or i == len(queue):
            elapsed = time.time() - t0
            rate = i / max(elapsed, 0.1)
            eta_min = (len(queue) - i) / max(rate, 0.001) / 60.0
            print(
                f"✅ [{i}/{len(queue)}] {car.get('year')} {car.get('name')} "
                f"| {rate:.2f} авто/с | осталось ~{eta_min:.1f} мин",
                flush=True,
            )

    if not args.no_zip:
        zip_base = WORK_DIR / f"retro_cars_{args.style}"
        shutil.make_archive(str(zip_base), "zip", out_dir)
        total_files = len(list(out_dir.glob("*.jpg")))
        size_mb = (WORK_DIR / f"retro_cars_{args.style}.zip").stat().st_size / (1024 * 1024)
        print(f"\n🏁 Готово! Архив: {zip_base}.zip ({total_files} картинок, {size_mb:.1f} МБ)", flush=True)


if __name__ == "__main__":
    main()
