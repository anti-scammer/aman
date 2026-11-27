# Aman logo

A shield with a keyhole cut into it. The shield is the protection the
platform offers; the keyhole stands for keeping fraudsters out.
The keyhole is one closed outline, so it also works as a cut-out in the
one-colour version.

## Files

| File | Use |
|---|---|
| `aman-mark.svg` | The mark on its own, full colour. Default choice at 32px and above. |
| `aman-mark-on-dark.svg` | Same mark inverted for dark backgrounds, where the green shield disappears. |
| `aman-mark-small.svg` | Flat shield and a larger keyhole for 16 to 24px, so the neck stays open. Also the favicon. |
| `aman-mark-mono.svg` | One colour, driven by `currentColor`, with the keyhole cut out. For printing, stamps, and anywhere colour is not available. |
| `aman-lockup-ar.svg` | Mark plus أمان. Mark sits on the right, since Arabic reads right to left. |
| `aman-lockup-en.svg` | Mark plus Aman, mark on the left. |

## Colours

| | Hex |
|---|---|
| Shield, light end | `#2a8a51` |
| Shield, dark end | `#0d4526` |
| Flat shield (small mark) | `#12602f` |
| Keyhole and knockout | `#f2fbf5` |

## The wordmarks are outlines, not text

Both lockups contain real vector paths, not `<text>`, so they render the same
everywhere with no font to install. They were produced from IBM Plex Sans
Arabic Bold, the typeface the web app already uses, shaped with HarfBuzz so
the Arabic joins correctly: the meem takes its initial form and the alef its
final one. Retyping أمان as `<text>` in an editor without that shaping will
give you disconnected letters.

To regenerate after a font change, outline the text again rather than editing
these paths by hand.

## Using them

Keep clear space around the mark of at least half the shield's width. Do not
stretch it, recolour it outside the palette above, or place the full-colour
mark on a dark background; use the dark variant for that. Below about 32px,
switch to the small variant.
