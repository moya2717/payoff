// One <dialog>, four kinds of records. Each kind is described by its fields;
// the form is built from that description, so adding a field is one line.
//
// Everything is typed on the number pad. No wheels, no pickers: dates are
// digits that get their slashes added as you type.

import { html, parseNumber, parseTypedDate, parseTypedMonth, showDate, showMonth } from "./helpers.js"

const money = { type: "money", inputmode: "decimal", placeholder: "0.00" }
const rate = { type: "rate", inputmode: "decimal", placeholder: "0.00" }
const day = { type: "day", inputmode: "numeric", placeholder: "1–31" }

const DATES = {
  date: { placeholder: "MM/DD/YYYY", show: showDate, parse: parseTypedDate, example: "09/01/2027" },
  month: { placeholder: "MM/YYYY", show: showMonth, parse: parseTypedMonth, example: "03/2027" }
}

export const FORMS = {
  bills: {
    noun: "bill",
    fields: [
      { name: "name", label: "Name", type: "text", placeholder: "Rent, electric, phone…", required: true },
      { name: "amount", label: "Monthly amount", ...money, required: true },
      { name: "dueDay", label: "Due day of month", ...day }
    ]
  },

  spending: {
    noun: "spending category",
    fields: [
      { name: "name", label: "Category", type: "text", placeholder: "Groceries, gas, fun money…", required: true },
      { name: "amount", label: "Monthly budget", ...money, required: true }
    ]
  },

  windfalls: {
    noun: "windfall",
    fields: [
      { name: "name", label: "What is it?", type: "text", placeholder: "Tax refund, bonus, gift…", required: true },
      { name: "amount", label: "Amount", ...money, required: true },
      { name: "month", label: "Month it arrives", type: "month", required: true, hint: "All of it goes to your focus card that month." }
    ]
  },

  cards: {
    noun: "credit card",
    fields: [
      { name: "name", label: "Card name", type: "text", placeholder: "Chase Freedom", required: true },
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
    <form method="dialog" data-kind="${kind}">
      <header>
        <button type="button" class="link" data-action="close-dialog">Cancel</button>
        <h2>${editing ? "Edit" : "New"} ${noun}</h2>
        <button type="submit" class="link strong">Save</button>
      </header>

      <input type="hidden" name="id" value="${record.id ?? ""}">

      <div class="fields">
        ${fields.map((field, i) => renderField(field, record[field.name], i === fields.length - 1))}
      </div>

      ${editing ? html`<button type="button" class="danger wide" data-action="destroy" data-kind="${kind}" data-id="${record.id}">Delete ${noun}</button>` : ""}
    </form>
  `
}

function renderField(field, value, isLast) {
  const date = DATES[field.type]

  return html`
    <label class="field">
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

    if (field.type === "text") {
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
        return { error: "Due day should be a whole number from 1 to 31." }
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
