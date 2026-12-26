// How every form works. Each kind is described by its fields, and the form is built from
// that description, so adding a field is one line. A form that needs more than its
// fields is drawn by the screen it belongs to, on the same sheet.
//
// Everything is typed on the number pad or tapped. No wheels, no pickers:
// dates are digits that get their slashes added as you type. A field with
// showWhen only appears when a choice above it calls for it.

import { FREQUENCIES } from "./pay_schedule.js"
import { CATEGORIES, ENTRY_TYPES, REPEATS } from "./upkeep.js"
import { CONDITIONS } from "./listing.js"
import { html, isSet, money, parseNumber, parseTypedDate, parseTypedMonth, showDate, showMonth } from "./helpers.js"

export const amount = { type: "money", inputmode: "decimal", placeholder: "0.00" }
const rate = { type: "rate", inputmode: "decimal", placeholder: "0.00" }
const day = { type: "day", inputmode: "numeric", placeholder: "1–31" }
const count = { type: "count", inputmode: "numeric" }
const months = { ...count, placeholder: "18" }

const DATES = {
  date: { placeholder: "MM/DD/YYYY", show: showDate, parse: parseTypedDate, example: "09/01/2027" },
  month: { placeholder: "MM/YYYY", show: showMonth, parse: parseTypedMonth, example: "03/2027" }
}

const itemName = { name: "name", label: "Item", type: "text", placeholder: "Denim jacket, size M…", required: true }
const asking = { name: "asking", label: "Asking price", ...amount, hint: "Optional. You can fill it in later." }
const photos = { name: "photos", label: "Photos", type: "photos" }

