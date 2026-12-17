/** The HUD's art from a retail install: its windows' models, its icons and its cursors. */
import { getMaterial, readMaterialLibrary } from '@treewyrm/freelancer/material'
import { Matrix4, type Vector3 } from '@treewyrm/freelancer/math'
import { readRigidModel } from '@treewyrm/freelancer/rigid'
import { readTextureLibrary, type Texture } from '@treewyrm/freelancer/texture'
import { Directory } from '@treewyrm/freelancer/utf'
import { getMesh, readVMeshLibrary } from '@treewyrm/freelancer/vmesh'
import { montageCell, type HudIcon, type MontageTile } from '#/hud/montage.js'
import { hudRect } from '#/hud/screen.js'
import { placeParts, type ByteColour, type SceneModel } from '#/scene/frame.js'
import { tintOf } from '#/scene/interface.js'
import type { ReadAsset } from './load.js'

/** An icon by its page in `buttontextures.txm` and its cell there. */
export interface PageIcon extends Omit<HudIcon, 'tile'> {
  page: string
  cell: number
  side: number
}

/** A window's model under `INTERFACE/`, where `hud_*.cpp` and `nn_main_button.cpp` stand it. */
export interface HudModel {
  model: string
  position: Vector3
  tint?: ByteColour
}

/** The third section of `buttonmontage.ini`, in order. */
const TARGETING = [
  'CurrentTargetCorner',
  'NSArrowBackground',
  'CurrentTargetArrow',
  'CurrentTargetArrowHat',
  'CurrentTargetArrowQuotes',
  'CurrentTargetArrowOutline',
  'CurrentTargetHat',
  'NSTargetHat',
  'NSTargetArrow',
  'WaypointTarget',
  'LootArrow',
  'WaypointArrow',
  'PlayerArrow',
  'LootArrowBackground',
  'PlayerArrowBackground',
  'WaypointArrowBackground',
]

export const loadHudArt = async (read: ReadAsset) => {
  const directory = async (path: string) => Directory.read(await read(path))
  const generic = readVMeshLibrary(await directory('INTERFACE/interface.generic.vms'))
  const pages = [...readTextureLibrary(await directory('INTERFACE/buttontextures.txm'))]
  const cursors = [...readTextureLibrary(await directory('SCREENS/cursor.txm'))]
  const image = (of: typeof pages, name: string): Texture => {
    const found = of.find((one) => one.name.toLowerCase() === name.toLowerCase())
    if (found?.type !== 'image') throw new Error(`No texture ${name}`)
    return found
  }
  const iconsOf = (icons: readonly PageIcon[]): HudIcon[] =>
    icons.map(({ page, cell, side, ...icon }) => ({
      ...icon,
      tile: { texture: image(pages, page), ...montageCell(cell, side) },
    }))
  const tile = (name: string): MontageTile => ({
    texture: image(pages, 'HUD_targetingelement'),
    ...montageCell(TARGETING.indexOf(name), 64, 2),
  })
  const modelsOf = async (windows: readonly HudModel[]): Promise<SceneModel[]> =>
    Promise.all(
      windows.map(async ({ model: path, position, tint }) => {
        const root = await directory(`INTERFACE/${path}`)
        const materials = [...readMaterialLibrary(root)]
        const textures = [...readTextureLibrary(root)]

        return {
          parts: placeParts(readRigidModel(root), Matrix4.translation(position)),
          mesh: (id) => getMesh(generic, id),
          material: (id) => getMaterial(materials, id),
          texture: (name) => textures.find((one) => one.name.toLowerCase() === name.toLowerCase()),
          ...(tint && { instance: tintOf(tint) }),
        } satisfies SceneModel
      }),
    )
  /** A mesh used as a measure alone. */
  const rectOf = async (name: string, plane?: 'xy' | 'xz') => {
    const [part] = placeParts(
      readRigidModel(await directory(`INTERFACE/HUD/${name}.3db`)),
      Matrix4.identity,
    )
    return hudRect(part!.reference.boundingBox, plane)
  }

  return { iconsOf, tile, modelsOf, rectOf, cursor: image(cursors, 'newcursors') }
}
