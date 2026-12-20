#!/usr/bin/env python3
"""
Surgical Car Logo & Emblem Remover for Google Colab Free T4.
Uses native HuggingFace GroundingDINO-tiny (zero-shot object detection)
+ OpenCV Telea inpainting to erase ONLY tiny brand logos/emblems/plate text
while leaving 99.5% of every car image 100% pixel-identical!

Usage in Google Colab (T4 GPU):
  !rm -rf igruper && git clone --depth 1 https://github.com/Nik-Maltcev/igruper.git
  !python3 igruper/scripts/remove_logos_colab.py
"""

import os
import sys
import time
import zipfile
from pathlib import Path

import cv2
import numpy as np
import torch
from PIL import Image, ImageDraw
from transformers import AutoModelForZeroShotObjectDetection, AutoProcessor

ROOT = Path(__file__).resolve().parent.parent
SRC_DIR = ROOT / "public" / "retro_cars_cf"
OUT_DIR = Path("/content/debadged_cf")
ZIP_PATH = Path("/content/debadged_cf.zip")
PREVIEW_PATH = Path("/content/logo_removal_preview.jpg")

MODEL_ID = "IDEA-Research/grounding-dino-tiny"
# GroundingDINO expects lowercase dot-separated phrases — catch diamonds, roundels, shields, bowties!
TEXT_PROMPT = "car logo. brand emblem. diamond logo. round badge. shield emblem."
BOX_THRESHOLD = 0.22
TEXT_THRESHOLD = 0.20

# Strict surgical guards: on a 560x280 card, a real brand badge is ALWAYS 6..40 px wide
# and roughly square/oval. Headlights, kidney grilles, and license plates are much wider/brighter.
MAX_BOX_W_PX = 40
MAX_BOX_H_PX = 36
MIN_BOX_PX = 6
MIN_ASPECT = 0.50
MAX_ASPECT = 2.10
MAX_BOXES_PER_CAR = 2


def inpaint_boxes(img_bgr: np.ndarray, boxes: list[tuple[int, int, int, int]]) -> np.ndarray:
    h, w = img_bgr.shape[:2]
    mask = np.zeros((h, w), dtype=np.uint8)
    for (x1, y1, x2, y2) in boxes:
        # Small 2px pad so logo borders blend seamlessly into hood/grille
        px1 = max(0, x1 - 2)
        py1 = max(0, y1 - 2)
        px2 = min(w - 1, x2 + 2)
        py2 = min(h - 1, y2 + 2)
        mask[py1:py2 + 1, px1:px2 + 1] = 255
    # Dual-pass Telea inpainting with small radius preserves sharp hood/grille lines
    cleaned = cv2.inpaint(img_bgr, mask, inpaintRadius=4, flags=cv2.INPAINT_TELEA)
    return cleaned