export const FORMS = {
  incomes: {
    noun: "income",
    fields: [
      { name: "name", label: "Nickname", type: "text", placeholder: "My paycheck, Sam's paycheck, Side job…", required: true },
      { name: "frequency", label: "How often it's paid", type: "choice", default: "biweekly",
        options: Object.fromEntries(Object.entries(FREQUENCIES).map(([key, { short }]) => [key, short])) },
      { name: "paycheck", label: "Take-home pay per check", ...amount, required: true, hint: "After taxes and deductions: what actually lands in the account." },
      { name: "payday", label: "A recent payday", type: "date", required: true, showWhen: ["frequency", "weekly", "biweekly"],
        hint: "Any past or upcoming payday. We count forward and back from it." },
      { name: "firstDay", label: "Payday (day of month)", ...day, placeholder: "15", required: true, showWhen: ["frequency", "semimonthly", "monthly"],
        hint: "Use 31 for “the last day of the month.”" },
      { name: "secondDay", label: "Second payday (day of month)", ...day, placeholder: "31", required: true, showWhen: ["frequency", "semimonthly"] }
    ]
  },

  savings: {
    noun: "savings goal",
    fields: [
      { name: "name", label: "Nickname", type: "text", placeholder: "Emergency fund, Vacation, Kids…", required: true },
      { name: "amount", label: "Save each month", ...amount, required: true },
      { name: "saved", label: "Saved so far", ...amount, hint: "Optional. Lets Payoff warn you before you cut an emergency fund too thin." }
    ]
  },

  races: {
    noun: "event",
    fields: [
      { name: "name", label: "Name", type: "text", placeholder: "Spring 10K, State tournament…", required: true },
      { name: "cost", label: "Total cost", ...amount, required: true, hint: "Entry, travel, food, a place to stay. Change it anytime, and your paychecks adjust." },
      { name: "on", label: "Date", type: "date", required: true, hint: "If you pay to sign up sooner, add that as its own line with the sign-up date." },
      { name: "saved", label: "Already set aside", ...amount, hint: "Optional. Leave out anything you've ticked off on a paycheck." }
    ]
  },

  bills: {
    noun: "bill",
    fields: [
      { name: "name", label: "Nickname", type: "text", placeholder: "Rent, Electric, Netflix + Hulu…", required: true },
      { name: "amount", label: "Monthly amount", ...amount, required: true },
      { name: "dueDay", label: "Due day of month", ...day }
    ]
  },

  spending: {
    noun: "spending category",
    fields: [
      { name: "name", label: "Nickname", type: "text", placeholder: "Groceries, Gas, Fun money…", required: true },
      { name: "amount", label: "Monthly budget", ...amount, required: true }
    ]
  },

  windfalls: {
    noun: "windfall",
    fields: [
      { name: "name", label: "Nickname", type: "text", placeholder: "Tax refund, Bonus, Birthday money…", required: true },
      { name: "amount", label: "Amount", ...amount, required: true },
      { name: "month", label: "Month it arrives", type: "month", required: true, hint: "All of it goes to your focus card that month." }
    ]
  },

  assets: {
    noun: "thing to track",
    fields: [
      { name: "name", label: "Nickname", type: "text", placeholder: "Honda Civic, House, Gym, Guitar…", required: true,
        hint: "Anything you spend on to keep running, or to keep you going." },
      { name: "category", label: "Category", type: "choice", default: "vehicle", wrap: true,
        options: Object.fromEntries(Object.entries(CATEGORIES).map(([key, { one, emoji }]) => [key, `${emoji} ${one}`])) }
    ]
  },

  upkeep: {
    noun: "expense",
    fields: [
      { name: "assetId", type: "hidden" },
      { name: "raceId", type: "hidden" },
      { name: "date", label: "Date", type: "date", required: true, hint: "For something that repeats, when it started." },
      { name: "name", label: "What was it", type: "text", placeholder: "Oil change, new tires, physical therapy…", required: true },
      { name: "type", label: "Type", type: "choice", default: "routine", wrap: true, options: ENTRY_TYPES },
      { name: "repeats", label: "Repeats", type: "choice", default: "once", wrap: true, options: REPEATS,
        hint: "Memberships and subscriptions: Payoff counts every payment from the start date to today." },
      { name: "endedOn", label: "Ended on", type: "date", showWhen: ["repeats", "weekly", "monthly", "yearly"], hint: "Leave blank if it's ongoing." },
      { name: "amount", label: "Cost", ...amount, required: true, hint: "For something that repeats, the cost each time." },
      { name: "paidFrom", label: "Paid from", type: "choice", wrap: true, optional: true, options: context => context.accounts ?? [],
        hint: "Optional. For anything since your last check-in, that balance updates too: a card's goes up, checking goes down." },
      { name: "notes", label: "Notes", type: "text", placeholder: "Mileage, shop, warranty…", hint: "Optional." }
    ]
  },

  // You add a pile of clothes at once, so this form stays open for the next one.
  closet: {
    noun: "item",
    another: true,
    fields: [
      itemName,
      asking,
      { name: "pieces", label: "How many pieces", ...count, placeholder: "1", hint: "10 for a bundle of 10 t-shirts. The price is for all of them." },
      photos
    ]
  },

  // Items from the list, sold together for one price.
  bundle: {
    noun: "bundle",
    records: "closet",
    remove: "Take apart",
    fields: [
      { ...itemName, label: "Name", placeholder: "Summer bundle…" },
      { ...asking, label: "Price for all of it" },
      { name: "contents", label: "What's in it", type: "contents", atLeast: 2 },
      photos
    ]
  },

  sale: {
    noun: "sale",
    fields: [
      { name: "soldFor", label: "Sold for", ...amount, required: true, hint: "What you ended up with, after any fees or shipping." },
      { name: "soldOn", label: "Date", type: "date", required: true },
      { name: "kept", label: "Where the money goes", type: "choice", options: { "": "A credit card", yes: "I kept it" } },
      itemName,
      asking
    ]
  },

  // What a buyer wants to know, asked only once you're writing the listing. The
  // title and description are written for you, and yours to change.
  listing: {
    noun: "listing",
    fields: [
      { name: "brand", label: "Brand", type: "text", placeholder: "Optional" },
      { name: "size", label: "Size", type: "text", placeholder: "Optional" },
      { name: "condition", label: "Condition", type: "choice", wrap: true, optional: true, options: CONDITIONS },
      { name: "notes", label: "Worth mentioning", type: "text", capitalize: "sentences", placeholder: "Small mark on the cuff, runs big…" },
      { name: "title", label: "Title", type: "text" },
      { name: "description", label: "Description", type: "text" }
    ]
  },

  // Checking something off a paycheck, with the real amount and date.
  payment: {
    noun: "payment",
    fields: [
      { name: "key", type: "hidden" },
      { name: "type", type: "hidden" },
      { name: "refId", type: "hidden" },
      { name: "name", type: "hidden" },
      { name: "check", type: "hidden" },
      { name: "amount", label: "Amount paid", ...amount, required: true },
      { name: "on", label: "Date", type: "date", required: true }
    ]
  },

  // An offer you're thinking about. Tried out, never saved.
  offer: {
    noun: "offer",
    fields: [
      { name: "kind", label: "What's the offer?", type: "choice", default: "transfer", options: { transfer: "Balance transfer", lower: "Lower APR" } },
      { name: "cardId", label: "Which card?", type: "choice", wrap: true, options: context => context.cards },
      { name: "rate", label: "New rate (%)", ...rate, required: true, showWhen: ["kind", "transfer"] },
      { name: "months", label: "Months it lasts", ...months, required: true, showWhen: ["kind", "transfer"] },
      { name: "laterApr", label: "APR after that (%)", ...rate, required: true, showWhen: ["kind", "transfer"] },
      { name: "fee", label: "Transfer fee (%)", ...rate, required: true, showWhen: ["kind", "transfer"], hint: "Often 3% to 5%." },
      { name: "amount", label: "Most you can move", ...amount, placeholder: "All of it", showWhen: ["kind", "transfer"], hint: "The fee uses up some of the new limit." },
      { name: "minimumPayment", label: "New card's minimum", ...amount, placeholder: "Estimated", showWhen: ["kind", "transfer"] },
      { name: "lowerRate", label: "New APR (%)", ...rate, required: true, showWhen: ["kind", "lower"] },
      { name: "lowerMonths", label: "Months it lasts", ...months, placeholder: "For good", showWhen: ["kind", "lower"] }
    ]
  },

  // The setbacks the odds engine throws at you. Blank uses its guess.
  odds: {
    noun: "setback",
    fields: [
      { name: "surpriseEvery", label: "A surprise bill, every", ...months, hint: "Months between car repairs, vet visits, and the like." },
      { name: "surpriseCost", label: "What it costs", ...amount, hint: "Skip anything your spending budget already covers." },
      { name: "shortEvery", label: "A bad month, every", ...months, hint: "Months between ones with less pay or too much spending." },
      { name: "shortBy", label: "How short you are", ...amount, hint: "What's missing by the end of it." }
    ]
  },

  cards: {
    noun: "credit card",
    fields: [
      { name: "name", label: "Nickname", type: "text", placeholder: "Chase Freedom, Gas card, Sam's Visa…", required: true, hint: "Whatever helps you recognize it." },
      { name: "balance", label: "Current balance", ...amount, required: true },
      { name: "apr", label: "APR (%)", ...rate, required: true, hint: "The purchase APR on your statement." },
      { name: "minimumPayment", label: "Minimum payment", ...amount, hint: "Leave blank to estimate (1% + interest, at least $25)." },
      { name: "dueDay", label: "Due day of month", ...day },
      { name: "lastPaymentAmount", label: "Last payment", ...amount, hint: "What you paid most recently. Checking off a payment on the Today tab fills this in for you." },
      { name: "lastPaymentOn", label: "Last payment date", type: "date", hint: "With the due day, this tells Payoff whether you're paid up, and what to pay if one was missed." },
      { name: "monthlyCharges", label: "New charges per month", ...amount, hint: "Spending you'll keep putting on this card that isn't already in your Budget tab. It's added to the balance every month." },
      { name: "creditLimit", label: "Credit limit", ...amount, hint: "Optional. Shows how much of your limit you're using." },
      { name: "lateFee", label: "Late fee", ...amount, placeholder: "30.00", hint: "Optional. On your statement. Most cards charge about $30 the first time." },
      { name: "promoApr", label: "Promo APR (%)", ...rate, hint: "Optional. A 0% balance transfer, for example." },
      { name: "promoEndsOn", label: "Promo ends on", type: "date" }
    ]
  }
}

