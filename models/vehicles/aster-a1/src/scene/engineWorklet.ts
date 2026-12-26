/**
 * The AudioWorklet that runs the car's voice (sim/engineVoice.ts) on the audio thread, one output for each of its parts
 * (`STEMS`), which carSound.ts then places. carSound.ts loads it with `?worker&url`, so Vite bundles it with what it imports.
 */

import { EngineVoice, newVoiceParams, STEMS } from '../sim/engineVoice.ts'

// The AudioWorkletGlobalScope, which TypeScript's DOM library does not describe.
declare const sampleRate: number
declare function registerProcessor(name: string, processor: unknown): void
declare const AudioWorkletProcessor: { new (): object }

type Params = Record<string, Float32Array>
const param = (name: string, maxValue: number, defaultValue = 0) => ({ name, defaultValue, minValue: 0, maxValue, automationRate: 'k-rate' })

class EngineProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      param('rpm', 12000), param('load', 1), param('throttle', 1), param('running', 1), param('burning', 1), param('mesh', 20000), param('gears', 2),
      param('road', 1), param('wind', 1), param('crunch', 1), param('rattle', 1), param('stony', 1, 1), param('crunchHz', 20000, 2300), param('stones', 1e7),
    ]
  }

  private readonly voice = new EngineVoice(sampleRate)
  private readonly p = newVoiceParams()
  private readonly out: Float32Array[] = STEMS.map(() => new Float32Array(0))

  process(_inputs: Float32Array[][], outputs: Float32Array[][], params: Params) {
    const { p, out } = this
    for (let i = 0; i < out.length; i++) {
      const o = outputs[i]?.[0]
      if (!o) return true
      out[i] = o
    }
    p.rpm = params.rpm[0]
    p.load = params.load[0]
    p.throttle = params.throttle[0]
    p.running = params.running[0] > 0.5
    p.burning = params.burning[0] > 0.5
    p.mesh = params.mesh[0]
    p.gears = params.gears[0]
    p.road = params.road[0]
    p.wind = params.wind[0]
    p.crunch = params.crunch[0]
    p.rattle = params.rattle[0]
    p.stony = params.stony[0]
    p.crunchHz = params.crunchHz[0]
    p.stones = params.stones[0]
    this.voice.process(out, out[0].length, p)
    return true
  }
}

registerProcessor('aster-engine', EngineProcessor)
