# Triage screen

The hub's `/`. One person goes through saved links quickly and decides keep or discard, on a laptop or a phone.

## Layout

- Wider than 80rem: three columns. Left, the queue rail: search, site chips, progress and a vertical list. Centre, the current item and its preview, with the action bar under them. Right, the floating form.
- From 62rem to 80rem: two columns, the queue rail and the current item with its preview and action bar. The form sits under them in the second column, reached by scrolling or E.
- 62rem and narrower: one column in this order: current item, preview, action bar (fixed to the bottom of the window), form, queue rail.

## Current item

- Site, title (or the readable part of the address), address, date saved.
- One-tap tag chips: the most used tags, filled up with `read`, `try` and `inspiration`. A pressed chip means the item has the tag. Keys 1 to 9 do the same.

## Preview

- A post on Instagram, YouTube, X or LinkedIn shows the site's embed.
- Anything else shows up to three screenshots, or the address in large letters when there are none.
- Above it: Open in browser, and Open preview for sites that allow framing, which loads the live page on demand.

## Action bar

- Round buttons with a visible name under each. In Triage: Undo, Discard, Later, Keep, Open. Discard and Keep are the largest.
- In Kept and Trash, Discard and Keep are replaced by Back to triage.

## Feedback

- A decision or tag change shows a toast that says what happened and offers Undo. It goes away after a few seconds; the Undo button in the bar stays.
- Undo survives a reload.
- Progress says how many of all items have been decided.

## Search

`/` focuses it. An item in the current view is listed when every word appears in its title, address, tags, note or page description, or starts a word in the text of its page. A row found only through the page text shows the words around the match. Esc clears it.

## Baseline

`baseline-1440.jpg` and `baseline-390.jpg`, taken with made-up links.
