// One <dialog>, eight kinds of records. Each kind is described by its fields;
// the form is built from that description, so adding a field is one line.
//
// Everything is typed on the number pad or tapped. No wheels, no pickers:
// dates are digits that get their slashes added as you type. A field with
// showWhen only appears when a choice above it calls for it.

import { FREQUENCIES } from "./pay_schedule.js"
import { html, parseNumber, parseTypedDate, parseTypedMonth, showDate, showMonth } from "./helpers.js"

const money = { type: "money", inputmode: "decimal", placeholder: "0.00" }
const rate = { type: "rate", inputmode: "decimal", placeholder: "0.00" }
const day = { type: "day", inputmode: "numeric", placeholder: "1–31" }

const DATES = {
  date: { placeholder: "MM/DD/YYYY", show: showDate, parse: parseTypedDate, example: "09/01/2027" },
  month: { placeholder: "MM/YYYY", show: showMonth, parse: parseTypedMonth, example: "03/2027" }
}

export const FORMS = {
  incomes: {
    noun: "income",
    fields: [
      { name: "name", label: "Nickname", type: "text", placeholder: "My paycheck, Sam's paycheck, Side job…", required: true },
      { name: "frequency", label: "How often it's paid", type: "choice", default: "biweekly",
        options: Object.fromEntries(Object.entries(FREQUENCIES).map(([key, { short }]) => [key, short])) },
      { name: "paycheck", label: "Take-home pay per check", ...money, required: true, hint: "After taxes and deductions: what actually lands in the account." },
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
      { name: "amount", label: "Save each month", ...money, required: true },
      { name: "saved", label: "Saved so far", ...money, hint: "Optional. Lets Payoff warn you before you cut an emergency fund too thin." }
    ]
  },

  bills: {
    noun: "bill",
    fields: [
      { name: "name", label: "Nickname", type: "text", placeholder: "Rent, Electric, Netflix + Hulu…", required: true },
      { name: "amount", label: "Monthly amount", ...money, required: true },
      { name: "dueDay", label: "Due day of month", ...day }
    ]
  },

  spending: {
    noun: "spending category",
    fields: [
      { name: "name", label: "Nickname", type: "text", placeholder: "Groceries, Gas, Fun money…", required: true },
      { name: "amount", label: "Monthly budget", ...money, required: true }
    ]
  },

  windfalls: {
    noun: "windfall",
    fields: [
      { name: "name", label: "Nickname", type: "text", placeholder: "Tax refund, Bonus, Birthday money…", required: true },
      { name: "amount", label: "Amount", ...money, required: true },
      { name: "month", label: "Month it arrives", type: "month", required: true, hint: "All of it goes to your focus card that month." }
    ]
  },

  assets: {
    noun: "thing to track",
    fields: [
      { name: "name", label: "Nickname", type: "text", placeholder: "Honda Civic, House, Boat…", required: true,
        hint: "Anything you pay to keep running." }
    ]
  },

  upkeep: {
    noun: "maintenance",
    fields: [
      { name: "assetId", type: "hidden" },
      { name: "date", label: "Date", type: "date", required: true },
      { name: "name", label: "What was done", type: "text", placeholder: "Oil change, new tires, plumber…", required: true },
      { name: "amount", label: "Cost", ...money, required: true },
      { name: "notes", label: "Notes", type: "text", placeholder: "Mileage, shop, warranty…", hint: "Optional." }
    ]
  },

  cards: {
    noun: "credit card",
    fields: [
      { name: "name", label: "Nickname", type: "text", placeholder: "Chase Freedom, Gas card, Sam's Visa…", required: true, hint: "Whatever helps you recognize it." },
      { name: "balance", label: "Current balance", ...money, required: true },
      { name: "apr", label: "APR (%)", ...rate, required: true, hint: "The purchase APR on your statement." },
      { name: "minimumPayment", label: "Minimum payment", ...money, hint: "Leave blank to estimate (1% + interest, at least $25)." },
      { name: "dueDay", label: "Due day of month", ...day },
      { name: "monthlyCharges", label: "New charges per month", ...money, hint: "Spending you'll keep putting on this card that isn't already in your Budget tab. It's added to the balance every month." },
      { name: "creditLimit", label: "Credit limit", ...money, hint: "Optional. Shows how much of your limit you're using." },
      { name: "promoApr", label: "Promo APR (%)", ...rate, hint: "Optional. A 0% balance transfer, for example." },
      { name: "promoEndsOn", label: "Promo ends on", type: "date" }
    ]
  }
}

