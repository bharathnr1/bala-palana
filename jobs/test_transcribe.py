"""Tests for jobs/transcribe.py.

CI runs the synthetic fixture through `transcribe.py --fixture`; these tests
cover the batch and retention rules against a migrated Postgres in DIRECT_URL.
"""

from __future__ import annotations

import os
import sys
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

import psycopg

sys.path.insert(0, str(Path(__file__).resolve().parent))
import transcribe

DB_URL = os.environ.get("DIRECT_URL")


@unittest.skipUnless(DB_URL, "DIRECT_URL is not set")
class DbTestCase(unittest.TestCase):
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
        assert row is not None
        self.ids.append(str(row[0]))
        return str(row[0])

    def column(self, feedback_id: str, name: str):
        row = self.conn.execute(
            f"select {name} from feedback where id = %s",
            (feedback_id,),
        ).fetchone()
        return row[0] if row else None


class RetentionTest(DbTestCase):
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
        self.assertIsNotNone(self.column(feedback_id, "audio_deleted_at"))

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
        self.assertIsNone(self.column(feedback_id, "audio_deleted_at"))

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
        self.assertIsNone(self.column(feedback_id, "audio_deleted_at"))

    def test_retention_setting_defaults_when_missing_or_invalid(self) -> None:
        # Each case rolls back, so the configured value is never clobbered.
        with self.conn.transaction():
            self.conn.execute(
                "delete from setting where key = 'feedback_audio_retention_days'"
            )
            self.assertEqual(transcribe.retention_days(self.conn), 90)
            raise psycopg.Rollback()

        with self.conn.transaction():
            self.conn.execute(
                "update setting set value = '\"abc\"'::jsonb"
                " where key = 'feedback_audio_retention_days'"
            )
            self.assertEqual(transcribe.retention_days(self.conn), 90)
            raise psycopg.Rollback()

        with self.conn.transaction():
            self.conn.execute(
                "update setting set value = '0'::jsonb"
                " where key = 'feedback_audio_retention_days'"
            )
            self.assertEqual(transcribe.retention_days(self.conn), 90)
            raise psycopg.Rollback()


class TranscribePendingTest(DbTestCase):
    def run_pending(self) -> int:
        return transcribe.transcribe_pending(
            self.conn,
            base="http://storage.test",
            bucket="feedback-audio",
            key="test",
        )

    def test_missing_audio_is_marked_deleted(self) -> None:
        feedback_id = self.insert_feedback(
            audio_path="feedback/test-missing.webm",
            transcribed_days_ago=None,
        )
        error = urllib.error.HTTPError(
            "http://storage.test/missing", 404, "Not Found", {}, None
        )

        with (
            mock.patch.object(transcribe, "load_model", return_value=object()),
            mock.patch.object(transcribe, "download_audio", side_effect=error),
        ):
            count = self.run_pending()

        self.assertEqual(count, 0)
        self.assertIsNotNone(self.column(feedback_id, "audio_deleted_at"))
        self.assertIsNone(self.column(feedback_id, "transcript"))

    def test_empty_transcript_stays_pending(self) -> None:
        feedback_id = self.insert_feedback(
            audio_path="feedback/test-silent.webm",
            transcribed_days_ago=None,
        )

        with (
            mock.patch.object(transcribe, "load_model", return_value=object()),
            mock.patch.object(transcribe, "download_audio", return_value=b"audio"),
            mock.patch.object(transcribe, "transcribe_bytes", return_value=""),
        ):
            count = self.run_pending()

        self.assertEqual(count, 0)
        self.assertIsNone(self.column(feedback_id, "transcript"))
        self.assertIsNone(self.column(feedback_id, "audio_deleted_at"))

    def test_one_bad_recording_does_not_stop_the_batch(self) -> None:
        bad_id = self.insert_feedback(
            audio_path="feedback/test-bad.webm",
            transcribed_days_ago=None,
        )
        good_id = self.insert_feedback(
            audio_path="feedback/test-good.webm",
            transcribed_days_ago=None,
        )

        def download(_base: str, _bucket: str, _key: str, path: str) -> bytes:
            if path == "feedback/test-bad.webm":
                raise OSError("decode failed")
            return b"audio"

        with (
            mock.patch.object(transcribe, "load_model", return_value=object()),
            mock.patch.object(transcribe, "download_audio", side_effect=download),
            mock.patch.object(transcribe, "transcribe_bytes", return_value="synthetic text"),
        ):
            count = self.run_pending()

        self.assertEqual(count, 1)
        self.assertIsNone(self.column(bad_id, "transcript"))
        self.assertEqual(self.column(good_id, "transcript"), "synthetic text")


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