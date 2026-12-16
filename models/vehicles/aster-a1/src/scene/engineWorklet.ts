/**
 * The AudioWorklet that runs the engine's physical model (sim/engineVoice.ts) on the audio thread. carSound.ts loads
 * it with `?worker&url`, so Vite bundles it with what it imports. The parameters are k-rate AudioParams; the voice
 * itself smooths the revs over each 128-sample block.
 */

import { EngineVoice, type VoiceParams } from '../sim/engineVoice.ts'

// The AudioWorkletGlobalScope, which TypeScript's DOM library does not describe.
declare const sampleRate: number
declare function registerProcessor(name: string, processor: unknown): void
declare const AudioWorkletProcessor: { new (): object }

type Params = Record<string, Float32Array>

class EngineProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'rpm', defaultValue: 0, minValue: 0, maxValue: 12000, automationRate: 'k-rate' },
      { name: 'load', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'throttle', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'firing', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'exhaust', defaultValue: 1, minValue: 0, maxValue: 2, automationRate: 'k-rate' },
      { name: 'intake', defaultValue: 0.5, minValue: 0, maxValue: 2, automationRate: 'k-rate' },
      { name: 'block', defaultValue: 0.5, minValue: 0, maxValue: 2, automationRate: 'k-rate' },
    ]
  }

  private readonly voice = new EngineVoice(sampleRate)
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

registerProcessor('aster-engine', EngineProcessor)
