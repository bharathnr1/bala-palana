"""Tests for jobs/transcribe.py.

The fixture test needs faster-whisper and the committed synthetic recording.
The retention tests need a migrated Postgres in DIRECT_URL (CI provides one).
"""

from __future__ import annotations

import os
import sys
import unittest
from pathlib import Path

import psycopg

sys.path.insert(0, str(Path(__file__).resolve().parent))
import transcribe

FIXTURE = Path(__file__).resolve().parents[1] / "tests" / "fixtures" / "feedback-synthetic.wav"
DB_URL = os.environ.get("DIRECT_URL")


class FixtureTranscriptionTest(unittest.TestCase):
    def test_synthetic_recording_transcribes_to_non_empty_text(self) -> None:
        model = transcribe.load_model()
        text = transcribe.transcribe_file(model, str(FIXTURE))
        self.assertTrue(text.strip(), "the synthetic fixture produced no transcript")
        print(f"fixture transcript: {text}")


@unittest.skipUnless(DB_URL, "DIRECT_URL is not set")
class RetentionTest(unittest.TestCase):
    def setUp(self) -> None:
        self.conn = psycopg.connect(DB_URL, autocommit=True)
        self.addCleanup(self.close_connection)
        self.ids: list[str] = []
        self.conn.execute("delete from feedback where audio_path like 'feedback/test-%'")

    def close_connection(self) -> None:
        with self.conn.transaction():
            for feedback_id in self.ids:
                self.conn.execute("delete from feedback where id = %s", (feedback_id,))
        self.conn.close()

    def insert_feedback(
        self,
        *,
        audio_path: str,
        transcribed_days_ago: int | None,
    ) -> str:
        row = self.conn.execute(
            """
            insert into feedback (audio_path, transcript, transcribed_at, created_at)
            values (
              %s,
              case when %s::int is null then null else 'synthetic transcript' end,
              case when %s::int is null then null else now() - make_interval(days => %s) end,
              now() - make_interval(days => 120)
            )
            returning id
            """,
            (audio_path, transcribed_days_ago, transcribed_days_ago, transcribed_days_ago),
        ).fetchone()
        self.conn.commit()
        assert row is not None
        self.ids.append(str(row[0]))
        return str(row[0])

    def audio_deleted_at(self, feedback_id: str):
        row = self.conn.execute(
            "select audio_deleted_at from feedback where id = %s",
            (feedback_id,),
        ).fetchone()
        return row[0] if row else None

    def test_old_transcribed_audio_is_deleted(self) -> None:
        feedback_id = self.insert_feedback(
            audio_path="feedback/test-old.webm",
            transcribed_days_ago=100,
        )
        deleted: list[list[str]] = []

        count = transcribe.apply_retention(
            self.conn,
            base="http://storage.test",
            bucket="feedback-audio",
            key="test",
            delete_objects=deleted.append,
        )

        self.assertEqual(count, 1)
        self.assertEqual(deleted, [["feedback/test-old.webm"]])
        self.assertIsNotNone(self.audio_deleted_at(feedback_id))

    def test_recent_audio_is_kept(self) -> None:
        feedback_id = self.insert_feedback(
            audio_path="feedback/test-recent.webm",
            transcribed_days_ago=1,
        )
        deleted: list[list[str]] = []

        count = transcribe.apply_retention(
            self.conn,
            base="http://storage.test",
            bucket="feedback-audio",
            key="test",
            delete_objects=deleted.append,
        )

        self.assertEqual(count, 0)
        self.assertEqual(deleted, [])
        self.assertIsNone(self.audio_deleted_at(feedback_id))

    def test_untranscribed_audio_is_kept(self) -> None:
        feedback_id = self.insert_feedback(
            audio_path="feedback/test-pending.webm",
            transcribed_days_ago=None,
        )
        deleted: list[list[str]] = []

        count = transcribe.apply_retention(
            self.conn,
            base="http://storage.test",
            bucket="feedback-audio",
            key="test",
            delete_objects=deleted.append,
        )

        self.assertEqual(count, 0)
        self.assertEqual(deleted, [])
        self.assertIsNone(self.audio_deleted_at(feedback_id))

    def test_retention_setting_defaults_when_missing_or_invalid(self) -> None:
        with self.conn.transaction():
            self.conn.execute(
                "update setting set value = '0'::jsonb where key = 'feedback_audio_retention_days'"
            )
            self.assertEqual(transcribe.retention_days(self.conn), 90)
            self.conn.execute(
                "update setting set value = '90'::jsonb where key = 'feedback_audio_retention_days'"
            )


class StorageUrlTest(unittest.TestCase):
    def test_path_is_quoted_but_keeps_folder_separators(self) -> None:
        url = transcribe.storage_object_url(
            "https://example.test", "feedback-audio", "feedback/a b.webm"
        )
        self.assertEqual(
            url,
            "https://example.test/storage/v1/object/feedback-audio/feedback/a%20b.webm",
        )


if __name__ == "__main__":
    unittest.main()
