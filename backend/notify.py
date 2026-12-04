"""Push notifications to the user's phone through a self-hosted ntfy server.

Athena publishes to ntfy on archer (NTFY_URL, normally http://127.0.0.1:2586) with a
publish-only access token. Notifications are off unless NTFY_TOKEN is set.
"""
import json
import os
import urllib.request

TOPIC_TASKS = os.environ.get("NTFY_TOPIC_TASKS", "athena-tasks")
TOPIC_WORKOUT = os.environ.get("NTFY_TOPIC_WORKOUT", "athena-workout")


def _url():
    return os.environ.get("NTFY_URL", "http://127.0.0.1:2586").rstrip("/")


def enabled():
    return bool(os.environ.get("NTFY_TOKEN"))


def send(topic, title, message, priority=3, tags=(), click=None):
    """Publish one notification. Raises on HTTP or connection errors."""
    msg = {"topic": topic, "title": title, "message": message, "priority": priority, "tags": list(tags)}
    click = click or os.environ.get("ATHENA_DASHBOARD_URL")
    if click:
        msg["click"] = click
    req = urllib.request.Request(
        _url(),
        data=json.dumps(msg).encode(),
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {os.environ.get('NTFY_TOKEN', '')}"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=10) as resp:
        return json.loads(resp.read() or b"{}")
