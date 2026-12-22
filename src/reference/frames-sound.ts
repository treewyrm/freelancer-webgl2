/**
 * A cutscene's sound for `frames`, in the page: every sound the playbacks start and cut, logged tick
 * by tick with its level, then resolved, decoded and mixed into one stereo track for the clip. What
 * the game does is the vscode extension's `docs/bases/CUTSCENE-SOUND.md`, read in `Freelancer.exe`;
 * what a wave plays is the library's WAVE.md.
 *
 * Followed: `[Sound]` from retail's seven `sounds =` tables, a later definition replacing an earlier
 * (`0x42b030`); the archetype's `attenuation` as the byte the game keeps; the volume formula and a 2D
 * sound's pan (`0x457630`, `soundLevel`); the room level `L` on the room's own `scene` lines only
 * (`0x457650`); a 3D source's inverse-distance rolloff from the camera between `range`'s ends; the
 * played slice past `trim`, at most `fact`; the cut at `start + duration` (`0x4575e0`), as playback's
 * records end.
 *
 * Not followed, each a known difference from the game:
 * - A 3D source is heard from the front: distance sets its level, its direction is not panned.
 * - `crv_pitch`'s random detune is left out, so a sound plays at its own pitch every time.
 * - `VoiceProfile_*` lines take a runtime NPC's voice bank; they are reported, not played.
 * - `BackgroundMusic` and `BackgroundAmbient` set the level of the room's `[Room_Sound]` music and
 *   ambience while they play. That the level stays where the handle left it once the handle is cut
 *   is assumed, not read. Neither the entry ramp of `L` nor conversation ducking is played: the
 *   clip starts with the room already entered.
 * - Where `start_time` lands against `trim` is open (WAVE.md's TODO): it counts from past `trim`.
 */
import { Document, type Section } from '@treewyrm/freelancer/ini'
import type { Vector3 } from '@treewyrm/freelancer/math'
import { getPlayedRange, readWave, readWaveform } from '@treewyrm/freelancer/wave'
import type { Playback } from '#/thorn/playback.js'
import { soundLevel } from '#/thorn/sound.js'

type ReadAsset = (path: string) => Promise<Uint8Array>

/** Retail's `freelancer.ini [Data] sounds =` lines, in order. A mod's own list is not followed. */
const SOUND_TABLES = [
  'AUDIO/ambience_sounds.ini',
  'AUDIO/sounds.ini',
  'AUDIO/engine_sounds.ini',
  'AUDIO/interface_sounds.ini',
  'AUDIO/music.ini',
  'AUDIO/story_sounds.ini',
  'AUDIO/gf_sounds.ini',
]

/** The output rate. Each wave is decoded at its own and resampled by Web Audio. */
const RATE = 44100

const path = (value: string) => value.replaceAll('\\', '/')

const values = (section: Section, key: string): string[] =>
  section.properties
    .filter(({ name }) => name.toLowerCase() === key)
    .flatMap(({ values }) => values.map(({ value }) => String(value)))

/** One `[Sound]`, as the sound host keeps it. */
interface SoundArchetype {
  file: string
  /** Decibels, `ftol` into a signed byte, then clamped to [−96, 0]: −3.7 is −3, −200 is 0. */
  attenuation: number
  /** A 3D source's distances; DirectSound's own defaults when the entry has none. */
  range: { min: number; max: number }
}

const DEFAULT_RANGE = { min: 1, max: 1e9 }

const archetypeOf = (section: Section): SoundArchetype | undefined => {
  const [file] = values(section, 'file')
  if (!file) return undefined

  const byte =
    (((Math.trunc(Number(values(section, 'attenuation')[0] ?? 0)) % 256) + 256) % 256) | 0
  const signed = byte > 127 ? byte - 256 : byte
  const [min = -1, max] = values(section, 'range').map(Number)

  return {
    file: path(file),
    attenuation: Math.min(0, Math.max(-96, signed)),
    // One value means `max = 30 · min`; none, or a negative min, leaves the source's defaults.
    range: min < 0 ? DEFAULT_RANGE : { min, max: max ?? 30 * min },
  }
}

const readSoundTable = async (read: ReadAsset): Promise<Map<string, SoundArchetype>> => {
  const table = new Map<string, SoundArchetype>()

  for (const file of SOUND_TABLES)
    for (const section of Document.read(await read(file))) {
      const [nickname] = values(section, 'nickname')
      if (section.name.toLowerCase() !== 'sound' || !nickname) continue

      const archetype = archetypeOf(section)
      if (archetype) table.set(nickname.toLowerCase(), archetype)
      else table.delete(nickname.toLowerCase())
    }
  return table
}

