#!/usr/bin/env python3
"""
Generate 1,077 unique New Retro Wave studio car cards (560x280 JPEG)
using DreamShaper XL Turbo + ControlNet Canny SDXL on GPU (Vast.ai RTX 3090).

Pipeline per car:
1. Extract clean foreground car RGBA with rembg (u2net session reused).
2. Composite onto a procedural New Retro Wave dark indigo neon studio with:
   - Glowing hot-magenta ceiling neon bar + cyan/magenta side accents
   - Dynamic floor horizon aligned to exact tire bottom (zero levitation)
   - Realistic dark underbody/tire contact shadow + mirrored wet floor reflection
3. Single-pass DreamShaper XL Turbo + ControlNet Canny Img2Img (strength=0.65,
   cn_scale=0.65, 10 steps) to unify lighting/reflections and stylize cleanly
   while locking exact 1-to-1 headlights, grille, wheels, and silhouette.
4. Resize to 560x280 JPEG (quality=86, optimize=True) and zip when complete.
"""

import argparse
import json
import time
import urllib.parse
import zipfile
from pathlib import Path

import cv2
import numpy as np
import torch
from diffusers import (
    ControlNetModel,
    DPMSolverMultistepScheduler,
    StableDiffusionXLControlNetImg2ImgPipeline,
)
from PIL import Image, ImageDraw, ImageFilter
from rembg import new_session, remove


PROMPT = (
    "Auto Modellista cel-shaded new retro wave racing game car art, crisp ink outlines, "
    "vibrant glossy paint, parked in dark purple synthwave neon garage studio, "
    "glowing magenta pink ceiling light and cyan rim lights, wet reflective floor, "
    "clean round wheels, no logos, no text"
)
NEG_PROMPT = (
    "photograph, blurry, grainy, extra headlights, asymmetric headlights, "
    "deformed wheels, extra car, clutter, logo, badge, text, watermark"
)


def build_nrw_studio_scene(src_rgb: Image.Image, rembg_sess, W: int = 1024, H: int = 512) -> Image.Image:
    rgba = remove(src_rgb, session=rembg_sess).convert("RGBA")
    alpha_np = np.array(rgba.split()[3])
    alpha_np = np.where(alpha_np > 30, alpha_np, 0).astype(np.uint8)
    alpha = Image.fromarray(alpha_np)
    rgba.putalpha(alpha)

    bbox = alpha.getbbox()
    if not bbox:
        return src_rgb.resize((W, H), Image.Resampling.LANCZOS)

    x0, y0, x1, y1 = bbox
    bottom_cropped = y1 >= src_rgb.height - 2
    cw, ch = x1 - x0, y1 - y0
    car_crop = rgba.crop(bbox)

    max_w = int(W * 0.80)
    max_h = int(H * (0.82 if bottom_cropped else 0.72))
    scale = min(max_w / max(1, cw), max_h / max(1, ch))
    nw, nh = max(1, int(cw * scale)), max(1, int(ch * scale))
    car_resized = car_crop.resize((nw, nh), Image.Resampling.LANCZOS)

    px = (W - nw) // 2
    if bottom_cropped:
        ground_y = H
        py = H - nh
    else:
        ground_y = int(H * 0.84)
        py = ground_y - nh
        if py < int(H * 0.08):
            py = int(H * 0.08)
            ground_y = py + nh

    horizon_y = max(int(H * 0.56), ground_y - int(nh * 0.26))

    bg = np.zeros((H, W, 3), dtype=np.float32)
    ys = np.linspace(0, 1, H)[:, None]
    xs = np.linspace(-1, 1, W)[None, :]
    wall_mask = (np.arange(H)[:, None] < horizon_y).astype(np.float32)
    floor_mask = 1.0 - wall_mask

    bg[:, :, 0] += wall_mask * (18 + 24 * (1 - ys) + 22 * np.exp(-((ys * H - 24) / 42.0) ** 2))
    bg[:, :, 1] += wall_mask * (10 + 16 * np.exp(-((np.abs(xs) - 0.82) / 0.35) ** 2))
    bg[:, :, 2] += wall_mask * (38 + 34 * (1 - ys))

    fy = np.clip((np.arange(H)[:, None] - horizon_y) / max(1, H - horizon_y), 0, 1)
    bg[:, :, 0] += floor_mask * (14 + 34 * np.exp(-((xs) / 0.55) ** 2) * (1 - 0.4 * fy))
    bg[:, :, 1] += floor_mask * (14 + 26 * np.exp(-((np.abs(xs) - 0.72) / 0.38) ** 2) * (0.4 + 0.6 * fy))
    bg[:, :, 2] += floor_mask * (30 + 38 * (1 - 0.3 * fy))

    canvas = Image.fromarray(np.clip(bg, 0, 255).astype(np.uint8)).convert("RGBA")

    neon = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    nd = ImageDraw.Draw(neon)
    nd.rectangle([int(W * 0.16), 14, int(W * 0.84), 22], fill=(255, 20, 140, 255))
    nd.rectangle([int(W * 0.08), 22, int(W * 0.085), horizon_y - 4], fill=(0, 220, 255, 190))
    nd.rectangle([int(W * 0.915), 22, int(W * 0.92), horizon_y - 4], fill=(255, 20, 140, 190))
    canvas = Image.alpha_composite(canvas, neon.filter(ImageFilter.GaussianBlur(radius=18)))
    canvas = Image.alpha_composite(canvas, neon.filter(ImageFilter.GaussianBlur(radius=3)))

    if not bottom_cropped:
        refl = car_resized.transpose(Image.Transpose.FLIP_TOP_BOTTOM).filter(ImageFilter.GaussianBlur(radius=2.5))
        ra = np.array(refl.split()[3], dtype=np.float32)
        fade = np.linspace(0.42, 0.0, refl.height)[:, None]
        refl.putalpha(Image.fromarray(np.clip(ra * fade, 0, 255).astype(np.uint8)))
        canvas.paste(refl, (px, ground_y - 6), refl)

        shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        sd = ImageDraw.Draw(shadow)
        sd.ellipse([px + int(nw * 0.03), ground_y - 18, px + int(nw * 0.97), ground_y + 16], fill=(0, 0, 0, 220))
        sd.ellipse([px + int(nw * 0.06), ground_y - 10, px + int(nw * 0.94), ground_y + 8], fill=(0, 0, 0, 248))
        canvas = Image.alpha_composite(canvas, shadow.filter(ImageFilter.GaussianBlur(radius=10)))

    canvas.paste(car_resized, (px, py), car_resized)
    return canvas.convert("RGB")


