// One <dialog>, ten kinds of records, plus checking off a payment, marking something
// sold, writing its listing, updating your balances, trying out a lower rate, and running your odds. Each kind is described by its fields;
// the form is built from that description, so adding a field is one line.
//
// Everything is typed on the number pad or tapped. No wheels, no pickers:
// dates are digits that get their slashes added as you type. A field with
// showWhen only appears when a choice above it calls for it.

import { FREQUENCIES } from "./pay_schedule.js"
import { CATEGORIES, ENTRY_TYPES, REPEATS } from "./upkeep.js"
import { waitingForOffer } from "./lower_rate.js"
import { CONDITIONS } from "./listing.js"
import { html, isSet, money as dollars, parseNumber, parseTypedDate, parseTypedMonth, shortDate, showDate, showMonth } from "./helpers.js"

const money = { type: "money", inputmode: "decimal", placeholder: "0.00" }
const rate = { type: "rate", inputmode: "decimal", placeholder: "0.00" }
const day = { type: "day", inputmode: "numeric", placeholder: "1–31" }
const count = { type: "count", inputmode: "numeric" }
const months = { ...count, placeholder: "18" }

const DATES = {
  date: { placeholder: "MM/DD/YYYY", show: showDate, parse: parseTypedDate, example: "09/01/2027" },
  month: { placeholder: "MM/YYYY", show: showMonth, parse: parseTypedMonth, example: "03/2027" }
}

const itemName = { name: "name", label: "Item", type: "text", placeholder: "Denim jacket, size M…", required: true }
const asking = { name: "asking", label: "Asking price", ...money, hint: "Optional. You can fill it in later." }
const photos = { name: "photos", label: "Photos", type: "photos" }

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

  races: {
    noun: "event",
    fields: [
      { name: "name", label: "Name", type: "text", placeholder: "Spring 10K, State tournament…", required: true },
      { name: "cost", label: "Total cost", ...money, required: true, hint: "Entry, travel, food, a place to stay. Change it anytime, and your paychecks adjust." },
      { name: "on", label: "Date", type: "date", required: true, hint: "If you pay to sign up sooner, add that as its own line with the sign-up date." },
      { name: "saved", label: "Already set aside", ...money, hint: "Optional. Leave out anything you've ticked off on a paycheck." }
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
      { name: "amount", label: "Cost", ...money, required: true, hint: "For something that repeats, the cost each time." },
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
      { name: "soldFor", label: "Sold for", ...money, required: true, hint: "What you ended up with, after any fees or shipping." },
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
      { name: "amount", label: "Amount paid", ...money, required: true },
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
      { name: "amount", label: "Most you can move", ...money, placeholder: "All of it", showWhen: ["kind", "transfer"], hint: "The fee uses up some of the new limit." },
      { name: "minimumPayment", label: "New card's minimum", ...money, placeholder: "Estimated", showWhen: ["kind", "transfer"] },
      { name: "lowerRate", label: "New APR (%)", ...rate, required: true, showWhen: ["kind", "lower"] },
      { name: "lowerMonths", label: "Months it lasts", ...months, placeholder: "For good", showWhen: ["kind", "lower"] }
    ]
  },

  // The setbacks the odds engine throws at you. Blank uses its guess.
  odds: {
    noun: "setback",
    fields: [
      { name: "surpriseEvery", label: "A surprise bill, every", ...months, hint: "Months between car repairs, vet visits, and the like." },
      { name: "surpriseCost", label: "What it costs", ...money, hint: "Skip anything your spending budget already covers." },
      { name: "shortEvery", label: "A bad month, every", ...months, hint: "Months between ones with less pay or too much spending." },
      { name: "shortBy", label: "How short you are", ...money, hint: "What's missing by the end of it." }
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
      { name: "lastPaymentAmount", label: "Last payment", ...money, hint: "What you paid most recently. Checking off a payment on the Today tab fills this in for you." },
      { name: "lastPaymentOn", label: "Last payment date", type: "date", hint: "With the due day, this tells Payoff whether you're paid up, and what to pay if one was missed." },
      { name: "monthlyCharges", label: "New charges per month", ...money, hint: "Spending you'll keep putting on this card that isn't already in your Budget tab. It's added to the balance every month." },
      { name: "creditLimit", label: "Credit limit", ...money, hint: "Optional. Shows how much of your limit you're using." },
      { name: "lateFee", label: "Late fee", ...money, placeholder: "30.00", hint: "Optional. On your statement. Most cards charge about $30 the first time." },
      { name: "promoApr", label: "Promo APR (%)", ...rate, hint: "Optional. A 0% balance transfer, for example." },
      { name: "promoEndsOn", label: "Promo ends on", type: "date" }
    ]
  }
}

