#!/usr/bin/env python3
"""Bound backup retention while preserving one recent recovery point per period."""
import datetime as dt
import hashlib
import json
import os
import re
from pathlib import Path
import sys


def verified_pair(artifact: Path, expected_environment: str):
    manifest = artifact.with_name(artifact.name.removesuffix(".dump.gpg") + ".manifest.json")
    try:
        if (not re.fullmatch(r"\d{8}T\d{6}Z-[a-f0-9]{12}\.dump\.gpg", artifact.name)
                or artifact.is_symlink() or not artifact.is_file()
                or manifest.is_symlink() or not manifest.is_file()):
            return None
        data = json.loads(manifest.read_text())
        with artifact.open("rb") as source:
            digest = hashlib.file_digest(source, "sha256").hexdigest()
        created = dt.datetime.fromisoformat(data["createdAt"].replace("Z", "+00:00"))
        if (data.get("schemaVersion") != 1 or data.get("status") != "offsite_verified"
                or data.get("sourceEnvironment") != expected_environment
                or data.get("backupId") != artifact.name.removesuffix(".dump.gpg")
                or created.tzinfo is None
                or data.get("artifact") != artifact.name
                or data.get("artifactBytes") != artifact.stat().st_size
                or data.get("ciphertextSha256") != digest):
            return None
        return manifest, data, created.astimezone(dt.timezone.utc)
    except (OSError, ValueError, KeyError, TypeError):
        return None


def choose(directory: Path, environment: str, now: dt.datetime, daily: int, weekly: int, monthly: int, hourly=24):
    entries = []
    for artifact in directory.glob("*.dump.gpg"):
        verified = verified_pair(artifact, environment)
        if verified:
            entries.append((artifact, *verified))
    entries.sort(key=lambda entry: entry[3], reverse=True)
    if not entries:
        raise ValueError("No verified offsite backup exists; retention is refused.")
    eligible = [entry for entry in entries if entry[3] <= now]
    if not eligible:
        raise ValueError("No non-future verified backup exists; retention is refused.")
    keep = {eligible[0][0]}
    hourly_groups, daily_groups, weekly_groups, monthly_groups = {}, {}, {}, {}
    for artifact, _manifest, _data, created in entries:
        elapsed = now - created
        age = elapsed.days
        if age < 0:
            keep.add(artifact)
        elif elapsed < dt.timedelta(hours=hourly):
            hourly_groups.setdefault(created.replace(minute=0, second=0, microsecond=0), artifact)
        elif age < daily:
            daily_groups.setdefault(created.date(), artifact)
        elif age < weekly:
            weekly_groups.setdefault(created.isocalendar()[:2], artifact)
        elif age < monthly:
            monthly_groups.setdefault((created.year, created.month), artifact)
    keep.update(hourly_groups.values())
    keep.update(daily_groups.values())
    keep.update(weekly_groups.values())
    keep.update(monthly_groups.values())
    delete = []
    for artifact, manifest, _data, _created in entries:
        hold = artifact.with_suffix(artifact.suffix + ".hold")
        if artifact not in keep and not os.path.lexists(hold):
            delete.append((artifact, manifest))
    return keep, delete


def main():
    if len(sys.argv) not in (2, 3) or (len(sys.argv) == 3 and sys.argv[2] != "--apply"):
        raise SystemExit("Usage: retention.py <backup-directory> [--apply]")
    directory = Path(sys.argv[1]).resolve(strict=True)
    if not directory.is_dir() or directory == Path("/"):
        raise SystemExit("Retention target must be an explicit backup directory.")
    environment = os.environ.get("CMS_BACKUP_ENVIRONMENT")
    if not environment:
        raise SystemExit("CMS_BACKUP_ENVIRONMENT is required.")
    values = [int(os.environ.get(name, default)) for name, default in (
        ("CMS_BACKUP_DAILY_DAYS", "14"), ("CMS_BACKUP_WEEKLY_DAYS", "56"), ("CMS_BACKUP_MONTHLY_DAYS", "365"))]
    daily, weekly, monthly = values
    if not (1 <= daily < weekly < monthly <= 3650):
        raise SystemExit("Retention windows must satisfy 1 <= daily < weekly < monthly <= 3650.")
    hourly = int(os.environ.get("CMS_BACKUP_HOURLY_HOURS", "24"))
    if not 1 <= hourly <= daily * 24:
        raise SystemExit("Hourly retention must fit within the daily window.")
    keep, delete = choose(directory, environment, dt.datetime.now(dt.timezone.utc), daily, weekly, monthly, hourly)
    mode = "apply" if len(sys.argv) == 3 else "dry-run"
    if mode == "apply":
        maximum_age = int(os.environ.get("CMS_BACKUP_RETENTION_MAX_AGE_HOURS", "48"))
        if not 1 <= maximum_age <= 168:
            raise SystemExit("The retention freshness limit must be between 1 and 168 hours.")
        cutoff = dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=maximum_age)
        fresh = [verified_pair(artifact, environment) for artifact in keep]
        now = dt.datetime.now(dt.timezone.utc)
        if not any(item is not None and cutoff <= item[2] <= now for item in fresh):
            raise SystemExit("A recent verified backup is required before expiring any backups.")
    print(f"Retention {mode}: preserve {len(keep)} verified recovery point(s); {len(delete)} candidate(s).")
    for artifact, manifest in delete:
        print(f"candidate backup: {artifact.name}")
        if mode == "apply":
            artifact.unlink()
            manifest.unlink()


if __name__ == "__main__":
    main()
