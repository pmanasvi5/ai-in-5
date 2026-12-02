"""Generates real audio files for "Listen to Your 5" using edge-tts -- a free,
neural-quality text-to-speech service that needs no API key -- instead of
relying on the browser's Web Speech API.

Why: iOS sandboxes installed Home Screen web apps so window.speechSynthesis
runs without error but produces no audio at all. That's a WebKit platform
limitation, not fixable from JavaScript. Plain <audio> playback of a real
file works everywhere, including that case, so pre-generating the briefing
server-side and shipping it as static files sidesteps the whole problem.

Segments mirror the client's spoken phrasing (intro, one per story, closing)
so the fallback browser-TTS path and the real-audio path read the same way.
Non-fatal by design: any failure here just means the client falls back to
its own Web Speech synthesis, same as if this feature didn't exist for that
day's digest.
"""
from __future__ import annotations

import asyncio
import shutil
import sys
import traceback
from datetime import datetime, timedelta
from pathlib import Path

import edge_tts

from common import DATA_DIR

AUDIO_DIR = DATA_DIR / "audio"
VOICE = "en-US-AriaNeural"
# Audio is a "listen to today" feature, not meant for deep archive browsing,
# so old segment files are pruned to keep the repo/site from growing
# unbounded (JSON digests stay forever; only the heavier audio is capped).
RETENTION_DAYS = 30

STORY_OPENERS = ["First up", "Next", "Then", "After that", "And finally"]


def _spoken_date(date_str: str) -> str:
    y, m, d = (int(p) for p in date_str.split("-"))
    return datetime(y, m, d).strftime("%A, %B %-d")


def build_segments(stories: list[dict], today: str) -> list[str]:
    intro = f"Here's your AI in 5 briefing for {_spoken_date(today)}. {len(stories)} stories today."
    segments = [intro]
    for i, story in enumerate(stories):
        opener = STORY_OPENERS[i] if i < len(STORY_OPENERS) else "Also"
        parts = [f"{opener}: {story['headline']}."]
        if story.get("quickScoop"):
            parts.append(story["quickScoop"])
        if story.get("whyItMatters"):
            parts.append(f"Here's why it matters. {story['whyItMatters']}")
        segments.append(" ".join(parts))
    segments.append("That's your five for today. Stay curious.")
    return segments


async def _synthesize(text: str, path: Path) -> None:
    communicate = edge_tts.Communicate(text, VOICE)
    await communicate.save(str(path))


async def _synthesize_all(segments: list[str], out_dir: Path) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    for i, text in enumerate(segments):
        await _synthesize(text, out_dir / f"{i}.mp3")


def _prune_old_audio(today: str) -> None:
    if not AUDIO_DIR.exists():
        return
    cutoff = datetime.strptime(today, "%Y-%m-%d") - timedelta(days=RETENTION_DAYS)
    for entry in AUDIO_DIR.iterdir():
        if not entry.is_dir():
            continue
        try:
            entry_date = datetime.strptime(entry.name, "%Y-%m-%d")
        except ValueError:
            continue
        if entry_date < cutoff:
            shutil.rmtree(entry, ignore_errors=True)


def generate_audio_briefing(stories: list[dict], today: str) -> list[str] | None:
    """Returns digest-relative URLs for the generated segment audio files
    (one per `build_segments` entry), or None if generation failed."""
    if not stories:
        return None
    segments = build_segments(stories, today)
    out_dir = AUDIO_DIR / today
    try:
        asyncio.run(_synthesize_all(segments, out_dir))
    except Exception:
        print("Audio synthesis failed (non-fatal, client falls back to browser TTS):", file=sys.stderr)
        traceback.print_exc()
        shutil.rmtree(out_dir, ignore_errors=True)
        return None

    _prune_old_audio(today)
    return [f"data/audio/{today}/{i}.mp3" for i in range(len(segments))]
