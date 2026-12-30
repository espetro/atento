# Design system

Build screens from the components in `src/web/ui`. `pnpm design` writes `tmp/design-system.html`, which shows every one of them.

## Layers

- `src/web/ui`: components. Each is a function returning an element, with its CSS beside it. They know nothing about the hub or about items.
- `src/web/app`: screens. They fetch, keep state and put components together.
- `src/web/gallery.ts`: the gallery. A new component gets a section there.

`scripts/page.ts` bundles the page into `src/http/assets.ts`, and the fonts into `src/http/fonts.ts`. The page is one document with no requests for code, styles or fonts.

## Tokens

`ui/tokens.css` holds every colour, face, radius, curve and duration. Components use those names. Each colour has a light and a dark value through `light-dark()`. The placeholder covers are artwork and carry their own colours.

Three faces: Newsreader for calm headings, Figtree for text, Bricolage for the deck.

## Components

| File | What it is |
| --- | --- |
| `button` | Primary, soft and plain buttons, and chips |
| `field` | Search box, inputs and text areas |
| `cover` | Artwork for a link without a screenshot, and the screenshot image |
| `tile` | A link in the grid, and a theme tile |
| `navbar` | The split bottom bar |
| `deck` | The stack of cards, with drag, throw and undo |
| `verdicts` | The round buttons |
| `stage` | Progress segments, the end of a deck, confetti |
| `sheet` | The detail sheet with its blurred neighbours |
| `toast` | A message with undo |
| `icon`, `dom` | Icons, and `h()` to build elements |

## Rules

- Untrusted text reaches the page as text nodes only, never as HTML.
- A cover works at any size because it measures itself with `cq` units. Never use them in the rule that declares `container-type`: there they mean the viewport.
- A rule that only sets a default size uses `:where()`, so the place that holds the element can override it.
- Motion uses the spring and ease tokens. Honour `prefers-reduced-motion`.
- Check a change at 390px and 1440px, light and dark.
