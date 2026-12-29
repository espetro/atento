# iPhone Shortcut

One Shortcut, "Stash". It needs iOS 27 or macOS 27. Run from the share sheet, it adds the link to a queue in Shortcuts' own storage, then sends everything waiting and removes each link the hub confirms. Run on its own, it only sends what is waiting.

When the hub confirms, it shows "Saved". A share that isn't a web link (some apps give `about:blank`) is refused with a message and not queued. No notification means nothing was saved.

The queue is a global stored value named `stash-queue`, so any Shortcut on the device can read it, and Apple says stored values sync through iCloud. Run Stash from one device only: Apple doesn't say what happens when two devices change the same value.

## Install

1. On the Mac, in `stash/`: `node shortcut/build.ts && open bin/Stash.shortcut`, then add it. Shortcuts asks for the hub address and the token. Copy the token with `tr -d '\n' < ~/.local/share/stash/token | pbcopy`.
2. It reaches the iPhone through iCloud if Shortcuts sync is on. Otherwise AirDrop `bin/Stash.shortcut`.
3. On the iPhone, share any link to Stash once and allow what it asks for. Choose "Always Allow".
4. For resending: Shortcuts > Automation > new > Wi-Fi, any network, Run Immediately, then run Stash. Add a second one for a time of day.

## Test on the iPhone

1. Mac awake: share a link. It shows up on the hub page within a few seconds.
2. Airplane mode on: share two links. An error is expected. Turn it off and run Stash. Both arrive, with one "Saved" notification.
3. Mac asleep: the same, waking the Mac before running Stash.
4. Sharing the same link twice gives two entries for now, because they are two saves. One share must never give two.

## When nothing arrives

Shortcuts can report success after doing nothing. On the Mac, run `shortcuts run Stash -i link.txt` with a link in that file, then look for the first action with "output of 0 items":

`/usr/bin/log show --last 2m --info --debug --style compact --predicate 'process == "BackgroundShortcutRunner"' | grep 'finished with'`

In zsh, plain `log` is a different command.

## Permission to send

Shortcuts asks before it sends to the hub. "Always Allow" covers the apps and the number of items you allowed, so expect a question for each new app you share from, and when more links are waiting than ever before.

Stored text remembers which apps it came from and how many items, even after links are removed from it. Rewriting the same queue made that number grow with every save, so Shortcuts asked every time. The Shortcut therefore sends the whole queue in one request and starts a new, empty queue once everything is delivered. Keep both when changing it.
