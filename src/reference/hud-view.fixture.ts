import { Matrix3, Matrix4, type Vector3 } from '@treewyrm/freelancer/math'
import { readRigidModel } from '@treewyrm/freelancer/rigid'
import { Directory } from '@treewyrm/freelancer/utf'
import { getMesh, readVMeshLibrary } from '@treewyrm/freelancer/vmesh'
import type { Fixture } from '#/harness.js'
import { contactArrows } from '#/hud/arrows.js'
import { attitudeColour, contactLines, leadLines, type HudContact } from '#/hud/contacts.js'
import { collectHudFrame } from '#/hud/frame.js'
import { gaugeBatches, speedText, thrustText } from '#/hud/gauges.js'
import { targetReticle } from '#/hud/reticle.js'
import { contactOnScreen } from '#/hud/screen.js'
import { targetView } from '#/hud/target-view.js'
import type { Camera } from '#/scene/camera.js'
import { placeParts, type ByteColour } from '#/scene/frame.js'
import { HUD_RED, INTERFACE_CYAN } from '#/scene/interface.js'
import { createRenderer } from '#/scene/render.js'
import { collectSpaceFrame } from '#/scene/space.js'
import { readFontHinting } from '#/text/hinting.js'
import { TextPainter, type Label } from '#/text/label.js'
import { createCanvasRasterizer } from '#/text/rasterizer.js'
import { loadHudArt, type PageIcon } from './hud-load.js'
import { readRetailSystem } from './retail-system.js'
import { loadSystem } from './space-load.js'

const at = (x: number, y: number, z: number): Vector3 => ({ x, y, z })
const plus = (a: Vector3, b: Vector3): Vector3 => at(a.x + b.x, a.y + b.y, a.z + b.z)

const PLAYER = at(-34300, 0, -22300)
const FOE = plus(PLAYER, at(28, 42, -330))
const FRIEND = plus(PLAYER, at(-190, 95, -620))
const BEHIND = plus(PLAYER, at(700, 90, 250))
const ENGINE = 'ge_le_engine_01'
const YELLOW: ByteColour = [0xff, 0xff, 0x00, 0xff]
const GREY: ByteColour = [0x80, 0x80, 0x80, 0xff]

const icon64 = (
  cell: number,
  x: number,
  y: number,
  z: number,
  size: number,
  colour = INTERFACE_CYAN,
) => ({ page: 'Montage64', side: 64, cell, position: at(x, y, z), size, colour }) satisfies PageIcon
const icon32 = (
  cell: number,
  x: number,
  y: number,
  z: number,
  size: number,
  colour = INTERFACE_CYAN,
) => ({ page: 'Montage32', side: 32, cell, position: at(x, y, z), size, colour }) satisfies PageIcon

/** Where `tractor_loot` has the buttons, the target window showing its picture and not the list. */
const ICONS: PageIcon[] = [
  icon32(25, 0.408, 0.459, -1.25, 0.0439),
  icon64(13, 0.456, 0.459, -1.25, 0.0439),
  icon32(21, 0.504, 0.459, -1.25, 0.0439),
  icon32(22, 0.552, 0.459, -1.25, 0.0439),
  icon32(23, 0.6, 0.459, -1.25, 0.0439),
  icon64(9, -0.06, 0.1777, -0.5, 0.0328, YELLOW),
  icon64(10, -0.02, 0.1777, -0.5, 0.0328),
  icon64(5, 0.02, 0.1777, -0.5, 0.0328, GREY),
  icon64(7, 0.06, 0.1777, -0.5, 0.0328, GREY),
  icon64(12, -0.12, 0.297, -1, 0.0311),
  icon32(19, 0.383, -0.307, -1.5, 0.0307),
  icon32(31, 0.3, -0.171, -1, 0.0311),
  icon32(33, 0.357, -0.171, -1, 0.0328),
  icon32(19, -0.386, -0.308, -1.5, 0.0307),
  icon32(15, -0.465, -0.171, -1, 0.0311),
  icon32(17, -0.329, -0.171, -1, 0.0311, YELLOW),
  icon32(27, -0.295, -0.171, -1, 0.0311),
]

const WEAPONS = ['Justice Mk I', 'Justice Mk I', 'Starbeam', 'Javelin Missile']

