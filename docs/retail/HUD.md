# HUD: what space flight draws over the view

The flight HUD is two things: marks over the view (brackets, the reticle, arrows), which follow what's in
space, and Win3D's windows ([INTERFACE.md](INTERFACE.md)), which stand still. This page is what they draw and in what
order. This library's side is [`src/hud/`](../../src/hud/frame.ts).

Conventions and evidence are [INTERFACE.md](INTERFACE.md#conventions)'s. **Observed** here means `tractor_loot`'s draws 58 to
122, which [`hud.test.ts`](../../src/reference/hud.test.ts) holds vertex for vertex and [`hud.gpu.test.ts`](../../src/reference/hud.gpu.test.ts) to the screenshot.

## Order

Space's frame (`space_state.cpp`, `0x54b0df`–`0x54b123`; decomp, and observed):

1. The scene, then **a depth clear**, then each HUD element in `hud.ini`'s order. What they draw at once
   lands now: the target's bars, the steering arrows. Lines, icons and text are queued.
2. Every queued line in one draw, then every icon, then every label.
3. `Win3DDrawAll`: the windows and what stands in them, the gauges' chips among them. A button's
   tooltip is a box among them, under their icons.
4. The windows' icons, their labels, and **the cursor** (`0x41f150`, called at the end of `Win3DDrawAll`).
5. The fade, which covers the cursor too.

Nothing here tests depth. Each of these is off with the HUD option (`0xa`) or the cursor off, and the
gauges also with the letterbox up.

## Lines

`ImmedBatchAddLine` (`0x5a2a40`; decomp, observed). A line is four triangles: from the line itself, at its
colour, to 2 pixels either side, at alpha 0. `SRCALPHA`, `INVSRCALPHA`, in pixels.

## Icons

Tiles of `buttontextures.txm`, laid out by `buttonmontage.ini`: each section fills a 256 page left to right, then
down, in cells of its `size` (`0x559db0`). A tile is drawn as a screen quad, linear and clamped, inset 1/256 a side
(`0x559900`). Sizes are the whole side in interface units at the icon's own depth.

- An icon over the edge of the surface is cut. **A turned one isn't drawn at all** (`0x40376f`).
- One whose half side is under a pixel isn't drawn.
- Its middle is taken over the surface less a pixel, and half a pixel added after, but not to a turned one.

## Contacts

`hud_targetable_objects.cpp`; constants checked in `.rdata`.

**A bracket's size has nothing to do with the camera** (`ProjectContact`, `0x4ecfd0`). With `r` the distance
from the player over the contact's radius, it's `10 + 200 / r` pixels while `r` is under 10 and `300 / r`
past it, held to 10 and 100, whatever the resolution or the field of view.

| Contact | Bracket (`0x4eada0`) |
| ------- | -------------------- |
| Any | An angle at each corner, its arms a fifth of a side at 10 pixels down to a twentieth at 100 |
| Hostile | The corners cut across instead; watched too, the sides joined |
| A player | A blunt mark on either side; watched too, blue |
| Watched | The same marks, meeting at a point |

Colour: red at an attitude of -0.6 or less, green at 0.6 or more, white between (`0x45a650`); white for loot,
amber for whoever the comm window is hearing. Alpha is `1.25 - 0.0004 d`, so whole to 625 and gone by 3125, and half that for loot.
Under the cursor it's whole, and pulses through a grey of its own colour (`0x561f20`).

**The lead cross** is 6 of a 640-wide surface's pixels either way for the target, 2 for others, red.

## The target

**The reticle** (`0x4ef030`) stands at depth 1 over the target, scaled by `0.75 + r / 400`, `r` its bracket's
pixels. Four corners at 0.08 and 0.05, which open out over 0.3 s on a new target; hats at 0.091 for a watched one or the next on the
best path. A waypoint has one violet mark instead, its alpha 150 in the middle of the view up to 255.

Bars take their extents from `hud_reticle_health.3db` and `hud_reticle_shields.3db`, **models never drawn**: black, the
fill in red or blue, then a loop a pixel wide at three quarters of the colour. The shield's shows only with one up.

**Out of view**, an arrow at depth 1.3 (`0x4f0900`): 0.89 of the way to a side, or 0.855 to the top or bottom.
The target's is 0.1 a side, with bars of its own; a hostile's, a watched contact's or a player's 0.05, fading from 1500 (loot 500) over 1000.

**Ranges** are to the target's surface: `%d M` to 2000, then `%d.%d K`. They're drawn by a `NumberString`, whose
glyphs are `-.0123456789MK%/` and which maps anything else to the first. So **the space comes out as a dash**: `20-M` (observed).

## Gauges

`HUD_Core::DrawBars` (`0x4d5410`; observed): 16 opaque chips a row, untextured, tops at lines 735, 745 and 755 of 768.
A chip is `trunc(width × 0.08544921875 × 0.125)` apart and 0.8 of that wide. An empty row still draws one chip, of no width (draw 97).

Speed is along the ship's nose, held to 300 in cruise, and never 0 while moving. Thrust is red under 25%.

## Steering, and damage

**The steering trail** (`0x4c8680`; decomp): `hud_steeringarrow.3db` every 0.15 of the way to the cursor, none
within `radius` 40, the way held to `range` 200, both of an 800-wide surface and `hud.ini`'s to change.

**Damage arrows** (`0x4d6f10`, checked): four of one mesh. A hit adds 0.7 s to the arrow on its side, seen from the ship's
**nose**, and alpha is the time left over 0.7, at most 0.8. A hit from mostly ahead shows nothing. One from mostly astern adds
0.35 s to all four too. The quadrants meet along the ship's
axes turned 22.5°, where 45° would have centred each arrow on its side (`0x5d8158`).

## Tooltips, and the cursor

There are two tooltips. A button's (`nn_rollover.cpp`; observed) is `43 43 43` with cyan text; that of something in space (`0x4bd8dc`, checked)
is `43 61 70` with text `B9 F7 FF`. Each is its text's size and 3 by 2 pixels more, lined with the HUD's chrome, `87 C3 E0 C0`.

The cursor (`0x41d9c0`; observed) is a `[Shape]` of `mouse.ini` at `scale` times the surface's width over 800, turned about its
hotspot by `spin` radians a second, with no alpha test.

## Open

- Only the loot's marks are captured: hostile, watched and player brackets, shields, waypoints, edge arrows, steering, damage and
  the cruise line are **decomp**.
- **The tab under the manoeuvres has a column either side that retail draws at three fifths of ours**, about 90
  pixels. Its vertices, texture state and place match. Whether it's the rig's sampling isn't known.
- The line loops are one pixel wide here as in D3D, their last pixel included; only the bar's and the tooltip's are observed.
- Dead astern, an edge arrow's place is `0 / 0` in retail. Here it's the middle of the top.
- A tooltip of something in space flushes the queues before its box (`0x45a9f0`, decomp), so it would cover the windows' icons and
  text. `collectHudFrame` puts every tooltip's box under them, as a button's is.
- The target view and the comm window aren't drawn yet.
