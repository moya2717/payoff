import { test, mock } from "node:test"
import assert from "node:assert/strict"
import { Ledger } from "./ledger.js"
import { renderCloset } from "./closet.js"
import { buildClosetList } from "./closet_list.js"

class MemoryStorage {
  #items = new Map()
  getItem(key) { return this.#items.get(key) ?? null }
  setItem(key, value) { this.#items.set(key, String(value)) }
}

const on = (date, fn) => () => {
  mock.timers.enable({ apis: ["Date"], now: new Date(`${date}T12:00:00`) })
  try { fn() } finally { mock.timers.reset() }
}

const CARDS = [
  { id: "visa", name: "Visa", balance: 3000, apr: 26.99, minimumPayment: 90 },
  { id: "store", name: "Store", balance: 500, apr: 18, minimumPayment: 30 }
]

const closetWith = (items, data = {}) => {
  const storage = new MemoryStorage()
  storage.setItem("payoff.ledger", JSON.stringify({ debtPayment: 300, cards: CARDS, closet: items, ...data }))
  return new Ledger(storage)
}

const jacket = { id: "jacket", name: "Jacket", asking: 50 }
const soldJacket = { ...jacket, soldFor: 40, soldOn: "2027-01-10" }
const balances = ledger => ledger.all("cards").map(card => card.balance)
const outlook = ledger => {
  const plan = ledger.plan()
  return { months: plan.exactMonths, interest: plan.totalInterest, regular: plan.budgetThisMonth, stillToPay: plan.months[0].paidCents }
}

test("a sale is extra money for the cards this month, and an unsold item isn't", on("2027-01-12", () => {
  const unsold = closetWith([jacket])
  const sold = closetWith([soldJacket])

  assert.deepEqual(unsold.extraMoney(), [])
  assert.deepEqual(sold.extraMoney().map(({ name, amount }) => ({ name, amount })), [{ name: "Closet sales", amount: 40 }])
  assert.equal(outlook(sold).stillToPay - outlook(unsold).stillToPay, 4000)
}))

test("sending a sale to a card changes where the money is, never how much there is", on("2027-01-12", () => {
  const ledger = closetWith([soldJacket])
  const before = outlook(ledger)
  ledger.clothes.send("jacket")

  assert.deepEqual(balances(ledger), [2960, 500])
  assert.equal(ledger.clothes.unsent(ledger.find("closet", "jacket")), 0)
  assert.deepEqual(outlook(ledger), { ...before, stillToPay: before.stillToPay - 4000 })
  assert.ok(ledger.clothes.paymentsFor(soldJacket)[0].impact.days > 0)

  ledger.clothes.send("jacket") // a second tap has nothing left to send
  assert.deepEqual(balances(ledger), [2960, 500])

  ledger.clothes.unsend("jacket")
  assert.deepEqual(balances(ledger), [3000, 500])
  assert.deepEqual(outlook(ledger), before)
}))

test("a sale sent next month doesn't use up next month's budget", () => {
  const ledger = closetWith([{ ...soldJacket, soldOn: "2027-01-30" }])
  const without = closetWith([])

  on("2027-02-03", () => {
    assert.equal(outlook(ledger).stillToPay - outlook(without).stillToPay, 4000) // still waiting to go
    ledger.clothes.send("jacket")
    assert.equal(outlook(ledger).stillToPay, outlook(without).stillToPay)
  })()

  on("2027-03-03", () => {
    assert.deepEqual(ledger.extraMoney(), [])
    assert.equal(ledger.plan().paidNow, 0)
  })()
})

test("changing a sale's price changes the plan by the difference", on("2027-01-12", () => {
  const ledger = closetWith([soldJacket])
  ledger.save("closet", { id: "jacket", soldFor: 25 })
  assert.equal(ledger.extraMoney()[0].amount, 25)

  ledger.clothes.send("jacket")
  ledger.save("closet", { id: "jacket", soldFor: 45 }) // $25 went, $20 still to go
  assert.equal(ledger.clothes.unsent(ledger.find("closet", "jacket")), 20)
  ledger.clothes.send("jacket")
  assert.deepEqual(balances(ledger), [2955, 500])
  assert.equal(ledger.extraMoney()[0].amount, 45)

  ledger.save("closet", { id: "jacket", soldFor: 30 }) // $45 really was paid
  assert.equal(ledger.clothes.unsent(ledger.find("closet", "jacket")), 0)

  ledger.clothes.unsend("jacket")
  assert.deepEqual(balances(ledger), [3000, 500])
}))

test("putting an item back in stock takes back the sale and its payment", on("2027-01-12", () => {
  const ledger = closetWith([jacket])
  const before = outlook(ledger)
  ledger.save("closet", { id: "jacket", soldFor: 40, soldOn: "2027-01-12" })
  ledger.clothes.send("jacket")
  ledger.clothes.restock("jacket")

  assert.deepEqual(balances(ledger), [3000, 500])
  assert.deepEqual(outlook(ledger), before)
  assert.deepEqual(ledger.clothes.inStock.map(item => item.name), ["Jacket"])
}))

test("deleting an item drops money that hasn't been sent, and keeps a payment that has", on("2027-01-12", () => {
  const ledger = closetWith([soldJacket, { ...soldJacket, id: "boots", name: "Boots" }])
  const without = closetWith([])
  ledger.clothes.send("jacket")
  const sent = outlook(ledger)
  ledger.destroy("closet", "jacket")
  assert.deepEqual(balances(ledger), [2960, 500])
  assert.deepEqual(outlook(ledger), sent)

  ledger.destroy("closet", "boots")
  assert.equal(outlook(ledger).stillToPay, outlook(without).stillToPay)
}))

test("a sale bigger than the focus card's balance sends the rest to the next card", on("2027-01-12", () => {
  const cards = [{ ...CARDS[0], balance: 25, minimumPayment: 10 }, CARDS[1]]
  const ledger = closetWith([soldJacket], { cards })
  ledger.clothes.send("jacket")
  assert.deepEqual(balances(ledger), [0, 500])
  assert.equal(ledger.clothes.unsent(ledger.find("closet", "jacket")), 15)

  ledger.clothes.send("jacket")
  assert.deepEqual(balances(ledger), [0, 485])
  ledger.clothes.unsend("jacket")
  assert.deepEqual(balances(ledger), [25, 500])
}))

test("money you kept, or made with no debt, isn't promised to a card", on("2027-01-12", () => {
  assert.deepEqual(closetWith([{ ...soldJacket, kept: "yes" }]).extraMoney(), [])

  const debtFree = closetWith([soldJacket], { cards: [] })
  assert.deepEqual(debtFree.extraMoney(), [])
  assert.match(String(renderCloset(debtFree)), /\$40\.00/)
}))

test("a sale leaves checking alone, unless a balance you typed in already had it", on("2027-01-12", () => {
  const cash = closetWith([soldJacket], { accounts: { checking: 1000, savings: null } })
  cash.clothes.send("jacket")
  assert.equal(cash.data.accounts.checking, 1000)
  assert.equal(cash.safeToSpend().amount, 1000)

  const banked = closetWith([soldJacket])
  banked.checkIn({ accounts: { checking: 1040 } }) // two days after the sale
  assert.equal(banked.safeToSpend().amount, 1000) // $40 of it is spoken for
  banked.clothes.send("jacket")
  assert.equal(banked.data.accounts.checking, 1000)
  assert.equal(banked.safeToSpend().amount, 1000)
  banked.clothes.unsend("jacket")
  assert.equal(banked.data.accounts.checking, 1040)
}))

test("sales reach the cards on top of a plan that follows your paychecks", on("2027-01-12", () => {
  const income = { incomes: [{ id: "me", name: "Me", frequency: "semimonthly", paycheck: 400, firstDay: 1, secondDay: 15 }], debtPayment: null }
  const without = closetWith([], income)
  const ledger = closetWith([soldJacket], income)

  assert.ok(ledger.followsPaychecks)
  assert.equal(outlook(ledger).stillToPay - outlook(without).stillToPay, 4000)
  const fromChecks = l => l.checksIn(new Date()).flatMap(check => check.extras).reduce((sum, extra) => sum + extra.amount, 0)
  assert.equal(fromChecks(ledger), fromChecks(without)) // paychecks aren't asked to send it
}))

test("backups from before the closet still restore, and the closet round-trips", on("2027-01-12", () => {
  const { closet, ...older } = JSON.parse(closetWith([]).export())
  const ledger = closetWith([soldJacket])
  const backup = ledger.export()
  ledger.import(JSON.stringify(older))
  assert.deepEqual(ledger.all("closet"), [])
  assert.deepEqual(balances(ledger), [3000, 500])

  ledger.import(backup)
  assert.deepEqual(ledger.clothes.sold.map(item => item.name), ["Jacket"])
}))

test("the printed list has every item, over as many pages as it takes, and nothing about your cards", on("2027-01-12", () => {
  const stock = Array.from({ length: 70 }, (_, i) => ({ id: `s${i}`, name: `Shirt ${i} (size M)`, asking: i % 5 ? 12 : null }))
  const list = buildClosetList(closetWith([...stock, soldJacket]))

  stock.forEach(({ name }) => assert.ok(list.includes(name.replace("(", "\\(").replace(")", "\\)")), name))
  assert.match(list, /In stock \\\(continued\\\)/)
  assert.match(list, /\(Jacket\)[\s\S]*\(\$40\.00\)[\s\S]*\(Jan 10, 2027\)/)
  assert.doesNotMatch(list, /Visa|3,?000/)
}))

test("an item called <b> is just text", () => {
  assert.doesNotMatch(String(renderCloset(closetWith([{ ...jacket, name: "<b>" }]))), /<b>/)
})

const shirts = ["Blue tee", "Red tee", "Green tee"].map((name, i) => ({ id: `tee${i}`, name, asking: 8, photos: i ? [`photo${i}`] : [] }))
const bundled = (items = shirts, data) => {
  const ledger = closetWith(structuredClone(items), data)
  ledger.clothes.saveBundle({ name: "Tee bundle", asking: 20, contents: ["tee0", "tee1"] })
  return { ledger, bundle: ledger.all("closet").find(item => item.name === "Tee bundle") }
}
const names = items => items.map(item => item.name)

test("a bundle is one item with one price, and what's in it leaves the list", () => {
  const { ledger, bundle } = bundled()

  assert.deepEqual(names(ledger.clothes.inStock), ["Green tee", "Tee bundle"])
  assert.deepEqual(names(ledger.clothes.contents(bundle)), ["Blue tee", "Red tee"])
  assert.equal(ledger.clothes.pieces(bundle), 2)
  assert.equal(ledger.clothes.coverOf(bundle), "photo1") // borrowed from the red tee
  assert.match(String(renderCloset(ledger)), /2 pieces: Blue tee, Red tee/)
  assert.deepEqual(names(ledger.clothes.bundleChoices()), ["Green tee"]) // a bundle can't go in a bundle
  assert.deepEqual(names(ledger.clothes.bundleChoices(bundle.id)), ["Blue tee", "Red tee", "Green tee"])
})

test("a bundle's sale counts once, sent and undone like any other", on("2027-01-12", () => {
  const { ledger, bundle } = bundled()
  const before = outlook(ledger)
  ledger.save("closet", { id: bundle.id, soldFor: 18, soldOn: "2027-01-12" })

  assert.equal(ledger.extraMoney()[0].amount, 18)
  assert.deepEqual(names(ledger.clothes.sold), ["Tee bundle"])
  assert.deepEqual(names(ledger.clothes.inStock), ["Green tee"])

  ledger.clothes.send(bundle.id)
  assert.deepEqual(balances(ledger), [2982, 500])
  ledger.clothes.restock(bundle.id)
  assert.deepEqual(outlook(ledger), before)
  assert.deepEqual(names(ledger.clothes.inStock), ["Green tee", "Tee bundle"])
}))

test("items move in and out of a bundle, and taking it apart puts them back", () => {
  const { ledger, bundle } = bundled()
  ledger.clothes.saveBundle({ id: bundle.id, name: "Tee bundle", contents: ["tee1", "tee2"] })
  assert.deepEqual(names(ledger.clothes.inStock), ["Blue tee", "Tee bundle"])

  ledger.destroy("closet", bundle.id)
  assert.deepEqual(names(ledger.clothes.inStock), ["Blue tee", "Green tee", "Red tee"])
})

test("deleting a bundle you sold deletes what was in it", () => {
  const { ledger, bundle } = bundled()
  ledger.save("closet", { id: bundle.id, soldFor: 18, soldOn: "2027-01-12" })
  ledger.destroy("closet", bundle.id)
  assert.deepEqual(names(ledger.all("closet")), ["Green tee"])
})

test("10 t-shirts can be one line, and count as 10 pieces", () => {
  const ledger = closetWith([{ id: "tees", name: "T-shirts", asking: 40, pieces: 10 }, jacket])
  assert.equal(ledger.clothes.inStock.reduce((count, item) => count + ledger.clothes.pieces(item), 0), 11)
  assert.match(String(renderCloset(ledger)), /10 pieces/)
  assert.match(buildClosetList(ledger), /\(T-shirts \\\(10 pieces\\\)\)/)
})

test("the ledger knows which photos are in use, and forgets one that couldn't be saved", () => {
  const { ledger } = bundled()
  assert.deepEqual([...ledger.clothes.photoIds], ["photo1", "photo2"])
  ledger.clothes.forgetPhoto("photo1")
  assert.deepEqual([...ledger.clothes.photoIds], ["photo2"])
})

test("the printed list shows photos, and lists what's in a bundle", () => {
  const { ledger } = bundled()
  const jpeg = Uint8Array.from([0xff, 0xd8, 0x00, 0xff, 0xd9])
  const list = buildClosetList(ledger, { squares: new Map([["photo1", jpeg]]) })

  assert.match(list, /Tee bundle \\\(2 pieces\\\)/)
  assert.match(list, /\(Blue tee, Red tee\)/)
  assert.match(list, /\/DCTDecode\] \/Length 11 >>\nstream\nffd800ffd9>\nendstream/)
  assert.match(list, /\/XObject << \/P1 6 0 R >>/)
  assert.match(list, /\/P1 Do/)
})
