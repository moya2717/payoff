// Finds the clothes in a photo, so everything behind them can turn white.
//
// A small neural network does the looking, on the phone itself: no photo is sent
// anywhere. It's a one-time download of about 15 MB, fetched the first time you add
// a photo, and it works away from the page (in a worker) so nothing freezes.

export const SIDE = 320 // the network looks at a square this size
const PATIENCE = 2 * 60 * 1000
const IDLE = 30 * 1000 // then the phone gets its memory back

let worker, resting

// Takes the RGBA pixels of a SIDE × SIDE picture. Returns how sure it is that each
// one is clothes: 0 is background, 255 is clothes.
export function findClothes(pixels) {
  clearTimeout(resting)
  worker ??= new Worker(new URL("./cutout_worker.js", import.meta.url), { type: "module" })

  return new Promise((resolve, reject) => {
    const giveUp = () => { stop(); reject(new Error("The background couldn't be cleared.")) }
    const timer = setTimeout(giveUp, PATIENCE)
    worker.onerror = giveUp
    worker.onmessage = ({ data }) => {
      clearTimeout(timer)
      if (!data) return giveUp()
      resting = setTimeout(stop, IDLE)
      resolve(data)
    }
    worker.postMessage(pixels)
  })
}

function stop() {
  worker?.terminate()
  worker = null
}

// The network wants red, green, and blue apart, each centered the way its training
// photos were.
export function toInput(pixels) {
  const size = pixels.length / 4
  const input = new Float32Array(3 * size)
  const mean = [0.485, 0.456, 0.406], spread = [0.229, 0.224, 0.225]
  const brightest = pixels.reduce((most, value, i) => i % 4 === 3 ? most : Math.max(most, value), 1)
  for (let i = 0; i < size; i++) {
    for (let color = 0; color < 3; color++) input[color * size + i] = (pixels[i * 4 + color] / brightest - mean[color]) / spread[color]
  }
  return input
}

// Stretches the answer so faint shadows drop out and the clothes stay solid, with
// a soft edge between them. Returns null when it saw nothing worth keeping.
export function toMask(output) {
  const most = output.reduce((a, b) => Math.max(a, b)), least = output.reduce((a, b) => Math.min(a, b))
  if (most < 0.5) return null
  return Uint8ClampedArray.from(output, value => 255 * ((value - least) / (most - least) - 0.2) / 0.6)
}
