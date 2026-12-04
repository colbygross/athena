# Phone notifications (ntfy)

Athena sends reminders to your iPhone through a self-hosted [ntfy](https://ntfy.sh) server
running next to `athena-prod` on archer.

## What gets sent

| Reminder | When | Topic |
|---|---|---|
| Task digest: due today + overdue | `NOTIFY_DIGEST_TIME` (08:00), until noon | `athena-tasks` |
| Workout not logged, on training days | `NOTIFY_WORKOUT_TIME` (17:30) | `athena-workout` |
| Second workout nudge | `NOTIFY_WORKOUT_LATE_TIME` (20:30), until 23:00 | `athena-workout` |

- Each reminder fires at most once a day (`notifications_sent` table).
- Nothing is sent when there is nothing to say: no tasks are due, the workout is logged, or it's a rest day.
- Tasks from private notes show as "Private task".
- The check runs every minute inside `athena-prod`. If Athena is down for a reminder's whole window, that reminder is skipped, not sent late.

## How it flows (iPhone)

1. Athena publishes to ntfy on `127.0.0.1:2586` with a publish-only token.
2. ntfy forwards a wake-up containing only the message ID to ntfy.sh, which pushes it through Apple.
3. The ntfy app on the phone fetches the message text from archer at `NTFY_BASE_URL` (Funnel :8443).

The message text never leaves archer except to go to your phone.

## One-time setup on archer

After the PR is merged and deployed (the ntfy container starts automatically):

1. Expose ntfy publicly on Funnel port 8443 (needs sudo):

   ```bash
   sudo tailscale funnel --bg --https=8443 http://127.0.0.1:2586
   ```

2. Add to `~/ATHENA/.env`. `<host>` is the same host as `ATHENA_PUBLIC_URL`.

   ```
   NTFY_BASE_URL=https://<host>:8443
   ATHENA_DASHBOARD_URL=<the dashboard URL you open on your phone>
   ```

3. Create the users. You'll be asked for each password.

   ```bash
   cd ~/ATHENA && docker compose up -d ntfy
   docker exec -it ntfy ntfy user add phone
   docker exec ntfy ntfy access phone 'athena-*' read-only
   docker exec -it ntfy ntfy user add athena
   docker exec ntfy ntfy access athena 'athena-*' write-only
   docker exec ntfy ntfy token add athena
   ```

4. Put the printed token (`tk_…`) in `.env` as `NTFY_TOKEN=tk_…`, then restart Athena:

   ```bash
   docker compose up -d athena
   ```

5. Send a test notification:

   ```bash
   curl -X POST http://127.0.0.1:8000/api/notify/test
   ```

## On the iPhone

1. Install **ntfy** from the App Store and allow notifications.
2. In Settings → Users, add `https://<host>:8443` with the `phone` login.
3. Tap **+**, choose **Use another server**, enter `https://<host>:8443`, and subscribe to `athena-tasks`.
4. Do the same for `athena-workout`.

## Changing times

Set `NOTIFY_DIGEST_TIME`, `NOTIFY_WORKOUT_TIME` or `NOTIFY_WORKOUT_LATE_TIME` (24-hour `HH:MM`) in `.env`, then run `docker compose up -d athena`.
