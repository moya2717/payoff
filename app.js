// Wires the Ledger to the page. Views are plain functions that return HTML;
// whenever the ledger changes, we re-render the current tab. With a few dozen
// records that's instant, and it means there's no view state to get out of sync.

import { Ledger } from "./ledger.js"
import { buildCalendar } from "./calendar.js"
import { renderToday } from "./today.js"
import { renderPlan, renderWhatIf } from "./plan.js"
import { renderPaychecks } from "./paychecks.js"
import { renderCards } from "./cards.js"
import { renderBudget, renderSavingsWhatIf } from "./budget.js"
import { renderMore } from "./more.js"
import { renderMaintenance } from "./maintenance.js"
import { renderCloset, paidTo } from "./closet.js"
import { FORMS, renderForm, readForm, renderPaymentForm, renderSaleForm, renderCheckIn, readCheckIn, renderOfferForm, renderOddsForm } from "./forms.js"
import { renderRateOffer, waitingForOffer } from "./lower_rate.js"
import { renderOdds, playingFutures } from "./odds.js"
import { guessSetbacks } from "./odds_engine.js"
import { html, parseNumber, typeDate, money } from "./helpers.js"
import { renderRecap } from "./trophies.js"
import { buildExpenseReport } from "./expense_report.js"
import { buildBudgetReport } from "./budget_report.js"
import { buildClosetList } from "./closet_list.js"
import { monthKey } from "./wins.js"
import { isoDate } from "./pay_schedule.js"

// A screen that opens from a tab, rather than the tab bar, keeps that tab lit.
const TABS = {
  today: { title: "Today", render: renderToday },
  paychecks: { title: "Paychecks", render: renderPaychecks, under: "today" },
  plan: { title: "Payoff Plan", render: renderPlan },
  cards: { title: "Credit Cards", render: renderCards },
  budget: { title: "Budget", render: renderBudget },
  stuff: { title: "Stuff", render: renderMaintenance },
  closet: { title: "Closet for Cash", render: renderCloset, under: "stuff" },
  more: { title: "Settings", render: renderMore }
}

const ledger = new Ledger()
const main = document.querySelector("main")
const title = document.querySelector("header h1")
const dialog = document.querySelector("dialog")

// Screen state that isn't worth saving: which month the Paychecks screen shows,
// and which thing's maintenance log is open.
const view = { monthOffset: 0, assetId: null, category: null }

function currentTab() {
  const tab = location.hash.slice(1)
  return TABS[tab] ? tab : "today"
}

function render() {
  const name = currentTab()
  const tab = TABS[name]
  title.textContent = tab.title
  main.innerHTML = tab.render(ledger, view)
  document.querySelectorAll("nav [data-tab]").forEach(link => link.toggleAttribute("aria-current", link.dataset.tab === (tab.under ?? name)))
}

function showTab(tab) {
  view.assetId = null
  if (location.hash !== `#${tab}`) history.replaceState(null, "", `#${tab}`)
  render()
  window.scrollTo(0, 0)
}

function openForm(kind, id, defaults = {}) {
  dialog.innerHTML = renderForm(kind, id ? ledger.find(kind, id) : defaults, { accounts: ledger.accountOptions })
  dialog.showModal()
  if (!id) dialog.querySelector("input:not([type=hidden])").focus()
}

