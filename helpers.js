// Small helpers shared by the whole app: safe HTML, money, dates, and typing.

// Tagged template that escapes interpolated values, so a card named
// "<script>" shows up as text. Arrays are joined; html`` results nest safely.
class SafeHTML {
  constructor(string) { this.string = string }
  toString() { return this.string }
}

export function html(strings, ...values) {
  const render = value => {
    if (value instanceof SafeHTML) return value.string
    if (Array.isArray(value)) return value.map(render).join("")
    if (value === null || value === undefined || value === false) return ""
    return String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c])
  }
  return new SafeHTML(strings.reduce((out, string, i) => out + string + (i < values.length ? render(values[i]) : ""), ""))
}

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })
const wholeDollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })

export function money(amount, { whole = false } = {}) {
  return (whole ? wholeDollars : dollars).format(Number(amount) || 0)
}

// $290, but $87.50: cents only when there are some.
export function brief(amount) { return money(amount, { whole: Number.isInteger(amount) }) }

// Dollars to the nearest cent, so sums never drift.
export function round(dollars) { return Math.round(dollars * 100) / 100 }

export function sum(records, field) { return round(records.reduce((total, record) => total + (Number(record[field]) || 0), 0)) }

// Zero is an answer; blank isn't.
export function isSet(value) { return value !== null && value !== undefined && value !== "" }

export function percent(rate) {
  return `${(Number(rate) || 0).toFixed(2).replace(/\.?0+$/, "")}%`
}

export function monthYear(date) {
  return date ? date.toLocaleDateString("en-US", { month: "short", year: "numeric" }) : "Never"
}

export function shortDate(date) { return date.toLocaleDateString("en-US", { month: "short", day: "numeric" }) }
export function weekdayDate(date) { return date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) }
export function fullDate(date) { return date ? date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "" }

export function duration(months) {
  if (months === Infinity) return "50+ years"
  const years = Math.floor(months / 12)
  const rest = months % 12
  const parts = []
  if (years) parts.push(`${years} yr${years === 1 ? "" : "s"}`)
  if (rest || !years) parts.push(`${rest} mo${rest === 1 ? "" : "s"}`)
  return parts.join(" ")
}

export function ordinal(day) {
  if (!day) return ""
  const n = Number(day)
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? "th" : { 1: "st", 2: "nd", 3: "rd" }[n % 10] ?? "th"
  return `${n}${suffix}`
}

// Accepts "1,234.56", "$1234", " 12 " → number. Blank → null.
export function parseNumber(value) {
  const cleaned = String(value ?? "").replace(/[$,%\s]/g, "")
  if (cleaned === "") return null
  const number = Number(cleaned)
  return Number.isFinite(number) ? number : null
}

// Typed dates. iPhone number pads have no slash key, so you type only digits
// and the slashes appear for you: "1201" → "12/01". A month or day that can
// only be one digit gets its zero for free: "4" → "04".
export function typeDate(value, { withDay = true } = {}) {
  let rest = String(value).replace(/\D/g, "")
  const parts = []
  let part

  ;[part, rest] = takeTwo(rest, 1)
  parts.push(part)
  if (withDay) {
    ;[part, rest] = takeTwo(rest, 3)
    parts.push(part)
  }
  parts.push(rest.slice(0, 4))

  return parts.filter(Boolean).join("/")
}

function takeTwo(digits, maxFirstDigit) {
  if (!digits) return ["", ""]
  if (Number(digits[0]) > maxFirstDigit) return [`0${digits[0]}`, digits.slice(1)]
  return [digits.slice(0, 2), digits.slice(2)]
}

// "9/1/2027", "09/01/27" → "2027-09-01". Invalid → null.
export function parseTypedDate(text) {
  const match = String(text).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/)
  if (!match) return null
  const [month, day, year] = [Number(match[1]), Number(match[2]), fullYear(match[3])]
  const date = new Date(year, month - 1, day)
  if (date.getMonth() !== month - 1 || date.getDate() !== day) return null
  return `${year}-${pad(month)}-${pad(day)}`
}

// "3/2027", "03/27" → "2027-03". Invalid → null.
export function parseTypedMonth(text) {
  const match = String(text).trim().match(/^(\d{1,2})\/(\d{2}|\d{4})$/)
  if (!match || Number(match[1]) < 1 || Number(match[1]) > 12) return null
  return `${fullYear(match[2])}-${pad(Number(match[1]))}`
}

// Stored ISO values back into what you'd type.
export function showDate(iso) {
  const [year, month, day] = String(iso ?? "").split("-")
  return day ? `${month}/${day}/${year}` : ""
}

export function showMonth(iso) {
  const [year, month] = String(iso ?? "").split("-")
  return month ? `${month}/${year}` : ""
}

function fullYear(year) { return year.length === 2 ? 2000 + Number(year) : Number(year) }
function pad(n) { return String(n).padStart(2, "0") }