// context carries choices that depend on your data, like which cards you have.
export function renderForm(kind, record = {}, context = {}) {
  const { noun, fields, another, records = kind, remove = `Delete ${noun}` } = FORMS[kind]
  const editing = Boolean(record.id)

  return html`
    <form method="dialog" data-kind="${kind}" novalidate>
      <header>
        <button type="button" class="link" data-action="close-dialog">Cancel</button>
        <h2>${editing ? "Edit" : "New"} ${noun}</h2>
        <button type="submit" class="link strong">${another && !editing ? "Add" : "Save"}</button>
      </header>

      <input type="hidden" name="id" value="${record.id ?? ""}">

      <div class="fields">
        ${fields.map((field, i) => renderField(field, record, fields, i === fields.length - 1, context))}
      </div>

      ${editing ? html`<button type="button" class="danger wide" data-action="destroy" data-kind="${records}" data-id="${record.id}">${remove}</button>` : ""}
    </form>
  `
}

// Marking something sold, or changing a sale. paidTo names the card it went to, if it has.
export function renderSaleForm(item, { paidTo, today }) {
  const { fields } = FORMS.sale
  const record = item.soldOn ? item : { ...item, soldFor: item.asking, soldOn: today }

  return html`
    <form method="dialog" data-kind="sale" novalidate>
      <header>
        <button type="button" class="link" data-action="close-dialog">Cancel</button>
        <h2>${item.name}</h2>
        <button type="submit" class="link strong">${item.soldOn ? "Save" : "Sold"}</button>
      </header>

      <input type="hidden" name="id" value="${item.id}">

      <div class="fields">
        ${fields.map((field, i) => renderField(field, record, fields, i === fields.length - 1))}
      </div>

      ${paidTo ? html`<p class="note">${paidTo}. If that changed, untick this sale and tick it again.</p>` : ""}
      ${item.soldOn ? html`
        <button type="button" class="secondary wide" data-action="restock" data-id="${item.id}">Not sold, put it back in stock</button>
        <button type="button" class="danger wide" data-action="destroy" data-kind="closet" data-id="${item.id}">Delete item</button>` : ""}
    </form>
  `
}

// The details up top, and the words they make underneath, ready to change, copy, or share.
export function renderListingForm(item, { written, title, description, outdated, photos }) {
  const details = FORMS.listing.fields.filter(({ name }) => !(name in written))

  return html`
    <form method="dialog" data-kind="listing" novalidate>
      <header>
        <button type="button" class="link" data-action="close-dialog">Cancel</button>
        <h2>${item.name}</h2>
        <button type="submit" class="link strong">Save</button>
      </header>

      <input type="hidden" name="id" value="${item.id}">

      <div class="fields">
        ${photos.length ? html`<div class="photos">${photos.map(id => html`<div class="photo"><img data-photo="${id}" data-size="full" alt=""></div>`)}</div>` : ""}
        ${details.map(field => renderField(field, item, details))}

        <div class="field words">
          <span>Title <button type="button" class="link" data-action="copy" data-words="title">Copy</button></span>
          <input name="title" type="text" value="${title}" data-written="${written.title}" aria-label="Title" enterkeyhint="next" autocomplete="off">
        </div>
        <div class="field words">
          <span>Description <button type="button" class="link" data-action="copy" data-words="description">Copy</button></span>
          <textarea name="description" rows="8" data-written="${written.description}" aria-label="Description" placeholder="Add a detail above, or type your own.">${description}</textarea>
          <small>Change anything you like. Clear a box to have it written again.</small>
        </div>
        ${outdated ? html`<p class="caution">This item changed after you wrote your own words. Check that they still fit.</p>` : ""}
      </div>

      <button type="button" class="primary wide" data-action="share-listing">${photos.length ? "Share photos and words" : "Share"}</button>
      ${photos.length
        ? html`<button type="button" class="secondary wide" data-action="share-photos" data-id="${item.id}">Save or share just the photos</button>`
        : html`<p class="note">No photo yet. Tap the item in the closet to add one.</p>`}
    </form>
  `
}