const actions = {
  tab: ({ tab }) => showTab(tab),
  new: ({ kind, assetId, category }) => openForm(kind, null, assetId ? { assetId, date: today() } : category ? { category } : {}),
  edit: ({ kind, id }) => openForm(kind, id),
  "close-dialog": () => dialog.close(),

  // Checking things off a paycheck.
  "toggle-paid"(data) {
    const step = stepFrom(data)
    if (ledger.payment(step.key)) ledger.undo(step.key)
    else ledger.markDone({ ...step, on: step.type === "paycheck" ? earlier(step.check, today()) : today() })
  },

  pay(data) {
    const step = stepFrom(data)
    dialog.innerHTML = renderPaymentForm({ ...step, payment: ledger.payment(step.key) }, { tracksChecking: ledger.tracks("checking"), today: today() })
    dialog.showModal()
  },

  "undo-payment"({ key }) {
    ledger.undo(key)
    dialog.close()
  },

  recap({ month = monthKey(new Date()) }) {
    dialog.innerHTML = renderRecap(ledger.recap(month), { isCurrent: month === monthKey(new Date()) })
    dialog.showModal()
    if (month === ledger.recapReady?.month) ledger.update({ recapSeen: month })
  },

  // Closet for cash: what sold, and whether the money has gone to a card.
  sell({ id }) {
    const item = ledger.find("closet", id)
    dialog.innerHTML = renderSaleForm(item, { paidTo: paidTo(ledger, item), today: today() })
    dialog.showModal()
  },

  "toggle-sent"({ id }) {
    if (ledger.unsent(ledger.find("closet", id)) > 0) ledger.sendSale(id)
    else ledger.unsendSale(id)
  },

  restock({ id }) {
    const item = ledger.find("closet", id)
    const sent = paidTo(ledger, item)
    if (sent && !confirm(`Put "${item.name}" back in stock? This also takes back the payment: ${sent}.`)) return
    ledger.restock(id)
    dialog.close()
  },

  "export-closet"() {
    share(new File([buildClosetList(ledger)], `payoff-closet-${today()}.pdf`, { type: "application/pdf" }))
  },

  // Done adding. Anything still typed in gets added too.
  finish(_, { form }) {
    if (form.elements.name.value.trim()) form.requestSubmit()
    if (!form.querySelector(".error")) dialog.close()
  },

  "check-in"() {
    dialog.innerHTML = renderCheckIn(ledger.all("cards"), ledger.data.accounts)
    dialog.showModal()
  },

  offer() {
    dialog.innerHTML = renderOfferForm(ledger.plan().cards)
    dialog.showModal()
  },

  odds() {
    dialog.innerHTML = renderOddsForm(playingFutures, { typed: ledger.data.setbacks, guesses: guessSetbacks(ledger) })
    dialog.showModal()
    answerOdds()
  },

  strategy: ({ strategy }) => ledger.update({ strategy }),

  // A tap-button choice in a form; shows the fields that go with it.
  choose(_, button) {
    const field = button.closest(".field")
    const input = field.querySelector("input[type=hidden]")
    // An optional choice can be tapped again to clear it.
    const clearing = button.closest("[data-optional]") && input.value === button.dataset.value
    input.value = clearing ? "" : button.dataset.value
    field.querySelectorAll("[role=radio]").forEach(radio => radio.setAttribute("aria-checked", !clearing && radio === button))
    button.form.querySelectorAll(`[data-show-when="${input.name}"]`).forEach(dependent => {
      dependent.hidden = !dependent.dataset.showValues.split(" ").includes(input.value)
    })
    if (button.form.dataset.kind === "offer") answerOffer(button.form)
  },

  asset({ id }) {
    view.assetId = id
    render()
    window.scrollTo(0, 0)
  },

  assets() {
    view.assetId = null
    render()
  },

  category({ category }) {
    view.category = category || null
    render()
  },

  // Tapping a chart's column shows its numbers underneath.
  "chart-detail"({ detail }, target) {
    target.closest("figure").querySelector(".chart-detail").textContent = detail
  },

  "export-expenses"({ category, assetId }) {
    const thing = assetId && ledger.find("assets", assetId)
    const name = (thing?.name ?? category ?? "all").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
    const pdf = buildExpenseReport(ledger, { category: category || null, assetId: assetId || null })
    share(new File([pdf], `payoff-expenses-${name}-${today()}.pdf`, { type: "application/pdf" }))
  },

  "export-budget"() {
    share(new File([buildBudgetReport(ledger)], `payoff-budget-report-${today()}.pdf`, { type: "application/pdf" }))
  },

  "set-aside": ({ id, amount }) => ledger.setAsideFor(id, Number(amount)),

  month({ step }) {
    view.monthOffset += Number(step)
    render()
  },

  calendar() {
    share(new File([buildCalendar(ledger)], "payoff-calendar.ics", { type: "text/calendar" }))
  },

  destroy({ kind, id }) {
    const record = ledger.find(kind, id)
    const count = kind === "assets" ? ledger.upkeepFor(id).length : 0
    const sent = kind === "closet" && paidTo(ledger, record)
    if (!confirm(`Delete "${record.name}"${count ? ` and its ${count} maintenance ${count === 1 ? "entry" : "entries"}` : ""}?${sent ? ` The payment stays: ${sent}.` : ""}`)) return
    ledger.destroy(kind, id)
    dialog.close()
  },

  reset() {
    if (confirm("Erase all your cards, bills, and budget from this phone? This can't be undone.")) ledger.reset()
  },

  export() {
    const name = `payoff-backup-${today()}.json`
    share(new File([ledger.export()], name, { type: "application/json" }))
  }
}

