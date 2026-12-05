"""Speech to text for technician voice notes.

Gemini accepts audio directly, so with a key this is one call. Without a key
the simulator sends the transcript text itself (the demo panel has a text box
next to the audio picker), and this module simply passes it through.
"""

from __future__ import annotations

import logging
from pathlib import Path

log = logging.getLogger(__name__)

TRANSCRIBE_PROMPT = (
    "Transcribe this automotive technician's voice note verbatim. Keep measurements and units exactly as spoken "
    "(for example '3 millimeters', '4 thirty-seconds'). Return only the transcript text."
)


class Transcriber:
    def __init__(self, api_key: str | None) -> None:
        self._client = None
        if api_key:
            try:
                from google import genai

                self._client = genai.Client(api_key=api_key)
            except Exception as exc:  # package missing
                log.warning("Gemini transcription unavailable: %s", exc)

    @property
    def available(self) -> bool:
        return self._client is not None

    async def transcribe(self, audio_path: Path, mime_type: str = "audio/mp4") -> str:
        if self._client is None:
            raise RuntimeError("no speech-to-text backend configured; send transcript text instead")
        from google.genai import types

        data = audio_path.read_bytes()
        resp = await self._client.aio.models.generate_content(
            model="gemini-2.5-flash",
            contents=[TRANSCRIBE_PROMPT, types.Part.from_bytes(data=data, mime_type=mime_type)],
        )
        return (resp.text or "").strip()