const EFFECTS = {
  paycheck: "Adds it to checking.",
  bill: "Takes it out of checking.",
  card: "Takes it out of checking and lowers the card's balance.",
  pastdue: "Takes it out of checking and lowers the card's balance. Your card counts as caught up.",
  extra: "Takes it out of checking and lowers the card's balance.",
  savings: "Moves it from checking to savings."
}

export function renderPaymentForm(step, { tracksChecking = false, today }) {
  const received = step.type === "paycheck"
  const fields = FORMS.payment.fields.map(field => field.name === "amount" && received ? { ...field, label: "Amount received" } : field)
  const record = { ...step, refId: step.refId ?? "", amount: step.payment?.amount ?? step.amount, on: step.payment?.on ?? today }
  const editKind = { bill: "bills", card: "cards", pastdue: "cards" }[step.type]

  return html`
    <form method="dialog" data-kind="payment" novalidate>
      <header>
        <button type="button" class="link" data-action="close-dialog">Cancel</button>
        <h2>${step.name}</h2>
        <button type="submit" class="link strong">${received ? "Received" : "Paid"}</button>
      </header>

      <input type="hidden" name="id" value="">

      <div class="fields">
        ${fields.map((field, i) => renderField(field, record, fields, i === fields.length - 1))}
      </div>

      <p class="note">${tracksChecking ? EFFECTS[step.type] : ["card", "extra", "pastdue"].includes(step.type) ? "Lowers the card's balance. Add your checking balance and Payoff will track it too." : "Add your checking balance, and Payoff keeps it up to date as you check things off."}</p>

      ${step.payment ? html`<button type="button" class="danger wide" data-action="undo-payment" data-key="${step.key}">${received ? "Not received yet" : "Not paid yet"}</button>` : ""}
      ${editKind ? html`<button type="button" class="secondary wide" data-action="edit" data-kind="${editKind}" data-id="${step.refId}">Edit ${step.type === "bill" ? "bill" : "card"} details</button>` : ""}
    </form>
  `
}

// Type in an offer, and the answer shows up under it as you go.
export function renderOfferForm(cards) {
  const { fields } = FORMS.offer
  const names = cards.map(card => ({ value: card.id, label: card.name }))
  const context = { cards: names.length > 1 ? [{ value: "", label: "Whichever helps most" }, ...names] : [{ ...names[0], value: "" }] }

  return html`
    <form method="dialog" data-kind="offer" novalidate>
      <header>
        <button type="button" class="link" data-action="close-dialog">Close</button>
        <h2>Lower-rate check</h2>
        <button type="submit" class="link strong">Check</button>
      </header>

      <div class="fields">
        ${fields.map((field, i) => renderField(field, {}, fields, i === fields.length - 1, context))}
      </div>

      <div data-offer-result aria-live="polite">${waitingForOffer}</div>
    </form>
  `
}

// Your odds up top, and the guesses behind them below, ready to change.
export function renderOddsForm(answer, { typed, guesses }) {
  const fields = FORMS.odds.fields.map(field => ({ ...field, placeholder: guesses[field.name] }))

  return html`
    <form method="dialog" data-kind="odds" novalidate>
      <header>
        <button type="button" class="link" data-action="close-dialog">Close</button>
        <h2>The odds engine</h2>
        <button type="submit" class="link strong">Run</button>
      </header>

      <div data-odds-result aria-live="polite">${answer}</div>

      <h3>What could go wrong</h3>
      <div class="fields">
        ${fields.map((field, i) => renderField(field, typed, fields, i === fields.length - 1))}
      </div>
      <p class="note">The gray numbers are guesses. Type your own and tap Run, or clear one to go back to the guess.</p>
    </form>
  `
}

