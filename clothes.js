// Closet for cash: the clothes you're selling, what they sold for, and getting that
// money onto a card.

import { parseDate, firstOfMonth, isoDate } from "./pay_schedule.js"
import { writeListing } from "./listing.js"
import { round, sum } from "./helpers.js"

export class Clothes {
  constructor(ledger) { this.ledger = ledger }

  get #items() { return this.ledger.data.closet }
  #find(id) { return this.ledger.find("closet", id) }

  // An item inside a bundle sells with it, so only the bundle is listed.
  get inStock() { return this.#items.filter(item => !item.soldOn && !item.bundleId).sort((a, b) => a.name.localeCompare(b.name)) }
  get sold() { return this.#items.filter(item => item.soldOn).sort((a, b) => b.soldOn.localeCompare(a.soldOn)) }

  // A bundle is one item with one price. It either holds items from the list, or
  // just says how many pieces it is: "10 t-shirts".
  contents({ id }) { return this.#items.filter(item => id && item.bundleId === id).sort((a, b) => a.name.localeCompare(b.name)) }

  pieces(item) {
    const contents = this.contents(item)
    return contents.length ? sum(contents, inside => this.pieces(inside)) : Number(item.pieces) || 1
  }

  // What can go in a bundle: anything in stock that isn't one already.
  bundleChoices(id) { return [...this.contents({ id }), ...this.inStock.filter(item => !this.contents(item).length)] }

  saveBundle({ contents, ...attributes }) {
    const { id } = this.ledger.save("closet", attributes)
    this.ledger.update({ closet: this.#items.map(item => contents.includes(item.id) ? { ...item, bundleId: id } : item.bundleId === id ? unbundled(item) : item) })
  }

  // Taking a bundle apart puts its items back on the list. Deleting one you've
  // sold deletes what was in it.
  destroy(id) {
    const { soldOn } = this.#find(id)
    const others = this.#items.filter(item => item.id !== id)
    this.ledger.update({ closet: soldOn ? others.filter(item => item.bundleId !== id) : others.map(item => item.bundleId === id ? unbundled(item) : item) })
  }

  get photoIds() { return new Set(this.#items.flatMap(item => item.photos ?? [])) }

  forgetPhoto(id) {
    const item = this.#items.find(item => item.photos?.includes(id))
    if (item) this.ledger.save("closet", { id: item.id, photos: item.photos.filter(photo => photo !== id) })
  }

  // A bundle's own photos, then those of what's inside.
  photosOf(item) { return [item, ...this.contents(item)].flatMap(({ photos }) => photos ?? []) }
  coverOf(item) { return this.photosOf(item)[0] }

  // The words for selling an item: yours if you changed them, or else the app's,
  // which keep up with the item. If it changed after you wrote yours, outdated says so.
  listing(item) {
    const written = writeListing(item, { contents: this.contents(item), pieces: this.pieces(item) })
    return {
      written,
      title: item.title || written.title,
      description: item.description || written.description,
      outdated: Object.keys(written).some(words => item[words] && item.written?.[words] !== written[words])
    }
  }

  // Words you didn't change aren't kept, so they never go stale.
  saveListing({ title, description, ...details }) {
    const { written } = this.listing({ ...this.#find(details.id), ...details })
    return this.ledger.save("closet", {
      ...details,
      title: title === written.title ? "" : title,
      description: description === written.description ? "" : description,
      written
    })
  }

  // The money comes from the sale itself, never a copy of it, so it can't be
  // counted twice: changing, undoing, or deleting a sale changes the plan with it.
  paymentsFor({ id }) { return this.ledger.data.payments.filter(p => p.type === "sale" && p.key.startsWith(`sale:${id}:`)) }

  // What a sale still has waiting to go to a card.
  unsent(item) {
    if (!item.soldOn || item.kept || this.ledger.debtTotal <= 0) return 0
    return round(Math.max(0, (Number(item.soldFor) || 0) - sum(this.paymentsFor(item), "amount")))
  }

  // Sends a sale to your focus card. If the card owes less than the sale made,
  // the rest keeps waiting, for the next card.
  send(id) {
    const item = this.#find(id)
    const card = this.ledger.plan().focus
    const amount = Math.min(this.unsent(item), Number(card?.balance) || 0)
    if (amount <= 0) return
    this.ledger.markDone({ key: `sale:${id}:${this.paymentsFor(item).length + 1}`, type: "sale", refId: card.id, name: item.name, amount, movesChecking: this.#inChecking(item) })
  }

  unsend(id) { this.paymentsFor({ id }).forEach(payment => this.ledger.undo(payment.key)) }

  // Not sold after all, so nothing went to a card either.
  restock(id) {
    this.unsend(id)
    this.ledger.save("closet", { id, soldFor: null, soldOn: null, kept: "" })
  }

  // Money still waiting counts this month. Money you've sent counts in the month
  // you sent it, next to the payment, so it never eats into that month's budget.
  get moneyByMonth() {
    const amounts = new Map()
    const add = (on, amount) => amounts.set(+firstOfMonth(on), round((amounts.get(+firstOfMonth(on)) ?? 0) + amount))
    this.sold.forEach(item => add(new Date(), this.unsent(item)))
    this.ledger.data.payments.filter(p => p.type === "sale").forEach(p => add(parseDate(p.on), p.amount))
    return [...amounts].filter(([, amount]) => amount > 0).map(([on, amount]) => ({ name: "Closet sales", amount, on: new Date(on) }))
  }

  // A balance you typed in after a sale already has its money in it.
  #inChecking(item, typedOn = this.ledger.typedOn("checking")) { return Boolean(typedOn) && isoDate(typedOn) > item.soldOn }

  // What's sitting in checking on its way to a card, and what a balance typed today
  // would add to it.
  get moneyInChecking() { return this.#waiting(item => this.#inChecking(item)) }
  newMoneyBy(today) { return this.#waiting(item => this.#inChecking(item, today) && !this.#inChecking(item)) }

  #waiting(isCounted) { return sum(this.sold.filter(isCounted), item => this.unsent(item)) }
}

function unbundled({ bundleId, ...item }) { return item }
