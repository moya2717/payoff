import { test } from "node:test"
import assert from "node:assert/strict"
import { Ledger } from "./ledger.js"
import { writeListing } from "./listing.js"
import { renderCloset } from "./closet.js"
import { renderListingForm } from "./closet.js"

const closetWith = items => {
  const saved = new Map([["payoff.ledger", JSON.stringify({ closet: items })]])
  return new Ledger({ getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) })
}

const jacket = { id: "jacket", name: "Denim jacket", asking: 45, photos: ["front", "back"] }
const details = { brand: "Northfield", size: "M", condition: "like-new", notes: "small mark on the left cuff" }
const titled = attributes => writeListing({ name: "Denim jacket", ...attributes }).title
const listingOf = (ledger, id = "jacket") => ledger.clothes.listing(ledger.find("closet", id))

test("a listing says everything you entered", () => {
  assert.deepEqual(writeListing({ ...jacket, ...details }), {
    title: "Northfield Denim jacket, size M",
    description: "Brand: Northfield\nSize: M\nCondition: Like new\n\nSmall mark on the left cuff.\n\nAsking $45."
  })
})

test("a listing says nothing you didn't enter", () => {
  assert.deepEqual(writeListing({ name: "Denim jacket" }), { title: "Denim jacket", description: "" })
  assert.deepEqual(writeListing({ name: "Denim jacket", brand: "", size: "", condition: "", notes: "", asking: null }), { title: "Denim jacket", description: "" })
  assert.equal(writeListing({ name: "Denim jacket", asking: 12.5 }).description, "Asking $12.50.")
})

test("the title doesn't repeat what the name already says", () => {
  assert.equal(titled({ name: "Northfield jacket, size M", brand: "northfield", size: "M" }), "Northfield jacket, size M")
  assert.equal(titled({ name: "Rivers jeans", brand: "River's" }), "Rivers jeans")
  assert.equal(titled({ name: "Suit, 40R", size: "40R" }), "Suit, 40R")
  assert.equal(titled({ name: "Men's shirt", size: "S" }), "Men's shirt, size S")
  assert.equal(titled({ size: "size 10" }), "Denim jacket, size 10")
  assert.equal(titled({ size: "One size" }), "Denim jacket, One size")
})

test("a bundle's listing says what's in it, and that the price is for all of it", () => {
  const ledger = closetWith([
    { id: "blue", name: "Blue tee", asking: 8, size: "M", condition: "good", notes: "faded a little", photos: ["blue"] },
    { id: "red", name: "Red tee, size L", asking: 8, photos: ["red"] },
    { id: "socks", name: "Socks", pieces: 6 }
  ])
  ledger.clothes.saveBundle({ name: "Tee bundle", asking: 20, photos: ["pile"], contents: ["blue", "red", "socks"] })
  const bundle = ledger.clothes.inStock[0]

  assert.deepEqual(ledger.clothes.listing(bundle).written, {
    title: "Tee bundle, 8 pieces",
    description: "8 pieces, sold together:\n• Blue tee, size M, good. Faded a little.\n• Red tee, size L\n• Socks, 6 pieces\n\nAsking $20 for all of it."
  })
  assert.deepEqual(ledger.clothes.photosOf(bundle), ["pile", "blue", "red"])
  assert.deepEqual(writeListing({ name: "10 t-shirts", asking: 40 }, { pieces: 10 }), {
    title: "10 t-shirts",
    description: "10 pieces, sold together.\n\nAsking $40 for all of it."
  })
})

test("the app's words keep up with the item; yours stay as you wrote them", () => {
  const ledger = closetWith([jacket])
  ledger.clothes.saveListing({ id: "jacket", ...details, title: "Northfield Denim jacket, size M", description: "Best jacket I own." })
  assert.equal(ledger.find("closet", "jacket").title, "") // the app wrote it, so it isn't kept
  assert.equal(listingOf(ledger).description, "Best jacket I own.")
  assert.equal(listingOf(ledger).outdated, false)

  ledger.save("closet", { id: "jacket", asking: 30, name: "Jean jacket" })
  assert.equal(listingOf(ledger).title, "Northfield Jean jacket, size M")
  assert.equal(listingOf(ledger).description, "Best jacket I own.")
  assert.equal(listingOf(ledger).outdated, true)

  ledger.clothes.saveListing({ id: "jacket", ...details, title: "", description: "" }) // cleared, so written again
  assert.match(listingOf(ledger).description, /Asking \$30\.$/)
  assert.equal(listingOf(ledger).outdated, false)
})

test("a listing leaves the item's price, photos, and sale alone, and comes back from a backup", () => {
  const ledger = closetWith([jacket])
  ledger.clothes.saveListing({ id: "jacket", ...details, title: "My title", description: "" })
  ledger.save("closet", { id: "jacket", name: "Denim jacket", asking: 45, pieces: null, photos: ["front"] }) // what the item's own form saves
  const backup = ledger.export()
  ledger.reset()
  ledger.import(backup)

  const { asking, photos, brand, title } = ledger.find("closet", "jacket")
  assert.deepEqual({ asking, photos, brand, title }, { asking: 45, photos: ["front"], brand: "Northfield", title: "My title" })
})

test("only what's in stock gets a listing, and its words are just text", () => {
  const ledger = closetWith([{ ...jacket, name: `<b>"Tee"</b>` }, { id: "sold", name: "Boots", soldFor: 5, soldOn: "2027-01-10" }])
  assert.equal(String(renderCloset(ledger)).split(`data-action="listing"`).length, 2)

  const item = ledger.find("closet", "jacket")
  const form = String(renderListingForm(ledger, item))
  assert.doesNotMatch(form, /<b>/)
  assert.match(form, /Share photos and words/)
})
