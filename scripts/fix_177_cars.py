#!/usr/bin/env python3
"""
Fix all 177 curated car cards from scripts/fix_177_cars_data.json
using Lykon/dreamshaper-xl-v2-turbo + IP-Adapter SDXL + img2img.

Designed to run smoothly on Google Colab Free T4 (15 GB VRAM) or any CUDA GPU.
Outputs 560x280 JPEGs and packs them into fixed_177.zip (auto-downloads in Colab).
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
from PIL import Image, ImageEnhance
from transformers import CLIPVisionModelWithProjection


STYLE_TAIL = (
    "sharp 2d 32-bit arcade racing game art, Auto Modellista cel-shaded, crisp ink outlines, "
    "dark indigo new retro wave neon garage, glowing cyan and magenta neon strips, "
    "wet reflective floor, no logos, no text"
)
NEG_BASE = (
    "blurry, lowres, photorealistic, photograph, 3d render, multiple cars, "
    "cropped wheels, floating car, human, person, logo, emblem, badge, text, watermark, license plate"
)


def make_neutral_layout_template(repo: Path) -> Image.Image:
    """
    Create a neutral desaturated front-3/4-left NRW layout template from an existing
    well-framed card so NO orange tint ever bleeds into newly generated cars.
    """
    tpl_path = repo / "public" / "retro_cars_unique" / "bmw_2002.jpg"
    if not tpl_path.is_file():
        tpl_path = repo / "public" / "retro_cars_unique" / "ford_capri.jpg"
    img = Image.open(tpl_path).convert("RGB").resize((1024, 512), Image.Resampling.LANCZOS)
    # Desaturate to 15% color so car silhouette/angle is neutral gray, keeping dark indigo mood
    gray = ImageEnhance.Color(img).enhance(0.15)
    arr = np.array(gray, dtype=np.float32)
    # Subtle cool indigo tint for the dark garage walls
    arr[:, :, 0] *= 0.92
    arr[:, :, 1] *= 0.90
    arr[:, :, 2] = np.clip(arr[:, :, 2] * 1.12, 0, 255)
    return Image.fromarray(arr.astype(np.uint8))


def load_photo_ref(repo: Path, car: dict):
    rel = urllib.parse.unquote(str(car.get("image") or "")).lstrip("/")
    p = repo / "public" / rel
    if not rel or not p.is_file():
        return None
    img = Image.open(p).convert("RGB")
    w, h = img.size
    return img.crop((int(w * 0.08), int(h * 0.12), int(w * 0.92), int(h * 0.92)))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--repo", type=Path, default=Path(__file__).resolve().parent.parent)
    parser.add_argument("--out", type=Path, default=Path("/content/fixed_177") if Path("/content").exists() else Path("fixed_177"))
    parser.add_argument("--zip", type=Path, default=Path("/content/fixed_177.zip") if Path("/content").exists() else Path("fixed_177.zip"))
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--limit", type=int, default=0)
    args = parser.parse_args()

    cars_by_id = {c["id"]: c for c in json.loads((args.repo / "cars_data.json").read_text(encoding="utf-8"))}
    fixes = json.loads((args.repo / "scripts" / "fix_177_cars_data.json").read_text(encoding="utf-8"))
    if args.limit > 0:
        fixes = fixes[: args.limit]

    args.out.mkdir(parents=True, exist_ok=True)
    neutral_tpl = make_neutral_layout_template(args.repo)
    fallback_ref = Image.new("RGB", (512, 512), (24, 24, 36))

    vram_gb = torch.cuda.get_device_properties(0).total_memory / (1024 ** 3) if torch.cuda.is_available() else 0
    print(f"GPU VRAM: {vram_gb:.1f} GB | Loading DreamShaper XL Turbo + IP-Adapter SDXL...", flush=True)

    image_encoder = CLIPVisionModelWithProjection.from_pretrained(
        "h94/IP-Adapter", subfolder="sdxl_models/image_encoder", torch_dtype=torch.float16
    )
    pipe = StableDiffusionXLImg2ImgPipeline.from_pretrained(
        "Lykon/dreamshaper-xl-v2-turbo",
        image_encoder=image_encoder,
        torch_dtype=torch.float16,
        variant="fp16",
    )
    pipe.scheduler = DPMSolverMultistepScheduler.from_config(pipe.scheduler.config, use_karras_sigmas=True)
    pipe.load_ip_adapter("h94/IP-Adapter", subfolder="sdxl_models", weight_name="ip-adapter_sdxl.bin")
    pipe.set_progress_bar_config(disable=True)

    if vram_gb >= 20:
        pipe.to("cuda")
    else:
        # Fits comfortably inside Google Colab Free T4 (15 GB VRAM) with zero OOM!
        pipe.enable_model_cpu_offload()
        pipe.vae.enable_slicing()

    total = len(fixes)
    done = 0
    failed = []
    t0 = time.time()

    for idx, item in enumerate(fixes, 1):
        cid = item["id"]
        out_path = args.out / f"{cid}.jpg"
        if out_path.exists() and not args.force:
            done += 1
            continue

        try:
            mode = item["mode"]
            desc = item["desc"]
            ip_scale = float(item.get("ip_scale", 0.28))

            is_rear = "rear three-quarter view" in desc.lower()
            angle_str = "" if is_rear else "front three-quarter view facing left, "
            prompt = f"{desc}, {angle_str}{STYLE_TAIL}"
            neg = NEG_BASE if is_rear else (NEG_BASE + ", rear view, facing right, side profile")
            if "no orange" in desc.lower() or "no stripes" in desc.lower():
                neg += ", orange stripes, orange paint, racing stripes"

            if mode == "copy" and item.get("copy_from"):
                src_card = args.repo / "public" / "retro_cars_unique" / f"{item['copy_from']}.jpg"
                init_img = Image.open(src_card).convert("RGB").resize((1024, 512), Image.Resampling.LANCZOS)
                strength = 0.58
                pipe.set_ip_adapter_scale(0.0)
                ip_img = fallback_ref
            elif mode == "recolor":
                src_card = args.repo / "public" / "retro_cars_unique" / f"{cid}.jpg"
                if src_card.is_file():
                    init_img = Image.open(src_card).convert("RGB").resize((1024, 512), Image.Resampling.LANCZOS)
                    strength = 0.60
                else:
                    init_img = neutral_tpl
                    strength = 0.88
                pipe.set_ip_adapter_scale(0.0)
                ip_img = fallback_ref
            else:
                init_img = neutral_tpl
                strength = 0.88
                ref = load_photo_ref(args.repo, cars_by_id[cid]) if cid in cars_by_id else None
                if ref is not None and ip_scale > 0:
                    pipe.set_ip_adapter_scale(ip_scale)
                    ip_img = ref
                else:
                    pipe.set_ip_adapter_scale(0.0)
                    ip_img = fallback_ref

            seed = (abs(hash(cid)) + 777) % (2 ** 31)
            res = pipe(
                prompt=prompt,
                negative_prompt=neg,
                image=init_img,
                ip_adapter_image=ip_img,
                strength=strength,
                num_inference_steps=12,
                guidance_scale=2.8,
                generator=torch.Generator(device="cuda").manual_seed(seed),
            ).images[0].resize((560, 280), Image.Resampling.LANCZOS)

            res.save(out_path, "JPEG", quality=88, optimize=True)
            done += 1
        except Exception as e:
            failed.append((cid, str(e)))
            print(f"ERR {cid}: {e}", flush=True)

        if idx % 10 == 0 or idx == total:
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
    print(f"ALL DONE! {done}/{total} generated, {len(failed)} failed, zip={size_mb:.1f} MB -> {args.zip}", flush=True)

    # Auto-download in Google Colab if running inside Colab
    try:
        from google.colab import files
        print("Starting automatic browser download in Google Colab...", flush=True)
        files.download(str(args.zip))
    except Exception:
        pass


if __name__ == "__main__":
    main()