export function renderForm(kind, record = {}) {
  const { noun, fields } = FORMS[kind]
  const editing = Boolean(record.id)

  return html`
    <form method="dialog" data-kind="${kind}" novalidate>
      <header>
        <button type="button" class="link" data-action="close-dialog">Cancel</button>
        <h2>${editing ? "Edit" : "New"} ${noun}</h2>
        <button type="submit" class="link strong">Save</button>
      </header>

      <input type="hidden" name="id" value="${record.id ?? ""}">

      <div class="fields">
        ${fields.map((field, i) => renderField(field, record, fields, i === fields.length - 1))}
      </div>

      ${editing ? html`<button type="button" class="danger wide" data-action="destroy" data-kind="${kind}" data-id="${record.id}">Delete ${noun}</button>` : ""}
    </form>
  `
}

function renderField(field, record, fields, isLast) {
  const value = record[field.name]
  const date = DATES[field.type]

  if (field.type === "hidden") return html`<input type="hidden" name="${field.name}" value="${value ?? ""}">`

  if (field.type === "choice") {
    const current = value || field.default
    return html`
      <div class="field">
        <span>${field.label}</span>
        <input type="hidden" name="${field.name}" value="${current}">
        <div class="segmented compact" role="radiogroup" aria-label="${field.label}">
          ${Object.entries(field.options).map(([key, label]) => html`
            <button type="button" role="radio" aria-checked="${key === current}" data-action="choose" data-value="${key}">${label}</button>`)}
        </div>
      </div>
    `
  }

  let showWhen = ""
  if (field.showWhen) {
    const [controller, ...values] = field.showWhen
    const current = record[controller] || fields.find(f => f.name === controller).default
    showWhen = html`data-show-when="${controller}" data-show-values="${values.join(" ")}" ${values.includes(current) ? "" : html`hidden`}`
  }

  return html`
    <label class="field" ${showWhen}>
      <span>${field.label}</span>
      <input name="${field.name}" type="text" value="${date ? date.show(value) : value ?? ""}"
        ${date ? html`inputmode="numeric" data-format="${field.type}" placeholder="${date.placeholder}"` : ""}
        ${field.inputmode ? html`inputmode="${field.inputmode}"` : ""}
        ${field.placeholder ? html`placeholder="${field.placeholder}"` : ""}
        enterkeyhint="${isLast ? "done" : "next"}"
        ${field.required ? html`required` : ""}
        ${field.type === "text" ? html`autocapitalize="words"` : ""}
        autocomplete="off">
      ${field.hint ? html`<small>${field.hint}</small>` : ""}
    </label>
  `
}

// Turns the submitted form back into a record, or returns an error message.
export function readForm(form) {
  const { fields } = FORMS[form.dataset.kind]
  const data = new FormData(form)
  const record = { id: data.get("id") || undefined }

  for (const field of fields) {
    const raw = String(data.get(field.name) ?? "").trim()

    if (field.showWhen) {
      const [controller, ...values] = field.showWhen
      if (!values.includes(data.get(controller))) {
        record[field.name] = null
        continue
      }
    }

    if (["text", "choice", "hidden"].includes(field.type)) {
      record[field.name] = raw
    } else if (DATES[field.type]) {
      const { parse, example } = DATES[field.type]
      if (raw && !parse(raw)) return { error: `${field.label} should look like ${example}.` }
      record[field.name] = raw ? parse(raw) : ""
    } else {
      const number = parseNumber(raw)
      if (raw && number === null) return { error: `${field.label} should be a number.` }
      if (number !== null && number < 0) return { error: `${field.label} can't be negative.` }
      if (field.type === "day" && number !== null && (number < 1 || number > 31 || !Number.isInteger(number))) {
        return { error: `${field.label} should be a whole number from 1 to 31.` }
      }
      if (field.type === "rate" && number !== null && number > 100) return { error: `${field.label} looks too high. Enter it as a percent, like 24.99.` }
      record[field.name] = number
    }

    if (field.required && (record[field.name] === "" || record[field.name] === null)) {
      return { error: `${field.label} is required.` }
    }
  }

  return { record }
}
