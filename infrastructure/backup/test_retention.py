import datetime as dt
import hashlib
import json
from pathlib import Path
import tempfile
import unittest

from retention import choose


class RetentionTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.directory = Path(self.temporary.name)
        self.now = dt.datetime(2026, 12, 8, 12, 30, tzinfo=dt.timezone.utc)

    def tearDown(self):
        self.temporary.cleanup()

    def add_backup(self, days_ago, suffix=""):
        created = self.now - dt.timedelta(days=days_ago)
        if suffix:
            created -= dt.timedelta(minutes=10)
        name = created.strftime("%Y%m%dT%H%M%SZ") + "-" + hashlib.sha256(suffix.encode()).hexdigest()[:12]
        artifact = self.directory / f"{name}.dump.gpg"
        payload = f"synthetic ciphertext {name}".encode()
        artifact.write_bytes(payload)
        manifest = artifact.with_name(f"{name}.manifest.json")
        manifest.write_text(json.dumps({
            "schemaVersion": 1,
            "backupId": name,
            "status": "offsite_verified",
            "sourceEnvironment": "synthetic-test",
            "artifact": artifact.name,
            "artifactBytes": len(payload),
            "ciphertextSha256": hashlib.sha256(payload).hexdigest(),
            "createdAt": created.isoformat(),
        }))
        return artifact, manifest

    def test_keeps_latest_and_daily_weekly_monthly_recovery_points(self):
        current = self.add_backup(0)[0]
        yesterday = self.add_backup(1)[0]
        old_same_day = self.add_backup(1, "-older")[0]
        weekly = self.add_backup(20)[0]
        monthly = self.add_backup(120)[0]
        expired = self.add_backup(500)[0]
        keep, delete = choose(self.directory, "synthetic-test", self.now, 14, 56, 365)
        self.assertTrue({current, yesterday, weekly, monthly}.issubset(keep))
        self.assertEqual({old_same_day, expired}, {artifact for artifact, _ in delete})

    def test_invalid_manifest_and_legal_hold_are_preserved(self):
        artifact, manifest = self.add_backup(0)
        held, _ = self.add_backup(20)
        held.with_suffix(held.suffix + ".hold").touch()
        _, candidate = self.add_backup(500)
        candidate.write_text("not a manifest")
        keep, delete = choose(self.directory, "synthetic-test", self.now, 14, 56, 365)
        self.assertIn(artifact, keep)
        self.assertNotIn(held, {file for pair in delete for file in pair})
        self.assertNotIn(candidate, {file for pair in delete for file in pair})


    def test_recent_hourly_points_and_future_dates_are_preserved(self):
        current, _ = self.add_backup(0)
        same_hour, _ = self.add_backup(0, "same-hour")
        yesterday, _ = self.add_backup(1)
        future, _ = self.add_backup(-1)
        keep, delete = choose(self.directory, "synthetic-test", self.now, 14, 56, 365)
        self.assertTrue({current, yesterday, future}.issubset(keep))
        self.assertEqual({same_hour}, {artifact for artifact, _ in delete})

    def test_symlink_pairs_and_dangling_hold_markers_are_never_expired(self):
        self.add_backup(0)
        held, _ = self.add_backup(500)
        held.with_suffix(held.suffix + ".hold").symlink_to(self.directory / "missing-hold")
        linked, _ = self.add_backup(501)
        destination = self.directory / "other-file"
        linked.rename(destination)
        linked.symlink_to(destination)
        _, delete = choose(self.directory, "synthetic-test", self.now, 14, 56, 365)
        self.assertFalse(delete)


if __name__ == "__main__":
    unittest.main()