def make_canny(pil_img: Image.Image, low: int = 75, high: int = 175) -> Image.Image:
    edges = cv2.Canny(np.array(pil_img), low, high)
    return Image.fromarray(np.stack([edges] * 3, axis=-1))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--repo", type=Path, default=Path("/workspace/igruper"))
    parser.add_argument("--out", type=Path, default=Path("/workspace/out_retro_unique"))
    parser.add_argument("--zip", type=Path, default=Path("/workspace/retro_cars_unique.zip"))
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--limit", type=int, default=0)
    args = parser.parse_args()

    cars = json.loads((args.repo / "cars_data.json").read_text(encoding="utf-8"))
    if args.limit > 0:
        cars = cars[: args.limit]

    args.out.mkdir(parents=True, exist_ok=True)
    rembg_sess = new_session("u2net")

    print("Loading DreamShaper XL Turbo + ControlNet Canny SDXL...", flush=True)
    controlnet = ControlNetModel.from_pretrained(
        "diffusers/controlnet-canny-sdxl-1.0",
        torch_dtype=torch.float16,
        variant="fp16",
    ).to("cuda")

    pipe = StableDiffusionXLControlNetImg2ImgPipeline.from_pretrained(
        "Lykon/dreamshaper-xl-v2-turbo",
        controlnet=controlnet,
        torch_dtype=torch.float16,
        variant="fp16",
    ).to("cuda")
    pipe.scheduler = DPMSolverMultistepScheduler.from_config(pipe.scheduler.config, use_karras_sigmas=True)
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
            rel = urllib.parse.unquote(str(car["image"])).lstrip("/")
            src_path = args.repo / "public" / rel
            src = Image.open(src_path).convert("RGB")
            studio = build_nrw_studio_scene(src, rembg_sess, 1024, 512)
            canny = make_canny(studio, 75, 175)
            seed = abs(hash(cid)) % (2**31)

            res = pipe(
                prompt=PROMPT,
                negative_prompt=NEG_PROMPT,
                image=studio,
                control_image=canny,
                controlnet_conditioning_scale=0.65,
                strength=0.65,
                num_inference_steps=10,
                guidance_scale=2.5,
                generator=torch.Generator(device="cuda").manual_seed(seed),
            ).images[0].resize((560, 280), Image.Resampling.LANCZOS)

            res.save(out_path, "JPEG", quality=86, optimize=True)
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
    if failed:
        print("Failed IDs:", failed[:20], flush=True)


if __name__ == "__main__":
    main()
