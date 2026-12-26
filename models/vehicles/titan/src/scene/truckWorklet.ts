/**
 * The AudioWorklet that runs the Titan's engine: the V6's voice (sim/truckVoice.ts), one output for each of its parts
 * (`STEMS`), which truckSound.ts then places. truckSound.ts loads it with `?worker&url`.
 */

import { newVoiceParams, STEMS, TruckVoice } from '../sim/truckVoice.ts'

declare const sampleRate: number
declare function registerProcessor(name: string, processor: unknown): void
declare const AudioWorkletProcessor: { new (): object }

type Params = Record<string, Float32Array>
const param = (name: string, maxValue: number, minValue = 0, defaultValue = 0) => ({ name, defaultValue, minValue, maxValue, automationRate: 'k-rate' })

class TitanEngineProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      param('rpm', 6000), param('load', 1), param('burning', 1), param('boost', 1), param('stage', 3), param('input', 20000), param('gears', 1),
      param('starter', 1), param('dump', 1), param('crank', 720, -1, -1),
    ]
  }

  private readonly voice = new TruckVoice(sampleRate)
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
    p.burning = params.burning[0] > 0.5
    p.boost = params.boost[0]
    p.stage = Math.round(params.stage[0])
    p.input = params.input[0]
    p.gears = params.gears[0]
    p.starter = params.starter[0] > 0.5
    p.dump = params.dump[0]
    p.crank = params.crank[0]
    this.voice.process(out, out[0].length, p)
    return true
  }
}

registerProcessor('titan-engine', TitanEngineProcessor)
