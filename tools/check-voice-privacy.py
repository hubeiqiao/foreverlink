#!/usr/bin/env python3
"""Screen a 30 fps voice cut with local OCR. This still requires human review.

Pipe one sensitive term per line into stdin. Neither the terms nor recognized
text are written to disk or printed. Requires FFmpeg, ffprobe and Tesseract.
Use --language eng if the Simplified Chinese language pack is unavailable.
"""

import argparse
import json
import os
import re
import subprocess
import sys
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from fractions import Fraction
from itertools import islice


def normalized(text):
    return re.sub(r"[\W_]", "", unicodedata.normalize("NFKC", text).casefold())


def frames(path):
    metadata = subprocess.check_output([
        "ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
        "stream=width,height,avg_frame_rate,nb_frames", "-of", "json", path,
    ])
    stream = json.loads(metadata)["streams"][0]
    if Fraction(stream["avg_frame_rate"]) != 30:
        raise ValueError("Expected a 30 fps export")
    width, height = stream["width"], stream["height"]
    header = f"P5\n{width} {height}\n255\n".encode()
    size = width * height
    # Sample the first frame, then every 15th frame without duplicating frames.
    command = [
        "ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", path, "-map", "0:v:0",
        "-vf", r"select=not(mod(n\,15))", "-fps_mode", "passthrough",
        "-pix_fmt", "gray", "-f", "rawvideo", "-",
    ]
    with subprocess.Popen(command, stdout=subprocess.PIPE) as video:
        count = 0
        while True:
            pixels = video.stdout.read(size)
            if not pixels:
                break
            if len(pixels) != size:
                raise ValueError("Incomplete frame")
            yield header + pixels
            count += 1
        if video.wait() or count != (int(stream["nb_frames"]) + 14) // 15:
            raise ValueError("Incomplete video scan")


def recognize(image, language):
    return subprocess.check_output(
        ["tesseract", "stdin", "stdout", "-l", language, "--psm", "11", "--dpi", "200"],
        input=image, stderr=subprocess.PIPE, env={**os.environ, "OMP_THREAD_LIMIT": "1"},
    ).decode()


def scan(path, language, terms):
    hits = []
    count = readable = 0
    images = frames(path)
    with ThreadPoolExecutor(max_workers=4) as pool:
        # Keep only one batch of uncompressed frames in memory.
        while batch := list(islice(images, 8)):
            for text in pool.map(lambda image: recognize(image, language), batch):
                content = normalized(text)
                if any(term in content for term in terms):
                    hits.append(count / 2)
                readable += bool(content)
                count += 1
    print(f"{count} samples, {readable} with text, {len(hits)} flagged")
    if hits:
        print("Inspect at seconds", *hits)
    return not count or bool(hits) or readable != count


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("video")
    parser.add_argument("--language", default="chi_sim+eng")
    args = parser.parse_args()
    # Tesseract can silently continue with a subset of the requested languages.
    installed = subprocess.check_output(["tesseract", "--list-langs"], text=True)
    if not set(args.language.split("+")).issubset(installed.splitlines()):
        parser.error("Install the requested Tesseract language packs first")
    terms = {normalized(line) for line in sys.stdin} - {""}
    if not terms:
        parser.error("Supply at least one search term on stdin")
    return int(scan(args.video, args.language, terms))


if __name__ == "__main__":
    sys.exit(main())
