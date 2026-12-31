# Stash for Android

A small native app that puts Stash in the Android share sheet. Share a link from any app and it waits on the phone until it reaches your hub, then the hub's `/v1/queue` decides what is saved. The app itself never talks to anything but your hub.

Plain Kotlin, no framework. The only dependency is WorkManager, which keeps retrying while the phone is offline or the hub machine is asleep.

## What you need

- Tailscale on the phone, on the same tailnet as the machine running the hub.
- A running stash hub (`stash-hub`) and its access token. On the laptop: `tr -d '\n' < ~/.local/share/stash/token`.
- The hub's tailnet address, e.g. `https://kinosmac.tail876c20.ts.net:8444` (the `tailscale serve` port, not the hub's own 4780).

## Install

Download `stash-android-apk` from the latest CI run (Actions → Android → Artifacts), or build it yourself:

```
cd stash/android
./gradlew assembleDebug
# app/build/outputs/apk/debug/app-debug.apk
```

Copy the APK to the phone and open it (allow "install unknown apps" when asked). Then open Stash once, enter the hub address and token, and tap Save.

## How a share flows

1. Share → Stash. `ShareActivity` pulls every `https?://` link out of the shared text, writes each to `queue.json` with a fixed `savedAt` and `suffix`, and finishes with a toast. No UI, no permission prompts.
2. `SendWorker` POSTs the whole outbox to `{hub}/v1/queue` as newline-delimited `{url, savedAt, suffix}` JSON with `Authorization: Bearer <token>`, exactly like the iPhone Shortcut.
3. Only ids in the reply's `saved` array are removed from the phone. Refused lines stay queued and are retried. A retry reuses the same `savedAt`/`suffix`, so the hub gives it the same id and cannot duplicate.
4. A one-time worker runs on every share and when settings are saved; a periodic worker (15 min, network required) keeps trying while the hub is unreachable.

The outbox lives in the app's private storage. Uninstalling the app loses anything not yet sent.

## Layout

- `Links.kt`: URL extraction from shared text.
- `QueueStore.kt`: the outbox file and id computation.
- `SendWorker.kt` + `Hub`: settings, WorkManager scheduling, the POST.
- `ShareActivity.kt`: the invisible share target.
- `MainActivity.kt`: settings and outbox screen.