// The sheet a form sits on: a way out, its title, and what saves it.
export function sheet(kind, { title, id, cancel = "Cancel", submit = "Save" }, contents) {
  return html`
    <form method="dialog" data-kind="${kind}" novalidate>
      <header>
        <button type="button" class="link" data-action="close-dialog">${cancel}</button>
        <h2>${title}</h2>
        <button type="submit" class="link strong">${submit}</button>
      </header>
      ${id ? html`<input type="hidden" name="id" value="${id}">` : ""}
      ${contents}
    </form>
  `
}

// context carries choices that depend on your data, like which cards you have.
export function renderForm(kind, record = {}, context = {}) {
  const { noun, fields, another, records = kind, remove = `Delete ${noun}` } = FORMS[kind]
  const { id } = record

  return sheet(kind, { id, title: `${id ? "Edit" : "New"} ${noun}`, submit: another && !id ? "Add" : "Save" }, html`
    <div class="fields">${renderFields(fields, record, context)}</div>
    ${id ? html`<button type="button" class="danger wide" data-action="destroy" data-kind="${records}" data-id="${id}">${remove}</button>` : ""}
  `)
}

export function renderFields(fields, record = {}, context = {}) {
  return fields.map((field, i) => {
    const value = record[field.name]
    if (field.type === "hidden") return html`<input type="hidden" name="${field.name}" value="${value ?? ""}">`
    if (field.type === "photos") return renderPhotos(field, value ?? [])
    if (field.type === "contents") return renderContents(field, value ?? [], context.choices)
    if (field.type === "choice") return renderChoice(field, value, context)
    return renderInput(field, value, { hidden: !shows(field, name => record[name] || fields.find(field => field.name === name).default), isLast: i === fields.length - 1 })
  })
}