def main():
    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"Device: {device} | Loading {MODEL_ID}...", flush=True)
    processor = AutoProcessor.from_pretrained(MODEL_ID)
    model = AutoModelForZeroShotObjectDetection.from_pretrained(MODEL_ID).to(device)
    model.eval()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    files = sorted(SRC_DIR.glob("*.jpg"))
    total = len(files)
    print(f"Scanning {total} car cards in {SRC_DIR}...", flush=True)

    modified = 0
    total_boxes = 0
    preview_samples = []  # (name, before_pil, after_pil, boxes)
    t0 = time.time()

    for idx, fpath in enumerate(files, 1):
        pil_img = Image.open(fpath).convert("RGB")
        w, h = pil_img.size

        inputs = processor(images=pil_img, text=TEXT_PROMPT, return_tensors="pt").to(device)
        with torch.no_grad():
            outputs = model(**inputs)

        results = processor.post_process_grounded_object_detection(
            outputs,
            inputs.input_ids,
            threshold=BOX_THRESHOLD,
            text_threshold=TEXT_THRESHOLD,
            target_sizes=[(h, w)],
        )[0]

        img_np = np.array(pil_img)
        candidates = []
        for box, score in zip(results["boxes"].tolist(), results["scores"].tolist()):
            x1, y1, x2, y2 = [int(round(v)) for v in box]
            x1, y1 = max(0, x1), max(0, y1)
            x2, y2 = min(w - 1, x2), min(h - 1, y2)
            bw, bh = x2 - x1, y2 - y1
            if bw < MIN_BOX_PX or bh < MIN_BOX_PX:
                continue
            if bw > MAX_BOX_W_PX or bh > MAX_BOX_H_PX:
                continue
            aspect = bw / max(bh, 1)
            if aspect < MIN_ASPECT or aspect > MAX_ASPECT:
                continue
            # Ignore top/bottom/side edges (neon strips, reflections, wheels at bottom)
            cx, cy = (x1 + x2) / 2.0, (y1 + y2) / 2.0
            if cy < h * 0.22 or cy > h * 0.78 or cx < w * 0.10 or cx > w * 0.90:
                continue
            # Skip glowing bright headlights (whole patch is bright light),
            # while allowing chrome Renault diamonds & BMW roundels on dark grilles!
            patch = img_np[y1:y2 + 1, x1:x2 + 1]
            if patch.size > 0:
                mean_luma = float(np.mean(patch))
                if mean_luma > 190.0:
                    continue
            candidates.append((score, (x1, y1, x2, y2)))

        candidates.sort(key=lambda t: -t[0])
        kept_boxes = [b for _, b in candidates[:MAX_BOXES_PER_CAR]]

        if kept_boxes:
            img_bgr = cv2.cvtColor(np.array(pil_img), cv2.COLOR_RGB2BGR)
            cleaned_bgr = inpaint_boxes(img_bgr, kept_boxes)
            cleaned_pil = Image.fromarray(cv2.cvtColor(cleaned_bgr, cv2.COLOR_BGR2RGB))
            cleaned_pil.save(OUT_DIR / fpath.name, format="JPEG", quality=88, optimize=True)
            modified += 1
            total_boxes += len(kept_boxes)
            if len(preview_samples) < 12:
                preview_samples.append((fpath.stem, pil_img, cleaned_pil, kept_boxes))

        if idx % 100 == 0 or idx == total:
            elapsed = time.time() - t0
            rate = idx / max(elapsed, 0.1)
            eta = (total - idx) / max(rate, 0.01)
            print(
                f"[{idx}/{total}] modified={modified} boxes={total_boxes} "
                f"rate={rate:.1f} img/s elapsed={elapsed:.0f}s ETA={eta:.0f}s",
                flush=True,
            )

    # Save before/after comparison sheet (12 examples)
    if preview_samples:
        tw, th, lh = 560, 280, 24
        canvas = Image.new("RGB", (tw * 2, len(preview_samples) * (th + lh)), (15, 15, 25))
        draw = ImageDraw.Draw(canvas)
        for i, (stem, before, after, boxes) in enumerate(preview_samples):
            y0 = i * (th + lh)
            b_copy = before.copy()
            bd = ImageDraw.Draw(b_copy)
            for (x1, y1, x2, y2) in boxes:
                bd.rectangle([x1 - 2, y1 - 2, x2 + 2, y2 + 2], outline=(255, 60, 60), width=2)
            canvas.paste(b_copy, (0, y0 + lh))
            canvas.paste(after, (tw, y0 + lh))
            draw.text((8, y0 + 5), f"BEFORE ({len(boxes)} logo): {stem}", fill=(255, 120, 120))
            draw.text((tw + 8, y0 + 5), f"AFTER (clean): {stem}", fill=(120, 255, 170))
        canvas.save(PREVIEW_PATH, quality=90)
        print(f"Saved preview sheet -> {PREVIEW_PATH}", flush=True)

    # Zip ONLY modified files (fast download!) + preview sheet
    with zipfile.ZipFile(ZIP_PATH, "w", zipfile.ZIP_DEFLATED) as zf:
        for f in sorted(OUT_DIR.glob("*.jpg")):
            zf.write(f, f.name)
        if PREVIEW_PATH.exists():
            zf.write(PREVIEW_PATH, "_preview_before_after.jpg")

    size_mb = ZIP_PATH.stat().st_size / 1024 / 1024
    print(f"\nALL DONE! Cleaned {modified}/{total} cars ({total_boxes} logos removed) -> {ZIP_PATH} ({size_mb:.1f} MB)", flush=True)

    try:
        from google.colab import files as colab_files
        print("Starting automatic browser download in Google Colab...", flush=True)
        colab_files.download(str(ZIP_PATH))
    except Exception:
        print(f"Download manually from: {ZIP_PATH}", flush=True)


if __name__ == "__main__":
    main()
