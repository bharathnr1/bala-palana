#!/usr/bin/env python3
"""Nightly transcription and audio retention (05-ops § Nightly job, D14).

- `feedback` rows with no transcript are downloaded from the private bucket,
  transcribed with faster-whisper `small` (int8, CPU) and updated.
- Audio is deleted once it has been transcribed and is older than
  `feedback_audio_retention_days`; `audio_deleted_at` is set.

Prints ids and counts only, never transcripts (D29). `--fixture` is the one
exception: it transcribes a local synthetic file for CI and prints it.

Env: DIRECT_URL, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
Optional: WHISPER_MODEL (default "small"), FEEDBACK_AUDIO_BUCKET
(default "feedback-audio").
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from typing import Callable

import psycopg

DEFAULT_MODEL = "small"
DEFAULT_BUCKET = "feedback-audio"
DEFAULT_RETENTION_DAYS = 90
BATCH_LIMIT = 100


def required_env(name: str) -> str:
    value = os.environ.get(name)
    if not value:
        raise RuntimeError(f"{name} is not set")
    return value


def load_model(name: str | None = None):
    """faster-whisper on CPU with int8 quantisation (D14)."""
    from faster_whisper import WhisperModel

    return WhisperModel(name or os.environ.get("WHISPER_MODEL", DEFAULT_MODEL),
                        device="cpu", compute_type="int8")


def transcribe_file(model, path: str) -> str:
    segments, _info = model.transcribe(path, language=None, vad_filter=True)
    return " ".join(segment.text.strip() for segment in segments).strip()


def transcribe_bytes(model, audio: bytes) -> str:
    with tempfile.NamedTemporaryFile(suffix=".webm") as tmp:
        tmp.write(audio)
        tmp.flush()
        return transcribe_file(model, tmp.name)


def storage_object_url(base: str, bucket: str, path: str) -> str:
    return f"{base}/storage/v1/object/{bucket}/{urllib.parse.quote(path, safe='/')}"


def download_audio(base: str, bucket: str, key: str, path: str) -> bytes:
    request = urllib.request.Request(
        storage_object_url(base, bucket, path),
        headers={"apikey": key, "Authorization": f"Bearer {key}"},
    )
    with urllib.request.urlopen(request, timeout=120) as response:
        return response.read()


def delete_audio(paths: list[str], *, base: str, bucket: str, key: str) -> None:
    """Delete objects; a missing object is already the desired state."""
    request = urllib.request.Request(
        f"{base}/storage/v1/object/{bucket}",
        data=json.dumps({"prefixes": paths}).encode(),
        method="DELETE",
        headers={
            "apikey": key,
            "Authorization": f"Bearer {key}",
            "content-type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            response.read()
    except urllib.error.HTTPError as error:
        if error.code != 404:
            raise


def mark_audio_missing(conn, feedback_id: str) -> None:
    """The object is already gone; stop retrying it, keep the transcript null."""
    with conn.transaction():
        conn.execute(
            "update feedback set audio_deleted_at = now() where id = %s",
            (feedback_id,),
        )


def transcribe_pending(conn, *, base: str, bucket: str, key: str) -> int:
    rows = conn.execute(
        """
        select id, audio_path from feedback
        where transcript is null and audio_path is not null and audio_deleted_at is null
        order by created_at
        limit %s
        """,
        (BATCH_LIMIT,),
    ).fetchall()
    if not rows:
        return 0

    model = load_model()
    transcribed = 0
    for feedback_id, audio_path in rows:
        # One bad recording must not stop the rest of the batch (or retention).
        try:
            audio = download_audio(base, bucket, key, audio_path)
        except urllib.error.HTTPError as error:
            if error.code == 404:
                mark_audio_missing(conn, feedback_id)
                print(f"audio missing {feedback_id}")
            else:
                print(f"transcription failed {feedback_id}: HTTP {error.code}")
            continue
        except Exception as error:
            print(f"transcription failed {feedback_id}: {type(error).__name__}")
            continue

        try:
            text = transcribe_bytes(model, audio)
        except Exception as error:
            print(f"transcription failed {feedback_id}: {type(error).__name__}")
            continue

        if not text:
            # Silence or noise: leave the row pending rather than storing an
            # empty transcript and later deleting the only recording of it.
            print(f"no speech detected {feedback_id}")
            continue

        with conn.transaction():
            conn.execute(
                """
                update feedback
                set transcript = %s, transcribed_at = now()
                where id = %s
                """,
                (text, feedback_id),
            )
        transcribed += 1
        # Ids only: the transcript is a private voice note (D29).
        print(f"transcribed {feedback_id}")
    return transcribed


def retention_days(conn) -> int:
    row = conn.execute(
        "select value from setting where key = 'feedback_audio_retention_days'"
    ).fetchone()
    value = row[0] if row else DEFAULT_RETENTION_DAYS
    try:
        days = int(value)
    except (TypeError, ValueError):
        return DEFAULT_RETENTION_DAYS
    return days if days > 0 else DEFAULT_RETENTION_DAYS


def apply_retention(
    conn,
    *,
    base: str,
    bucket: str,
    key: str,
    delete_objects: Callable[[list[str]], None] | None = None,
) -> int:
    """Delete audio 90 days after transcription by default (D14)."""
    days = retention_days(conn)
    rows = conn.execute(
        """
        select id, audio_path from feedback
        where transcribed_at is not null
          and audio_deleted_at is null
          and audio_path is not null
          and transcribed_at < now() - make_interval(days => %s)
        order by transcribed_at
        limit %s
        """,
        (days, BATCH_LIMIT),
    ).fetchall()
    if not rows:
        return 0

    delete = delete_objects or (
        lambda paths: delete_audio(paths, base=base, bucket=bucket, key=key)
    )
    for feedback_id, audio_path in rows:
        delete([audio_path])
        with conn.transaction():
            conn.execute(
                "update feedback set audio_deleted_at = now() where id = %s",
                (feedback_id,),
            )
        print(f"audio deleted {feedback_id}")
    return len(rows)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--fixture",
        help="transcribe one local synthetic recording and exit (CI)",
    )
    args = parser.parse_args()

    if args.fixture:
        text = transcribe_file(load_model(), args.fixture)
        print(f"fixture transcript: {text}")
        return 0 if text else 1

    base = required_env("SUPABASE_URL").rstrip("/")
    key = required_env("SUPABASE_SERVICE_ROLE_KEY")
    bucket = os.environ.get("FEEDBACK_AUDIO_BUCKET", DEFAULT_BUCKET)

    # Autocommit keeps each statement its own transaction; the explicit
    # `with conn.transaction()` blocks below then commit their updates.
    with psycopg.connect(required_env("DIRECT_URL"), autocommit=True) as conn:
        transcribed = transcribe_pending(conn, base=base, bucket=bucket, key=key)
        deleted = apply_retention(conn, base=base, bucket=bucket, key=key)
        print(f"transcription: {transcribed} transcribed, {deleted} audio objects deleted")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as error:  # fail loudly; the workflow emails the owner
        print(f"transcribe failed: {error}", file=sys.stderr)
        sys.exit(1)
