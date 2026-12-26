import { test } from "node:test"
import assert from "node:assert/strict"
import { toInput, toMask } from "./cutout.js"

test("the network gets red, green, and blue apart, measured against the brightest", () => {
  const input = toInput(new Uint8ClampedArray([200, 0, 0, 255, 0, 100, 200, 255]))
  const [red, green, blue] = [input.slice(0, 2), input.slice(2, 4), input.slice(4, 6)]
  assert.ok(Math.abs(red[0] - (1 - 0.485) / 0.229) < 1e-5)
  assert.ok(Math.abs(green[1] - (0.5 - 0.456) / 0.224) < 1e-5)
  assert.ok(Math.abs(blue[1] - (1 - 0.406) / 0.225) < 1e-5)
  assert.ok(toInput(new Uint8ClampedArray(8)).every(Number.isFinite), "an all-black photo")
})

test("faint shadows drop out, clothes stay solid, and the edge stays soft", () => {
  const [nothing, shadow, edge, solid, sure] = toMask(new Float32Array([0, 0.15, 0.5, 0.85, 1]))
  assert.deepEqual([nothing, shadow, solid, sure], [0, 0, 255, 255])
  assert.ok(edge > 100 && edge < 155)
})

test("a photo with nothing in it has no cutout", () => {
  assert.equal(toMask(new Float32Array([0.01, 0.02, 0.3])), null)
  assert.equal(toMask(new Float32Array([0, 0, 0])), null)
})
