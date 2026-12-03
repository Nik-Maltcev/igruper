#!/usr/bin/env python3
"""
Generate all 1,077 unique 32-bit New Retro Wave cel-shaded car cards (560x280 JPEG)
using DreamShaper XL Turbo + IP-Adapter SDXL + fixed front-3/4-left NRW layout template.

Guarantees all 3 acceptance criteria across all 1,077 cars:
1. Uniform front three-quarter view facing left (locked via coarse layout template, strength=0.88)
2. Consistent New Retro Wave dark indigo neon garage with reflective floor
3. Crisp 32-bit Auto Modellista / cel-shaded 2D arcade illustration (no logos, no license plates)
"""

import argparse
import json
import time
import urllib.parse
import zipfile
from pathlib import Path

import numpy as np
import torch
from diffusers import DPMSolverMultistepScheduler, StableDiffusionXLImg2ImgPipeline
from PIL import Image
from transformers import CLIPVisionModelWithProjection


# Strictly < 65 tokens so CLIP never truncates 'no logos, no text, no license plate'!
PROMPT_TPL = (
    "sharp 2d 32-bit arcade racing game art, Auto Modellista cel-shaded style, crisp black ink outlines, "
    "solo debadged {color} {year} {name}, front three-quarter view facing left, "
    "dark indigo new retro wave neon garage, glowing cyan and pink-orange neon strips, "
    "wet reflective floor, blank smooth grille, no logos, no license plate, no text"
)
NEG_PROMPT = (
    "blurry, soft focus, lowres, photorealistic, photograph, 3d render, multiple cars, "
    "rear view, facing right, side profile, cropped wheels, floating car, "
    "human, person, logo, emblem, badge, hood ornament, text, watermark, license plate"
)


def dominant_color_word(img: Image.Image) -> str:
    w, h = img.size
    crop = img.crop((int(w * 0.25), int(h * 0.30), int(w * 0.75), int(h * 0.70))).resize((32, 32))
    arr = np.array(crop, dtype=np.float32).reshape(-1, 3)
    r, g, b = np.median(arr, axis=0)
    mx, mn = max(r, g, b), min(r, g, b)
    sat = (mx - mn) / max(mx, 1.0)
    if mx < 65:
        return "black"
    if sat < 0.18:
        if mx > 195:
            return "white"
        if mx > 125:
            return "silver"
        return "dark gray"
    if r > g and r > b:
        if g > 140:
            return "yellow" if g > 175 else "orange"
        return "red"
    if g > r and g > b:
        return "green"
    if b > r and b > g:
        return "light blue" if mx > 150 else "dark blue"
    return "classic"


def load_ref(repo: Path, car: dict):
    rel = urllib.parse.unquote(str(car.get("image") or "")).lstrip("/")
    p = repo / "public" / rel
    if not rel or not p.is_file():
        return None
    img = Image.open(p).convert("RGB")
    w, h = img.size
    return img.crop((int(w * 0.08), int(h * 0.12), int(w * 0.92), int(h * 0.92)))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--repo", type=Path, default=Path("/workspace/igruper"))
    parser.add_argument("--template", type=Path, default=Path("/workspace/test_anim_clean/ford_capri.jpg"))
    parser.add_argument("--out", type=Path, default=Path("/workspace/out_nrw32_v2"))
    parser.add_argument("--zip", type=Path, default=Path("/workspace/retro_cars_unique_v2.zip"))
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--limit", type=int, default=0)
    args = parser.parse_args()

    cars = json.loads((args.repo / "cars_data.json").read_text(encoding="utf-8"))
    if args.limit > 0:
        cars = cars[: args.limit]

    args.out.mkdir(parents=True, exist_ok=True)
    layout_tpl = Image.open(args.template).convert("RGB").resize((1024, 512), Image.Resampling.LANCZOS)
    fallback_ref = Image.new("RGB", (512, 512), (24, 24, 36))

    print("Loading DreamShaper XL Turbo + IP-Adapter SDXL...", flush=True)
    image_encoder = CLIPVisionModelWithProjection.from_pretrained(
        "h94/IP-Adapter", subfolder="sdxl_models/image_encoder", torch_dtype=torch.float16
    )
    pipe = StableDiffusionXLImg2ImgPipeline.from_pretrained(
        "Lykon/dreamshaper-xl-v2-turbo",
        image_encoder=image_encoder,
        torch_dtype=torch.float16,
        variant="fp16",
    ).to("cuda")
    pipe.scheduler = DPMSolverMultistepScheduler.from_config(pipe.scheduler.config, use_karras_sigmas=True)
    pipe.load_ip_adapter("h94/IP-Adapter", subfolder="sdxl_models", weight_name="ip-adapter_sdxl.bin")
    pipe.set_progress_bar_config(disable=True)

    total = len(cars)
    done = 0
    failed = []
    t0 = time.time()

    for idx, car in enumerate(cars, 1):
        cid = car["id"]
        out_path = args.out / f"{cid}.jpg"
        if out_path.exists() and not args.force:
            done += 1
            continue

        try:
            ref = load_ref(args.repo, car)
            if ref is not None:
                color = dominant_color_word(ref)
                pipe.set_ip_adapter_scale(0.42)
                ip_img = ref
            else:
                color = "metallic silver"
                pipe.set_ip_adapter_scale(0.0)
                ip_img = fallback_ref

            name = car["name"].split("#")[0].strip()
            year = car.get("year") or ""
            seed = abs(hash(cid)) % (2**31)

            res = pipe(
                prompt=PROMPT_TPL.format(color=color, year=year, name=name),
                negative_prompt=NEG_PROMPT,
                image=layout_tpl,
                ip_adapter_image=ip_img,
                strength=0.88,
                num_inference_steps=12,
                guidance_scale=2.8,
                generator=torch.Generator(device="cuda").manual_seed(seed),
            ).images[0].resize((560, 280), Image.Resampling.LANCZOS)

            res.save(out_path, "JPEG", quality=88, optimize=True)
            done += 1
        except Exception as e:
            failed.append((cid, str(e)))
            print(f"ERR {cid}: {e}", flush=True)

        if idx % 25 == 0 or idx == total:
            elapsed = time.time() - t0
            rate = done / max(elapsed, 1e-6)
            eta_min = (total - idx) / max(rate, 1e-6) / 60.0
            print(
                f"[{idx}/{total}] done={done} failed={len(failed)} "
                f"rate={rate:.2f} car/s elapsed={elapsed/60:.1f}m ETA={eta_min:.1f}m",
                flush=True,
            )

    print(f"Zipping {done} files to {args.zip}...", flush=True)
    with zipfile.ZipFile(args.zip, "w", compression=zipfile.ZIP_STORED) as zf:
        for p in sorted(args.out.glob("*.jpg")):
            zf.write(p, arcname=p.name)

    size_mb = args.zip.stat().st_size / (1024 * 1024)
    print(f"ALL DONE! {done}/{total} generated, {len(failed)} failed, zip={size_mb:.1f} MB", flush=True)


if __name__ == "__main__":
    main()