function stepFrom({ key, type, ref, name, amount, check }) {
  return { key, type, refId: ref || null, name, amount: Number(amount), check }
}

function earlier(a, b) { return a < b ? a : b }

function today() { return isoDate(new Date()) }

// On iPhone this opens the share sheet (Save to Files, AirDrop, Mail…).
// Elsewhere it downloads the file.
async function share(file) {
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }) } catch { /* cancelled */ }
  } else {
    const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(file), download: file.name })
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
}

document.addEventListener("click", event => {
  const target = event.target.closest("[data-action]")
  if (!target || target.type === "file") return
  event.preventDefault()
  actions[target.dataset.action]?.(target.dataset, target)
})

dialog.addEventListener("submit", event => {
  event.preventDefault()
  const form = event.target
  const { kind } = form.dataset
  if (kind === "offer") return showAnswer(form)
  if (kind === "odds") return runAgain(form)

  const { record, error, ...checkIn } = kind === "checkin" ? readCheckIn(form) : readForm(form)

  if (error) {
    form.querySelector(".error")?.remove()
    form.querySelector(".fields").insertAdjacentHTML("beforebegin", `<p class="error"></p>`)
    form.querySelector(".error").textContent = error
    return
  }

  if (kind === "payment") ledger.markDone({ ...record, refId: record.refId || null })
  else if (kind === "checkin") ledger.checkIn(checkIn)
  else if (kind === "sale") ledger.save("closet", record)
  else ledger.save(kind, record)
  if (FORMS[kind]?.another && !record.id) return nextOne(form, record)
  dialog.close()
})

// Clears the form for the next one and keeps the keyboard up.
function nextOne(form, { name }) {
  form.reset()
  form.querySelectorAll(".error, .added").forEach(message => message.remove())
  form.querySelector(".fields").insertAdjacentHTML("beforebegin", html`<p class="added" role="status">✓ Added ${name}. What's next?</p>`)
  Object.assign(form.querySelector("header .link"), { textContent: "Done" }).dataset.action = "finish"
  form.elements.name.focus()
}

main.addEventListener("change", event => {
  if (event.target.dataset.setting) saveSetting(event.target)
  if (event.target.dataset.action === "import") restore(event.target)
})

// The what-if slider and its typed box stay in step, and the answer updates
// live without redrawing the page.
main.addEventListener("input", event => {
  const slider = main.querySelector("[data-whatif]")
  const box = main.querySelector("[data-whatif-input]")
  if (event.target !== slider && event.target !== box) return

  const extra = Math.max(0, event.target === slider ? Number(slider.value) : parseNumber(box.value) ?? 0)
  if (event.target === slider) box.value = extra || ""
  else slider.value = Math.min(extra, 1000)

  main.querySelector("[data-whatif-result]").innerHTML = renderWhatIf(ledger, ledger.plan(), extra)
})

// "What if I only saved…" answers as you type.
main.addEventListener("input", event => {
  if (!event.target.matches("[data-savings-whatif]")) return
  main.querySelector("[data-savings-result]").innerHTML = renderSavingsWhatIf(ledger, parseNumber(event.target.value))
})

// "Would a lower rate help?" answers as you type, too. Nothing gets saved.
dialog.addEventListener("input", event => {
  if (event.target.form?.dataset.kind === "offer") answerOffer(event.target.form)
})

function answerOffer(form, ifIncomplete = () => waitingForOffer) {
  const { record, error } = readForm(form)
  form.querySelector("[data-offer-result]").innerHTML = error ? ifIncomplete(error) : renderRateOffer(ledger, record)
}

// Tapping Check puts the keyboard away and brings the answer into view.
function showAnswer(form) {
  answerOffer(form, error => html`<p class="error">${error}</p>`)
  document.activeElement.blur()
  form.querySelector("[data-offer-result]").scrollIntoView({ behavior: "smooth", block: "start" })
}

