// The check-in, on screen: whenever you look at your bank, type the balances that
// changed and leave the rest. check_in.js works out what they mean.

import { amount, sheet, renderFields, pick } from "./forms.js"
import { html, money, parseNumber, shortDate } from "./helpers.js"

const ACCOUNTS = [
  { name: "checking", label: "Checking", ...amount, hint: "Leave blank if you'd rather not track it." },
  { name: "savings", label: "Savings", ...amount }
]

export function renderCheckIn(cards, accounts, steps = []) {
  const fields = renderFields(
    [...ACCOUNTS, ...cards.map(({ id, name }) => ({ name: `card:${id}`, label: name, ...amount, required: true }))],
    { ...accounts, ...Object.fromEntries(cards.map(({ id, balance }) => [`card:${id}`, balance])) }
  )

  return sheet("checkin", { title: "Check-in" }, html`
    <p class="note">Type the ones that changed, from your banking app. The more you type, the better Payoff can tell what you spent from what you paid.</p>

    <div class="fields">
      <h3>Bank accounts</h3>
      ${fields.slice(0, ACCOUNTS.length)}
      ${cards.length ? html`<h3>Credit cards</h3>` : ""}
      ${fields.slice(ACCOUNTS.length)}
      ${steps.length ? html`
        <div class="field">
          <span>Already gone through?</span>
          <ul class="picks">${steps.map(stepToConfirm)}</ul>
          <small>Payoff checks these off when your balances say so. Tap any it got wrong.</small>
        </div>` : ""}
    </div>
  `)
}

function stepToConfirm(step) {
  const when = html`<small>${step.type === "paycheck" ? "Landed" : "Due"} ${shortDate(step.due)}</small>`
  return pick({ name: "done", value: step.key }, html`${step.name}${when}`, money(step.owed || step.amount))
}

export function readCheckIn(form) {
  const record = { balances: {}, accounts: {} }

  for (const input of form.querySelectorAll("input[type=text]")) {
    const [name, cardId] = input.name.split(":")
    const label = input.closest(".field").querySelector("span").textContent
    const number = parseNumber(input.value)
    if (input.value.trim() && number === null) return { error: `${label} should be a number.` }

    if (!cardId) record.accounts[name] = number
    else if (number === null) return { error: `${label}'s balance is required.` }
    else if (number < 0) return { error: `${label}'s balance can't be negative.` }
    else record.balances[cardId] = number
  }

  record.done = [...form.querySelectorAll("[name=done]:checked")].map(({ value }) => value)
  return { record }
}