// Whether the choice above a field calls for it.
function shows({ showWhen }, valueOf) {
  if (!showWhen) return true
  const [controller, ...values] = showWhen
  return values.includes(valueOf(controller))
}

function renderInput(field, value, { hidden, isLast }) {
  const date = DATES[field.type]
  const [controller, ...values] = field.showWhen ?? []

  return html`
    <label class="field" ${controller ? html`data-show-when="${controller}" data-show-values="${values.join(" ")}"` : ""} ${hidden ? html`hidden` : ""}>
      <span>${field.label}</span>
      <input name="${field.name}" type="text" value="${date ? date.show(value) : value ?? ""}"
        ${date ? html`inputmode="numeric" data-format="${field.type}" placeholder="${date.placeholder}"` : ""}
        ${field.inputmode ? html`inputmode="${field.inputmode}"` : ""}
        ${field.placeholder ? html`placeholder="${field.placeholder}"` : ""}
        enterkeyhint="${isLast ? "done" : "next"}"
        ${field.required ? html`required` : ""}
        ${field.type === "text" ? html`autocapitalize="${field.capitalize ?? "words"}"` : ""}
        autocomplete="off">
      ${field.hint ? html`<small>${field.hint}</small>` : ""}
    </label>
  `
}

function renderChoice(field, value, context) {
  const current = value || field.default || ""
  const options = typeof field.options === "function" ? field.options(context) : field.options
  const choices = Array.isArray(options) ? options : Object.entries(options).map(([value, label]) => ({ value, label }))

  return html`
    <div class="field">
      <span>${field.label}</span>
      <input type="hidden" name="${field.name}" value="${current}">
      <div class="${field.wrap ? "chips" : "segmented compact"}" role="radiogroup" aria-label="${field.label}" ${field.optional ? html`data-optional` : ""}>
        ${choices.map(choice => html`
          <button type="button" role="radio" aria-checked="${choice.value === current}" data-action="choose" data-value="${choice.value}">${choice.label}</button>`)}
      </div>
      ${field.hint ? html`<small>${field.hint}</small>` : ""}
    </div>
  `
}

