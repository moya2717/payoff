// Closet photos. They live in their own store (IndexedDB) on this phone, apart
// from your money: running out of room can cost you a photo, never a balance.
//
// Every photo is redrawn smaller before it's kept, which also drops the time and
// place a phone hides in its pictures. A small square goes in lists and on paper.
//
// A photo with a white background also keeps its original, so you can switch back.

import { findClothes, SIDE } from "./cutout.js"

const LONGEST_SIDE = 1200
export const SQUARE = 160
export const PHOTO_BACKUP = `{"app":"payoff-photos"`
const ROOM_TO_LEAVE = 50 * 1024 * 1024 // bytes the phone must still have free for us

export class Photos {
  #urls = new Map()
  #adding = Promise.resolve()
  #switching = Promise.resolve()

  // One at a time, because a dozen full-size photos at once is more than a phone can hold.
  add(id, file) {
    const added = this.#adding.then(async () => {
      await checkRoom()
      const { full, square } = await shrink(file)
      await this.#store("readwrite", store => store.put({ id, full, square }))
    })
    this.#adding = added.catch(() => {})
    return added
  }

  // White background on, or back to the photo as you took it. Also one at a time,
  // but apart from adding, so new photos show up while older ones are worked on.
  switchBackground(id) {
    const switched = this.#switching.then(async () => {
      await this.#adding
      const photo = await this.find(id)
      if (!photo) return
      await this.#change(id, photo.original ? await putBack(photo) : await clearBackground(photo))
    })
    this.#switching = switched.catch(() => {})
    return switched
  }

  // One step in the store, so a photo you removed meanwhile stays removed.
  async #change(id, changes) {
    await checkRoom()
    await this.#store("readwrite", store => {
      const request = store.get(id)
      request.onsuccess = () => request.result && store.put({ ...request.result, ...changes })
      return request
    })
    this.#forget(id)
  }

  async find(id) { return this.#store("readonly", store => store.get(id)) }

  // Waits its turn, so a photo you cancel while it's being added goes away too.
  async destroy(id) {
    await this.#adding
    this.#forget(id)
    await this.#store("readwrite", store => store.delete(id))
  }

  #forget(id) {
    for (const size of ["full", "square"]) {
      URL.revokeObjectURL(this.#urls.get(`${size}:${id}`))
      this.#urls.delete(`${size}:${id}`)
    }
  }

  // Views render <img data-photo="id">; this fills in the picture. A photo that
  // isn't on this phone (you restored a backup without it) leaves no broken image.
  show(root) {
    root.querySelectorAll("img[data-photo]").forEach(async image => {
      const { photo: id, size = "square" } = image.dataset
      const url = await this.#url(id, size).catch(() => null)
      if (url) image.src = url
      else image.remove()
    })
  }

  async #url(id, size) {
    const key = `${size}:${id}`
    if (!this.#urls.has(key)) {
      await this.#adding
      const photo = await this.find(id)
      if (!photo) return null
      this.#urls.set(key, URL.createObjectURL(photo[size]))
    }
    return this.#urls.get(key)
  }

  // Full photos as files, to share or save. Skips any that aren't on this phone.
  async files(ids, name) {
    const files = []
    for (const id of ids) {
      const photo = await this.find(id)
      if (photo) files.push(new File([photo.full], `${name}-${files.length + 1}.jpg`, { type: "image/jpeg" }))
    }
    return files
  }

  // The small squares as bytes, for the printed list: a Map of id → Uint8Array.
  async squares(ids) {
    const squares = new Map()
    for (const id of ids) {
      const photo = await this.find(id).catch(() => null)
      if (photo) squares.set(id, new Uint8Array(await photo.square.arrayBuffer()))
    }
    return squares
  }

  // A backup file of their own, so the backup of your money stays small and simple.
  async export(ids) {
    const parts = []
    for (const id of ids) {
      const photo = await this.find(id)
      if (photo) parts.push(parts.length ? "," : "", JSON.stringify({ id, full: await toBase64(photo.full), square: await toBase64(photo.square) }))
    }
    return new Blob([`${PHOTO_BACKUP},"version":1,"photos":[`, ...parts, "]}"], { type: "application/json" })
  }

  async import({ photos }) {
    await checkRoom()
    for (const { id, full, square } of photos) {
      await this.#store("readwrite", store => store.put({ id, full: fromBase64(full), square: fromBase64(square) }))
    }
    return photos.length
  }

  async #store(mode, work) {
    const database = await this.#database()
    return new Promise((resolve, reject) => {
      const transaction = database.transaction("photos", mode)
      const request = work(transaction.objectStore("photos"))
      transaction.oncomplete = () => resolve(request.result)
      transaction.onabort = transaction.onerror = () => reject(transaction.error ?? request.error)
    })
  }

  #opened = null
  #database() {
    this.#opened ??= new Promise((resolve, reject) => {
      const request = indexedDB.open("payoff-photos", 1)
      request.onupgradeneeded = () => request.result.createObjectStore("photos", { keyPath: "id" })
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    this.#opened.catch(() => { this.#opened = null })
    return this.#opened
  }
}

async function checkRoom() {
  const { quota = Infinity, usage = 0 } = await navigator.storage?.estimate?.() ?? {}
  if (quota - usage < ROOM_TO_LEAVE) throw new Error("This phone is almost out of space.")
}

async function shrink(file) {
  const bitmap = await createImageBitmap(file)
  const { width, height } = bitmap
  const scale = Math.min(1, LONGEST_SIDE / Math.max(width, height))
  const side = Math.min(width, height)

  const full = await draw(bitmap, [0, 0, width, height], Math.round(width * scale), Math.round(height * scale))
  const square = await draw(bitmap, [(width - side) / 2, (height - side) / 2, side, side], SQUARE, SQUARE)
  bitmap.close()
  return { full, square }
}

async function clearBackground({ full: original }) {
  const bitmap = await createImageBitmap(original)
  const { width, height } = bitmap

  const small = paper(SIDE, SIDE)
  small.drawImage(bitmap, 0, 0, SIDE, SIDE)
  const pixels = small.getImageData(0, 0, SIDE, SIDE)
  const mask = await findClothes(pixels.data)
  mask.forEach((sure, i) => { pixels.data[i * 4 + 3] = sure })
  small.putImageData(pixels, 0, 0)

  const clothes = paper(width, height)
  clothes.imageSmoothingQuality = "high"
  clothes.drawImage(small.canvas, 0, 0, width, height)
  clothes.globalCompositeOperation = "source-in" // the photo, only where the clothes are
  clothes.drawImage(bitmap, 0, 0)
  bitmap.close()

  return { ...await shrink(clothes.canvas), original }
}

async function putBack({ original }) {
  return { full: original, square: (await shrink(original)).square, original: null }
}

function paper(width, height) {
  return Object.assign(document.createElement("canvas"), { width, height }).getContext("2d")
}

function draw(bitmap, from, width, height) {
  const context = paper(width, height)
  context.fillStyle = "#ffffff" // a see-through picture would turn black as a JPEG
  context.fillRect(0, 0, width, height)
  context.drawImage(bitmap, ...from, 0, 0, width, height)
  return new Promise((resolve, reject) => context.canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("That photo couldn't be read.")), "image/jpeg", 0.8))
}

async function toBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ""
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(binary)
}

function fromBase64(text) { return new Blob([Uint8Array.from(atob(text), char => char.charCodeAt(0))], { type: "image/jpeg" }) }
