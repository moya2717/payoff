// Runs the network that finds the clothes. See cutout.js.
import { env, InferenceSession, Tensor } from "./ort.wasm.min.js"
import { SIDE, toInput, toMask } from "./cutout.js"

const here = new URL("./", import.meta.url).href
env.wasm.wasmPaths = here
env.wasm.numThreads = 1 // more would need server settings GitHub Pages doesn't have

const network = InferenceSession.create(`${here}u2netp.onnx`, { executionProviders: ["wasm"] })
network.catch(() => {}) // whoever asks for a cutout hears about it below

self.onmessage = async ({ data: pixels }) => {
  try {
    const session = await network
    const input = new Tensor("float32", toInput(pixels), [1, 3, SIDE, SIDE])
    const output = await session.run({ [session.inputNames[0]]: input })
    self.postMessage(toMask(output[session.outputNames[0]].data))
  } catch {
    self.postMessage(null)
  }
}
