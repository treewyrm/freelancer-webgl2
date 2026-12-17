# TEXT: the interface's text

GDI rasterises the game's text, and D3D draws it: every string and panel becomes a texture on a screen
quad, inside the interface's pass. Nothing is laid over the finished frame. This page is what both paths
compute. This library's side is [`src/text/`](../../src/text/), with a 2D canvas in GDI's place.

## Conventions

As [INTERFACE.md](INTERFACE.md#conventions): a bare address is in `Freelancer-original.exe`, and decomp
paths are under `../freelancer-decomp/src/`. **Observed** here is `run1-stock-menu`'s frame 5707, draws 77 to
82: the menu's five buttons and its version number, which `src/reference/menu-text.test.ts` matches vertex
for vertex.

## The texture

Both paths draw on a 16-bit bitmap, read it back, and upload it as **A1R5G5B5 with alpha set wherever the
pixel isn't 0** (`0x412b80`, `BaseRichTextWin::Draw`; decomp, format observed).

**So text has a dark rim.** An antialiased pixel carries its coverage in its colour and is opaque, so it
replaces what's behind it rather than blending. In the menu's screenshot an edge of NEW GAME is
`39 52 5E`, 13/31 of the tint, over a background of `0F 0F 29` (observed).

**The rim hardly shows in retail**, because GDI's hinting puts strokes on whole pixels. In `tractor_loot` the
tooltip has no partly covered pixel at all, over a grey that would show one, and *Consumer Goods* has a few, at
its curves (observed). **This library departs from it here**: a canvas doesn't hint, so every stroke has a
soft edge, and the game's alpha drew a black outline round it over anything bright. `textTexture` carries
coverage in the alpha instead, at 8 bits. Over black the two are the same picture.

The quads are texture times colour, `SRCALPHA` and `INVSRCALPHA`, point sampled and clamped, `ZENABLE` 0,
at whole pixels less a half, so a texel lands on a pixel (observed).

## Labels

`Font::String` (`font_string.cpp`): buttons, HUD, tooltips, the navmap. One style a string.

- **The font** is a `[TrueType]` of `fonts.ini`. `fixed_height` times the surface's height is the **cell**
  height, ascent and descent, not the em. 0.0435 gives 33 pixels at 768, and 0.03 gives 23 (observed).
- **GDI's size is the hinted one** (observed). It takes the largest em whose cell in the font's `VDMX` table
  fits: 33 pixels gives Agency FB 28, 27 above the baseline and 6 below, and 23 gives 18. Characters then
  advance by the hinted widths, in `hdmx`, a tenth under the outlines': summed, they are the six labels'
  widths exactly. The table has no 28, and 27's are the ones that match.
- **Then it's fitted to the width** (`0x416f50`, decomp): a pixel at a time, until *In the beginning the
  Earth was without form and void.* spans the share of the surface it does at 800 by 600, within 0.001. On
  4:3 that changes little. On a wider surface text grows with the width, as the interface's models do.
- **A string is white on black**, in textures of at most 256 pixels a side. Its quad's colour is the
  control's tint.
- **The shadow** is the same quad first, in `08 08 08`, 2 pixels right and down, or 1 on a surface up to 800
  wide (`0x412e8b`; 2 observed). It takes the text's alpha.
- **Wrapping** is greedy, at spaces, and only for controls that ask (`bMultiLine`). Any other string draws
  whole if its first character fits the box. The box never cuts text.
- **Order**: labels queue as their controls draw and are flushed once, after every control (`0x417f10` from
  `Win3DDrawAll`). A dialog flushes early so that it covers those beneath (`0x45a9f0`). The cursor, then
  the fade, draw after.

## Rich text

`BaseRichTextWin` (`rich_text_win.cpp`) and `common.dll`: infocards, lists, chat. All decomp: **no capture
has any**. The markup is the format library's
[RDL.md](https://github.com/treewyrm/freelancer/blob/main/docs/refs/RDL.md).

- **The fonts** are `rich_fonts.ini`'s, `size` times the surface's height over 768, truncated. No fitting.
- **Layout** (`common.dll!0x6326600`) is as wide as the panel less 4. Runs on a line share a baseline. A run
  that overflows breaks at its last space that fits; with none it waits for the next line, and is cut only
  where the line has nothing else. A single-line panel ends in a dot, not three.
- **The whole panel is one image**, cleared to black, which is clear. Each run draws its shadow in
  `0A 0A 0A` and then itself, in order, so a shadow can fall on the run before. The offset is
  `trunc(2 · height / 768)`.
- **The panel's corners** are projected and truncated, the last pixel of each side included.
- **Order**: a panel draws where its control does, so a later control covers it, and every label does.

## What this library does otherwise

- **Glyphs are the browser's**: its antialiasing and faked bold, and no hinting. Retail's strokes are
  sharper, and its capitals a pixel shorter at the menu's size.
- **Sizes and advances are GDI's only with `readFontHinting`**, which reads those tables from the font's
  file. Each glyph is then drawn narrowed to its advance. Without it text runs about a tenth wide.
- A string is one texture, whatever its size.
- Numbers draw as labels do. The game's `NumberString` (`0x4137a0`) takes digits from one strip and skips a
  digit that crosses the surface's edge instead of cutting it.
- Fonts come from the host. Agency FB and Arial Unicode MS can't ship with the package.

## Open

- How GDI rounds coverage to five bits (truncated here), and a cell height to an em for a font with no
  `VDMX`, as Arial Unicode MS.
- Whether a browser's ascent and descent are the `usWinAscent` and `usWinDescent` GDI sizes a cell by.
  `TextFont.metrics` overrides them.
- `ScreenQuadDrawBigImageTile` (`0x404720`) is handed a panel's bottom edge as its first. As the decomp has
  it, that drops any tile crossing the surface's top or bottom. Not reproduced: it wants a capture.
- Rich text as a whole wants one: an infocard open on a base.