// Whenever you look at your bank: type the balances that changed, and leave the rest.
export function renderCheckIn(cards, accounts, steps = []) {
  const fields = [
    { name: "checking", label: "Checking", ...money, hint: "Leave blank if you'd rather not track it." },
    { name: "savings", label: "Savings", ...money },
    ...cards.map(card => ({ name: `card:${card.id}`, label: card.name, ...money, required: true }))
  ]
  const cardsStart = 2
  const record = {
    ...Object.fromEntries(cards.map(card => [`card:${card.id}`, card.balance])),
    checking: accounts.checking,
    savings: accounts.savings
  }

  return html`
    <form method="dialog" data-kind="checkin" novalidate>
      <header>
        <button type="button" class="link" data-action="close-dialog">Cancel</button>
        <h2>Check-in</h2>
        <button type="submit" class="link strong">Save</button>
      </header>

      <p class="note">Type the ones that changed, from your banking app. The more you type, the better Payoff can tell what you spent from what you paid.</p>

      <div class="fields">
        <h3>Bank accounts</h3>
        ${fields.map((field, i) => html`${i === cardsStart ? html`<h3>Credit cards</h3>` : ""}${renderField(field, record, fields, i === fields.length - 1)}`)}
        ${steps.length ? html`
          <div class="field">
            <span>Already gone through?</span>
            <ul class="picks">${steps.map(stepToConfirm)}</ul>
            <small>Payoff checks these off when your balances say so. Tap any it got wrong.</small>
          </div>` : ""}
      </div>
    </form>
  `
}

function stepToConfirm({ key, type, name, amount, owed, due }) {
  return html`
    <li><label>
      <input type="checkbox" name="done" value="${key}">
      <span>${name}<small>${type === "paycheck" ? "Landed" : "Due"} ${shortDate(due)}</small></span>
      <small>${dollars(owed || amount)}</small>
    </label></li>`
}

export function readCheckIn(form) {
  const balances = {}
  const accounts = {}

  for (const input of form.querySelectorAll("input[type=text]")) {
    const raw = input.value.trim()
    const number = parseNumber(raw)
    const label = input.closest(".field").querySelector("span").textContent
    if (raw && number === null) return { error: `${label} should be a number.` }

    if (input.name.startsWith("card:")) {
      if (number === null) return { error: `${label}'s balance is required.` }
      if (number < 0) return { error: `${label}'s balance can't be negative.` }
      balances[input.name.slice(5)] = number
    } else {
      accounts[input.name] = number
    }
  }

  const done = [...form.querySelectorAll("[name=done]:checked")].map(({ value }) => value)
  return { balances, accounts, done }
}

function renderField(field, record, fields, isLast, context = {}) {
  const value = record[field.name]
  const date = DATES[field.type]

  if (field.type === "hidden") return html`<input type="hidden" name="${field.name}" value="${value ?? ""}">`

  if (field.type === "photos") {
    return html`
      <div class="field">
        <span>${field.label}</span>
        <input type="hidden" name="${field.name}" value="${(value ?? []).join(" ")}">
        <div class="photos">
          ${(value ?? []).map(photoInForm)}
          <label class="add-photo" aria-label="Add photos">📷<input type="file" accept="image/*" multiple data-add-photos hidden></label>
        </div>
        <small>Backgrounds turn white by themselves. Tap Background to switch a photo back.</small>
      </div>
    `
  }

  if (field.type === "contents") {
    return html`
      <div class="field">
        <span>${field.label}</span>
        <ul class="picks">
          ${context.choices.map(item => html`
            <li><label>
              <input type="checkbox" name="${field.name}" value="${item.id}" ${(value ?? []).includes(item.id) ? html`checked` : ""}>
              <span>${item.name}</span>
              <small>${isSet(item.asking) ? dollars(item.asking) : ""}</small>
            </label></li>`)}
        </ul>
      </div>
    `
  }

  if (field.type === "choice") {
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
        ${field.type === "text" ? html`autocapitalize="${field.capitalize ?? "words"}"` : ""}
        autocomplete="off">
      ${field.hint ? html`<small>${field.hint}</small>` : ""}
    </label>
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
    } else if (field.type === "photos") {
      record[field.name] = raw.split(" ").filter(Boolean)
    } else if (field.type === "contents") {
      record[field.name] = data.getAll(field.name)
      if (record[field.name].length < field.atLeast) return { error: `Pick at least ${field.atLeast} items.` }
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
      if (field.type === "count" && number !== null && (number < 1 || !Number.isInteger(number))) {
        return { error: `${field.label} should be a whole number, like 18.` }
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