/** The room's `[Room_Sound]` music and ambience nicknames. */
export const readRoomSound = async (
  read: ReadAsset,
  roomIni: string,
): Promise<{ music?: string; ambient?: string }> => {
  const section = [...Document.read(await read(roomIni))].find(
    ({ name }) => name.toLowerCase() === 'room_sound',
  )
  if (!section) return {}

  const [music] = values(section, 'music')
  const [ambient] = values(section, 'ambient')

  return { ...(music && { music }), ...(ambient && { ambient }) }
}

/** One level change: seconds into the scene, the volume in dB and the 2D pan in DirectSound's hundredths. */
interface Key {
  at: number
  volume: number
  pan: number
  distance?: number
}

/** One sound as it played: from its first tick to its cut, or to the end. */
interface Instance {
  template: string
  /** Seconds into the scene of the tick it was first seen on. */
  start: number
  end?: number
  /** Milliseconds into the played slice. */
  offset: number
  loop: boolean
  spatial: boolean
  keys: Key[]
}

/** A playing sequence's playback, and whether it is one of the room's own `scene` lines. */
export interface Source {
  playback: Playback
  roomLine: boolean
}

const HANDLES = { backgroundmusic: 'music', backgroundambient: 'ambient' } as const

/**
 * The scene's sounds, logged once a tick. Each playback's records are matched by entity and start
 * time: one entity restarted is a new instance, as the game stops the old one first.
 */
export class SoundLog {
  readonly #live = new Map<string, Instance>()
  readonly #done: Instance[] = []
  readonly #ids = new Map<Playback, number>()
  /** The two background handles' latest levels, in dB, as keys. */
  readonly #background = { music: [] as Key[], ambient: [] as Key[] }