// A thousand futures take a moment, so the sheet opens (or scrolls up) first.
function answerOdds() {
  const result = dialog.querySelector("[data-odds-result]")
  result.innerHTML = playingFutures
  setTimeout(() => { result.innerHTML = renderOdds(ledger) }, 50)
}

// Keeps the setbacks you typed, then plays it all again with them.
function runAgain(form) {
  const { record, error } = readForm(form)
  document.activeElement.blur()
  dialog.scrollTo({ top: 0, behavior: "smooth" })
  if (error) return form.querySelector("[data-odds-result]").innerHTML = html`<p class="error">${error}</p>`

  const { id, ...setbacks } = record
  ledger.update({ setbacks })
  answerOdds()
}

// Dates are typed as digits; slashes appear as you go.
document.addEventListener("input", event => {
  const { format } = event.target.dataset
  if (format) event.target.value = typeDate(event.target.value, { withDay: format !== "month" })
})

// Tapping into a number you've already entered selects it, so typing replaces it.
document.addEventListener("focusin", event => {
  const input = event.target
  if (input.matches("input[inputmode]") && input.value) setTimeout(() => input.select(), 0)
})

// Return moves to the next field; on the last one it saves.
dialog.addEventListener("keydown", event => {
  if (event.key !== "Enter" || !event.target.matches("input")) return
  event.preventDefault()
  const inputs = [...dialog.querySelectorAll("input:not([type=hidden])")].filter(input => !input.closest("[hidden]"))
  const next = inputs[inputs.indexOf(event.target) + 1]
  next ? next.focus() : dialog.querySelector("form").requestSubmit()
})

// Settings save when you finish editing. Blank means "use the default".
function saveSetting(input) {
  const { setting, type } = input.dataset
  const value = type === "number" || setting === "debtPayment" ? parseNumber(input.value) : input.value
  ledger.update({ [setting]: value })
}

async function restore(input) {
  const [file] = input.files
  if (!file) return

  try {
    if (confirm("Replace everything on this phone with the backup?")) {
      ledger.import(await file.text())
      showTab("today")
    }
  } catch (error) {
    alert(error instanceof SyntaxError ? "That file couldn't be read." : error.message)
  }
  input.value = ""
}

ledger.addEventListener("change", render)
ledger.addEventListener("paidoff", ({ detail: card }) => celebrate(`⚔️ Boss defeated: ${card.name}! 🎉`))
ledger.addEventListener("badges", ({ detail: badges }) => {
  celebrate(badges.length === 1 ? `🏅 New badge: ${badges[0].emoji} ${badges[0].name}` : `🏅 ${badges.length} new badges! See them on the Cards tab`)
})

// Every card payment says what it bought you.
ledger.addEventListener("impact", ({ detail: { impact } }) => {
  const days = Math.round(impact.days)
  const interest = impact.interest >= 1 ? `${money(impact.interest, { whole: true })} less interest` : ""
  if (days >= 1) celebrate(`⏩ ${days} ${days === 1 ? "day" : "days"} closer to debt-free${interest ? ` · ${interest}` : ""}`)
  else if (interest) celebrate(`💸 ${interest}`)
  else celebrate("✓ Every dollar counts")
})

// Short messages that fade away on their own, one at a time.
const toasts = []
function celebrate(message) {
  toasts.push(message)
  if (toasts.length === 1) showNextToast()
}

function showNextToast() {
  if (!toasts.length) return
  const toast = Object.assign(document.createElement("div"), { className: "toast", textContent: toasts[0], role: "status" })
  document.body.append(toast)
  setTimeout(() => {
    toast.remove()
    toasts.shift()
    showNextToast()
  }, 3200)
}

window.addEventListener("hashchange", render)

// Always open on Today, even from a Home Screen icon saved when Plan came first.
showTab("today")

// Left open overnight, Today should still mean today.
let shownOn = today()
document.addEventListener("visibilitychange", () => {
  if (document.hidden || shownOn === today()) return
  shownOn = today()
  render()
})

// Work offline, and ask iOS not to clear our storage.
navigator.serviceWorker?.register("service-worker.js")
navigator.storage?.persist?.()