function renderPhotos(field, ids) {
  return html`
    <div class="field">
      <span>${field.label}</span>
      <input type="hidden" name="${field.name}" value="${ids.join(" ")}">
      <div class="photos">
        ${ids.map(photoInForm)}
        <label class="add-photo" aria-label="Add photos">📷<input type="file" accept="image/*" multiple data-add-photos hidden></label>
      </div>
      <small>Backgrounds turn white by themselves. Tap Background to switch a photo back.</small>
    </div>
  `
}

export function photoInForm(id) {
  return html`
    <div class="photo">
      <img data-photo="${id}" data-size="full" alt="">
      <button type="button" class="remove" data-action="remove-photo" data-id="${id}" aria-label="Remove photo">×</button>
      <button type="button" class="background" data-action="switch-background" data-id="${id}">Background</button>
    </div>
  `
}

function renderContents(field, chosen, choices) {
  return html`
    <div class="field">
      <span>${field.label}</span>
      <ul class="picks">
        ${choices.map(item => pick({ name: field.name, value: item.id, checked: chosen.includes(item.id) }, item.name, isSet(item.asking) ? money(item.asking) : ""))}
      </ul>
    </div>
  `
}

// One line of a list you tick.
export function pick({ name, value, checked = false }, label, amount) {
  return html`
    <li><label>
      <input type="checkbox" name="${name}" value="${value}" ${checked ? html`checked` : ""}>
      <span>${label}</span>
      <small>${amount}</small>
    </label></li>`
}

// Turns the submitted form back into a record, or returns an error message.
export function readForm(form) {
  const data = new FormData(form)
  const record = { id: data.get("id") || undefined }

  for (const field of FORMS[form.dataset.kind].fields) {
    const { value, error } = shows(field, name => data.get(name)) ? read(field, data) : { value: null }
    if (error) return { error }
    record[field.name] = value
  }
  return { record }
}

function read(field, data) {
  const { name, label, type, required } = field
  const raw = String(data.get(name) ?? "").trim()

  if (required && raw === "") return { error: `${label} is required.` }
  if (["text", "choice", "hidden"].includes(type)) return { value: raw }
  if (type === "photos") return { value: raw.split(" ").filter(Boolean) }
  if (type === "contents") {
    const value = data.getAll(name)
    return value.length < field.atLeast ? { error: `Pick at least ${field.atLeast} items.` } : { value }
  }
  if (DATES[type]) {
    const value = raw && DATES[type].parse(raw)
    return value === null ? { error: `${label} should look like ${DATES[type].example}.` } : { value }
  }

  const value = parseNumber(raw)
  const problem = raw && problemWith(type, value)
  return problem ? { error: `${label} ${problem}` } : { value }
}

function problemWith(type, number) {
  if (number === null) return "should be a number."
  if (number < 0) return "can't be negative."
  if (type === "day" && (number < 1 || number > 31 || !Number.isInteger(number))) return "should be a whole number from 1 to 31."
  if (type === "count" && (number < 1 || !Number.isInteger(number))) return "should be a whole number, like 18."
  if (type === "rate" && number > 100) return "looks too high. Enter it as a percent, like 24.99."
}