  /** Every sound playing at `seconds`, `listener` being where the camera is. */
  sample(seconds: number, sources: readonly Source[], listener: Vector3): void {
    const seen = new Set<string>()
    // `BackgroundAmbient`'s attenuation is also the room level `L` (`0x457791`).
    let room = 0

    for (const { playback } of sources)
      for (const sound of playback.sounds)
        if (sound.template.toLowerCase() === 'backgroundambient') room = sound.audio.attenuation

    for (const { playback, roomLine } of sources) {
      let id = this.#ids.get(playback)
      if (id === undefined) this.#ids.set(playback, (id = this.#ids.size))

      for (const sound of playback.sounds) {
        const key = `${id}:${sound.entity}:${sound.started}`
        const handle = HANDLES[sound.template.toLowerCase() as keyof typeof HANDLES]

        if (handle) {
          const { volume } = soundLevel(0, sound.audio)
          push(this.#background[handle], { at: seconds, volume, pan: 0 })
          continue
        }

        // The archetype's share is added in `mix`, once the tables are read: with 0 here this is the
        // inner clamp of `soundLevel`, and the outer one only floors what `amplitude` silences anyway.
        const { volume, pan } = soundLevel(0, sound.audio, roomLine ? room : 0)
        const { x, y, z } = sound.position
        const distance = Math.hypot(x - listener.x, y - listener.y, z - listener.z)
        let instance = this.#live.get(key)

        seen.add(key)
        if (!instance)
          this.#live.set(
            key,
            (instance = {
              template: sound.template,
              start: seconds,
              offset: sound.offset,
              loop: sound.loop,
              spatial: sound.spatial,
              keys: [],
            }),
          )
        push(instance.keys, {
          at: seconds,
          volume,
          pan: sound.spatial ? 0 : pan,
          ...(sound.spatial && { distance }),
        })
      }
    }

    for (const [key, instance] of this.#live)
      if (!seen.has(key)) {
        instance.end = seconds
        this.#done.push(instance)
        this.#live.delete(key)
      }
  }

  /**
   * The log mixed from `from` for `seconds`, as interleaved stereo floats at 44.1 kHz, with what could
   * not be played. `room` is the room's `[Room_Sound]`, played under the whole clip.
   */
  async mix(
    read: ReadAsset,
    {
      from,
      seconds,
      room = {},
    }: { from: number; seconds: number; room?: Awaited<ReturnType<typeof readRoomSound>> },
  ): Promise<{ samples: Float32Array<ArrayBuffer>; rate: number; skipped: string[] }> {
    const table = await readSoundTable(read)
    const context = new OfflineAudioContext(2, Math.max(1, Math.round(seconds * RATE)), RATE)
    const decoded = new Map<
      string,
      Promise<{ buffer: AudioBuffer; start: number; count: number } | undefined>
    >()
    const skipped = new Set<string>()
    const instances: Instance[] = [...this.#done, ...this.#live.values()]

    // The room's music and ambience, playing as the clip starts, at the handles' levels.
    for (const kind of ['music', 'ambient'] as const) {
      const template = room[kind]
      if (!template) continue
      const keys = this.#background[kind]

      instances.push({
        template,
        start: 0,
        offset: 0,
        loop: true,
        spatial: false,
        keys: keys.length && keys[0]!.at === 0 ? keys : [{ at: 0, volume: 0, pan: 0 }, ...keys],
      })
    }

    const decode = (file: string) => {
      let found = decoded.get(file.toLowerCase())

      if (!found)
        decoded.set(
          file.toLowerCase(),
          (found = read(file).then(
            async (bytes) => {
              const waveform = readWaveform(readWave(bytes))
              const rate = waveform.encoding.sampleRate
              // Decoded at the file's own rate, so `length` counts the frames `trim` and `fact` do.
              const buffer = await new OfflineAudioContext(1, 1, rate).decodeAudioData(
                bytes.slice().buffer,
              )
              return { buffer, ...getPlayedRange(waveform, buffer.length) }
            },
            () => undefined,
          )),
        )
      return found
    }

    for (const instance of instances) {
      const name = instance.template.toLowerCase()
      if (name.startsWith('voiceprofile_')) {
        skipped.add(`sound ${instance.template}: a runtime voice`)
        continue
      }

      const archetype = table.get(name)
      if (!archetype) {
        skipped.add(`sound ${instance.template}: no [Sound]`)
        continue
      }

      const wave = await decode(archetype.file)
      if (!wave) {
        skipped.add(`sound ${instance.template}: ${archetype.file} not decoded`)
        continue
      }

      schedule(context, instance, archetype, wave, from, seconds)
    }

    const rendered = await context.startRendering()
    const [left, right] = [rendered.getChannelData(0), rendered.getChannelData(1)]
    const samples = new Float32Array(left.length * 2)

    for (let i = 0; i < left.length; i++) {
      samples[2 * i] = left[i]!
      samples[2 * i + 1] = right[i]!
    }
    return { samples, rate: RATE, skipped: [...skipped] }
  }
}

/** A key kept only when the level moved: a long scene logs its changes, not its ticks. */
const push = (keys: Key[], key: Key) => {
  const last = keys.at(-1)

  if (
    last &&
    last.volume === key.volume &&
    last.pan === key.pan &&
    Math.abs((last.distance ?? 0) - (key.distance ?? 0)) < 0.01
  )
    return
  keys.push(key)
}

/** Linear amplitude of a level in dB; −96, DirectSound's floor here, is silence. */
const amplitude = (db: number) => (db <= -96 ? 0 : 10 ** (db / 20))

/** A 3D source's gain at `distance`: DirectSound's inverse-distance rolloff of 1 between the ends. */
const rolloff = ({ min, max }: SoundArchetype['range'], distance: number) =>
  min / Math.min(max, Math.max(min, distance))

/**
 * One instance on the context: its slice played from its offset, its level and pan stepped at each
 * key. `SetPan` attenuates the far channel by `|pan|` hundredths of a dB and leaves the near one.
 */
const schedule = (
  context: OfflineAudioContext,
  instance: Instance,
  archetype: SoundArchetype,
  { buffer, start, count }: { buffer: AudioBuffer; start: number; count: number },
  from: number,
  seconds: number,
) => {
  const rate = buffer.sampleRate
  const begin = instance.start - from
  const end = (instance.end ?? Infinity) - from
  if (end <= 0 || begin >= seconds || count <= 0) return

  const source = new AudioBufferSourceNode(context, { buffer })
  // Mono is spread to both channels before the pan splits them.
  const level = new GainNode(context, {
    gain: 0,
    channelCount: 2,
    channelCountMode: 'explicit',
    channelInterpretation: 'speakers',
  })
  const split = new ChannelSplitterNode(context, { numberOfOutputs: 2 })
  const sides = [new GainNode(context, { gain: 1 }), new GainNode(context, { gain: 1 })] as const
  const merge = new ChannelMergerNode(context, { numberOfInputs: 2 })

  source.connect(level).connect(split)
  sides.forEach((side, channel) => {
    split.connect(side, channel)
    side.connect(merge, 0, channel)
  })
  merge.connect(context.destination)

  for (const key of instance.keys) {
    const at = Math.max(0, key.at - from)
    const gain =
      amplitude(archetype.attenuation + key.volume) *
      (key.distance === undefined ? 1 : rolloff(archetype.range, key.distance))

    level.gain.setValueAtTime(gain, at)
    sides[0].gain.setValueAtTime(key.pan > 0 ? 10 ** (-key.pan / 2000) : 1, at)
    sides[1].gain.setValueAtTime(key.pan < 0 ? 10 ** (key.pan / 2000) : 1, at)
  }

  const into = instance.offset / 1000 + Math.max(0, -begin)
  const sliceStart = start / rate
  const sliceLength = count / rate

  if (instance.loop) {
    source.loop = true
    source.loopStart = sliceStart
    source.loopEnd = sliceStart + sliceLength
    source.start(Math.max(0, begin), sliceStart + (into % sliceLength))
  } else {
    if (into >= sliceLength) return
    source.start(Math.max(0, begin), sliceStart + into, sliceLength - into)
  }
  if (Number.isFinite(end) && end < seconds) source.stop(end)
}
