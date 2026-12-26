import { test } from "node:test"
import assert from "node:assert/strict"
import { typeDate, parseTypedDate, parseTypedMonth, showDate, showMonth, parseNumber, sum, plural } from "./helpers.js"

test("adds slashes as you type a date", () => {
  assert.equal(typeDate("1"), "1")
  assert.equal(typeDate("12"), "12")
  assert.equal(typeDate("120"), "12/0")
  assert.equal(typeDate("1204"), "12/04")
  assert.equal(typeDate("12042026"), "12/04/2026")
  assert.equal(typeDate("120420269"), "12/04/2026")
  assert.equal(typeDate("12/04/2026"), "12/04/2026")
})

test("pads months and days that can only be one digit", () => {
  assert.equal(typeDate("4"), "04")
  assert.equal(typeDate("45"), "04/05")
  assert.equal(typeDate("452027"), "04/05/2027")
  assert.equal(typeDate("1312027"), "13/12/027") // nonsense in, caught by parseTypedDate
})

test("adds slashes as you type a month", () => {
  assert.equal(typeDate("3", { withDay: false }), "03")
  assert.equal(typeDate("32027", { withDay: false }), "03/2027")
  assert.equal(typeDate("1127", { withDay: false }), "11/27")
})

test("reads typed dates and months", () => {
  assert.equal(parseTypedDate("09/01/2027"), "2027-09-01")
  assert.equal(parseTypedDate("9/1/27"), "2027-09-01")
  assert.equal(parseTypedDate("02/30/2027"), null)
  assert.equal(parseTypedDate("13/12/027"), null)
  assert.equal(parseTypedDate("tomorrow"), null)

  assert.equal(parseTypedMonth("03/2027"), "2027-03")
  assert.equal(parseTypedMonth("3/27"), "2027-03")
  assert.equal(parseTypedMonth("13/2027"), null)
})

test("shows stored dates the way you type them", () => {
  assert.equal(showDate("2027-09-01"), "09/01/2027")
  assert.equal(showMonth("2027-03"), "03/2027")
  assert.equal(showDate(""), "")
  assert.equal(showDate(null), "")
})

test("reads money however you type it", () => {
  assert.equal(parseNumber("$1,234.56"), 1234.56)
  assert.equal(parseNumber("24.99%"), 24.99)
  assert.equal(parseNumber(""), null)
  assert.equal(parseNumber("abc"), null)
})

test("sums add up a field, or what a function says each record is worth", () => {
  const items = [{ price: "10.10", count: 1 }, { price: 20.2, count: 2 }, {}]

  assert.equal(sum(items, "price"), 30.3)
  assert.equal(sum(items, ({ price, count }) => price * count), 50.5)
})

test("counts read like words", () => {
  assert.deepEqual([plural(1, "day"), plural(2, "day"), plural(0, "entry", "entries")], ["1 day", "2 days", "0 entries"])
})
