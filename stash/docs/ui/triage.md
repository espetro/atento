# Triage screen

The hub's `/`. One person goes through saved links quickly and decides keep or discard, on a laptop or a phone.

## Layout

- Wider than 62rem: three columns. Left, the queue rail: search, site chips, progress and a vertical list. Centre, the current item and its preview, with the action bar under them. Right, the floating form.
- 62rem and narrower: one column in this order: current item, preview, action bar (fixed to the bottom of the window), form, queue rail.

## Current item

- Site, title (or the readable part of the address), address, date saved.
- One-tap tag chips: the most used tags, filled up with `read`, `try` and `inspiration`. A pressed chip means the item has the tag. Keys 1 to 9 do the same.

## Action bar

- Round buttons with a visible name under each. In Triage: Undo, Discard, Later, Keep, Open. Discard and Keep are the largest.
- In Kept and Trash, Discard and Keep are replaced by Back to triage.

## Feedback

- A decision or tag change shows a toast that says what happened and offers Undo. It goes away after a few seconds; the Undo button in the bar stays.
- Undo survives a reload.
- Progress says how many of all items have been decided.

## Search

`/` focuses it. Every word must appear in the title, address, tags or note of an item in the current view. Esc clears it.

## Baseline

`baseline-1440.jpg` and `baseline-390.jpg`, taken with made-up links.
