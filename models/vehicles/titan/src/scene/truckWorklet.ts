/**
 * The AudioWorklet that runs the Titan's engine: the car's physical voice (aster-a1 sim/engineVoice.ts, imported) with the
 * truck's six cylinders, exhaust and intake (sim/truckSound.ts `TITAN_ACOUSTICS`). A copy of the car's worklet's pattern
 * (shared at the join, TRUCK.md phase 5). truckSound.ts loads it with `?worker&url`.
 */

import { EngineVoice, type VoiceParams } from '../../../aster-a1/src/sim/engineVoice.ts'
import { TITAN_ACOUSTICS } from '../sim/truckSound.ts'

declare const sampleRate: number
declare function registerProcessor(name: string, processor: unknown): void
declare const AudioWorkletProcessor: { new (): object }

type Params = Record<string, Float32Array>

class TitanEngineProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'rpm', defaultValue: 0, minValue: 0, maxValue: 6000, automationRate: 'k-rate' },
      { name: 'load', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'throttle', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'firing', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'exhaust', defaultValue: 1, minValue: 0, maxValue: 2, automationRate: 'k-rate' },
      { name: 'intake', defaultValue: 0.5, minValue: 0, maxValue: 2, automationRate: 'k-rate' },
      { name: 'block', defaultValue: 0.5, minValue: 0, maxValue: 2, automationRate: 'k-rate' },
    ]
  }

  private readonly voice = new EngineVoice(sampleRate, TITAN_ACOUSTICS)
  private readonly p: VoiceParams = { rpm: 0, load: 0, throttle: 0, firing: false, exhaust: 1, intake: 0.5, block: 0.5 }

  process(_inputs: Float32Array[][], outputs: Float32Array[][], params: Params) {
    const out = outputs[0]?.[0]
    if (!out) return true
    const p = this.p
    p.rpm = params.rpm[0]
    p.load = params.load[0]
    p.throttle = params.throttle[0]
    p.firing = params.firing[0] > 0.5
    p.exhaust = params.exhaust[0]
    p.intake = params.intake[0]
    p.block = params.block[0]
    this.voice.process(out, out.length, p)
    for (let c = 1; c < outputs[0].length; c++) outputs[0][c].set(out)
    return true
  }
}

registerProcessor('titan-engine', TitanEngineProcessor)