export default (async (gl, { read }) => {
  const { width, height } = gl.canvas
  const surface = { width, height }
  const aspect = width / height
  // Behind the ship and over it, as the chase camera rides.
  const camera: Camera = {
    position: plus(PLAYER, at(0, 9, 34)),
    orientation: Matrix3.identity,
    fovh: 35,
    near: 1,
    far: 100000,
  }
  const path = 'UNIVERSE/SYSTEMS/LI01/li01.ini'
  const { system } = await readRetailSystem(read, path, {
    ship: 'li_elite',
    equipment: [ENGINE],
    position: [PLAYER.x, PLAYER.y, PLAYER.z],
    rotate: [0, 0, 0],
  })
  const ship = (name: string, { x, y, z }: Vector3) => ({
    ship: name,
    engine: ENGINE,
    position: [x, y, z] as const,
    sparam: 0.6,
  })
  const scene = await loadSystem(system, read, {
    camera,
    ship: PLAYER,
    detail: 1,
    starSphere: 1,
    effectDetail: 1,
    ships: [ship('pi_fighter', FOE), ship('li_fighter', FRIEND)],
  })
  const collect = (time: number) =>
    collectSpaceFrame({ ...scene, sunEffect: 1, step: 1 / 60, aspect, viewport: surface, time })
  let space = collect(0)

  for (let frame = 1; frame <= 120; frame++) {
    scene.tick(1 / 60)
    space = collect(frame / 60)
  }

  const { iconsOf, tile, modelsOf, rectOf, cursor } = await loadHudArt(read)
  const agency = await read('AgencyR.TTF')
  document.fonts.add(await new FontFace('Agency FB', agency.slice().buffer).load())
  const hinting = readFontHinting(agency)
  const text = new TextPainter(createCanvasRasterizer({ hinting: () => hinting }))
  // `fonts.ini`'s `HudSmall` and `Normal`.
  const small = { family: '"Agency FB"', fixedHeight: 0.03 }
  const normal = { family: '"Agency FB"', fixedHeight: 0.035 }
  const label = (
    words: string,
    x: number,
    y: number,
    wide: number,
    { face = small, align = 'left', colour = INTERFACE_CYAN }: Partial<Label> = {},
  ): Label => ({ text: words, face, align, colour, width: wide, position: at(x, y, -1) })

  const view = { camera, surface, player: PLAYER }
  const contacts: HudContact[] = [
    { position: FRIEND, radius: 12, colour: attitudeColour(0.8) },
    { position: BEHIND, radius: 12, colour: HUD_RED, hostile: true },
  ]
  const foe = { position: FOE, radius: 12 }
  const { x, y } = contactOnScreen(FOE, foe.radius, view)!
  const lead = [x + 58, y + 18] as const
  const reticle = targetReticle(
    { ...foe, colour: HUD_RED, hull: 0.62, shield: 0.35, name: 'Rogue Hank Dietz', rating: 8 },
    view,
    {
      tile,
      rects: {
        reticle: await rectOf('hud_reticle'),
        hull: await rectOf('hud_reticle_health'),
        shield: await rectOf('hud_reticle_shields'),
      },
      faces: { small, player: small },
    },
  )

  const root = Directory.read(await read('SHIPS/CORSAIR/CO_FIGHTER/co_fighter.cmp'))
  const meshes = readVMeshLibrary(root)
  const parts = placeParts(readRigidModel(root), Matrix4.translation(FOE), { level: 3 })
  const models = await modelsOf([
    { model: 'HUD/hud_nnbox5.cmp', position: at(0.403, 0.366, -1) },
    { model: 'HUD/hud_shipinfo.cmp', position: at(0.3387, -0.243, -0.91) },
    { model: 'HUD/hud_target.cmp', position: at(-0.3405, -0.243, -0.91) },
    { model: 'HUD/hud_numberboxes.cmp', position: at(0.005, -0.365, -1) },
    { model: 'HUD/hud_guagewindow.cmp', position: at(0.005, -0.365, -1) },
    { model: 'HUD/hud_maneuverbox5.cmp', position: at(0, 0.176, -0.5) },
    { model: 'BASESIDE/city_maneuvertab1.cmp', position: at(-0.12, 0.2938, -1) },
  ])
  const thrust = thrustText(0.84)
  const hud = collectHudFrame({
    surface,
    text,
    time: 2,
    flight: [
      {
        lines: [...contactLines(contacts, view), ...leadLines(lead, surface, true)],
        icons: contactArrows(contacts, view, tile),
      },
      reticle,
    ],
    windows: {
      models,
      panels: [
        { before: 5, batches: gaugeBatches({ power: 0.7, shield: 0.85, hull: 0.94 }, surface) },
      ],
      layers: [
        {
          before: 3,
          insets: [
            targetView(
              {
                sight: {
                  centre: FOE,
                  radius: 13,
                  from: { position: PLAYER, orientation: Matrix3.identity },
                },
                model: { parts, mesh: (id) => getMesh(meshes, id) },
                stateOf: (part) => (parts.indexOf(part) === 2 ? { health: 0.6 } : {}),
              },
              surface,
            ),
          ],
        },
      ],
      icons: iconsOf(ICONS),
      labels: [
        label('Rogue Hank Dietz', -0.488, -0.2, 0.205, { align: 'center' }),
        label(speedText(80)!, 0.113, -0.357, 0.056, { face: normal, align: 'center' }),
        label(thrust.text, -0.155, -0.357, 0.056, {
          face: normal,
          align: 'center',
          colour: thrust.colour,
        }),
        label('10', 0.3194, -0.1597, 0.02),
        label('10', 0.3777, -0.1597, 0.02),
        ...WEAPONS.flatMap((name, row) => [
          label(`${row + 1}`, 0.27, -0.199 - row * 0.018, 0.02, { align: 'center' }),
          label(name, 0.288, -0.199 - row * 0.018, 0.165),
        ]),
        label('24', 0.458, -0.199 - 3 * 0.018, 0.04),
      ],
    },
    // `mouse.ini`'s `fire`, on the lead.
    cursor: {
      texture: cursor,
      shape: { x: 64, y: 0, width: 64, height: 64 },
      hotspot: [32, 32],
      scale: 0.45,
      spin: 10,
      colour: HUD_RED,
      position: lead,
    },
  })

  const renderer = createRenderer(gl)

  gl.viewport(0, 0, width, height)
  renderer.render(space)
  renderer.render(hud, {}, { over: true })
  return { unsupported: [...space.unsupported, ...hud.unsupported], error: gl.getError() }
}) satisfies Fixture<{ unsupported: string[]; error: number }>
