"""Exercise an installed Alertmanager binary with a loopback-only receiver."""

import argparse
import datetime
import http.server
import json
from pathlib import Path
import secrets
import socket
import subprocess
import tempfile
import threading
import time
import urllib.request


def timestamp(seconds=0):
    return (
        datetime.datetime.now(datetime.timezone.utc)
        + datetime.timedelta(seconds=seconds)
    ).isoformat()


def verify(binary):
    with tempfile.TemporaryDirectory(prefix="cms-alert-fixture-") as scratch:
        folder = Path(scratch)
        token = secrets.token_urlsafe()
        token_file = folder / "token"
        token_file.write_text(token)
        token_file.chmod(0o600)
        notifications = []

        class Receiver(http.server.BaseHTTPRequestHandler):
            def do_POST(self):
                if (
                    self.path != "/alerts"
                    or self.headers.get("Authorization") != f"Bearer {token}"
                ):
                    self.send_error(403)
                    return
                data = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                notifications.append(data["status"])
                self.send_response(200)
                self.end_headers()

            def log_message(self, format, *args):
                pass

        with http.server.ThreadingHTTPServer(("127.0.0.1", 0), Receiver) as receiver:
            thread = threading.Thread(target=receiver.serve_forever, daemon=True)
            thread.start()
            try:
                exercise_alertmanager(binary, folder, receiver.server_port, token_file, notifications)
            finally:
                receiver.shutdown()
                thread.join(timeout=5)


def exercise_alertmanager(binary, folder, receiver_port, token_file, notifications):
    with socket.socket() as port_probe:
        port_probe.bind(("127.0.0.1", 0))
        address = f"127.0.0.1:{port_probe.getsockname()[1]}"

    template = Path(__file__).with_name("alertmanager") / "alertmanager.example.yml"
    config = folder / "alertmanager.yml"
    config.write_text(
        template.read_text()
        .replace("notification-fixture:8080", f"127.0.0.1:{receiver_port}")
        .replace("/run/secrets/alert_webhook_token", str(token_file))
        .replace("group_wait: 30s", "group_wait: 1s")
        .replace("group_interval: 5m", "group_interval: 2s")
    )

    with (folder / "alertmanager.log").open("w") as log:
        process = subprocess.Popen(
            [
                binary,
                f"--config.file={config}",
                f"--web.listen-address={address}",
                f"--storage.path={folder / 'data'}",
                "--cluster.listen-address=",
            ],
            stdout=log,
            stderr=subprocess.STDOUT,
        )
        try:
            base_url = f"http://{address}"
            for _ in range(50):
                try:
                    urllib.request.urlopen(f"{base_url}/-/ready", timeout=1).close()
                    break
                except OSError:
                    if process.poll() is not None:
                        break
                    time.sleep(0.1)
            else:
                raise RuntimeError("Alertmanager did not become ready")
            if process.poll() is not None:
                raise RuntimeError("Alertmanager exited before becoming ready")

            starts_at = timestamp()
            send_alert(base_url, starts_at, timestamp(120))
            expect_notifications(notifications, ["firing"])
            send_alert(base_url, starts_at, timestamp())
            expect_notifications(notifications, ["firing", "resolved"])
        finally:
            process.terminate()
            process.wait(timeout=5)


def send_alert(base_url, starts_at, ends_at):
    alert = {
        "labels": {"alertname": "ClinicApiUnavailable", "severity": "critical"},
        "annotations": {"summary": "Synthetic operations fixture"},
        "startsAt": starts_at,
        "endsAt": ends_at,
    }
    request = urllib.request.Request(
        f"{base_url}/api/v2/alerts",
        data=json.dumps([alert]).encode(),
        headers={"Content-Type": "application/json"},
    )
    urllib.request.urlopen(request, timeout=2).close()


def expect_notifications(notifications, expected):
    for _ in range(70):
        if notifications == expected:
            return
        time.sleep(0.1)
    raise AssertionError(f"Expected {expected}, received {notifications}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("alertmanager_binary")
    verify(parser.parse_args().alertmanager_binary)
    print("Authenticated firing and recovery notifications reached the loopback fixture.")
