// Wires the Ledger to the page. Views are plain functions that return HTML;
// whenever the ledger changes, we re-render the current tab. With a few dozen
// records that's instant, and it means there's no view state to get out of sync.

import { Ledger } from "./ledger.js"
import { CheckIn } from "./check_in.js"
import { buildCalendar } from "./calendar.js"
import { renderToday } from "./today.js"
import { renderPlan, renderWhatIf } from "./plan.js"
import { renderPaychecks } from "./paychecks.js"
import { renderCards } from "./cards.js"
import { renderBudget, renderSavingsWhatIf } from "./budget.js"
import { renderMore } from "./more.js"
import { renderMaintenance } from "./maintenance.js"
import { renderCloset, paidTo } from "./closet.js"
import { FORMS, renderForm, readForm, photoInForm, renderPaymentForm, renderSaleForm, renderListingForm, renderCheckIn, readCheckIn, renderOfferForm, renderOddsForm } from "./forms.js"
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
import { Photos, PHOTO_BACKUP } from "./photos.js"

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
const photos = new Photos()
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
  photos.show(main)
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
  photos.show(dialog)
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

  // What a race really cost goes in the expense log, paid from what you set aside.
  "race-cost"({ id }) {
    const { race, cost, spent, saved } = ledger.raceFund(id)
    openForm("upkeep", null, { raceId: id, type: "race", name: race.name, date: today(), amount: Math.max(0, cost - spent), paidFrom: saved > 0 ? "savings" : "" })
  },

  // Closet for cash: bundles, what sold, and whether the money has gone to a card.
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

  bundle({ id }) {
    const bundle = id && { ...ledger.find("closet", id), contents: ledger.contents({ id }).map(item => item.id) }
    dialog.innerHTML = renderForm("bundle", bundle, { choices: ledger.bundleChoices(id) })
    photos.show(dialog)
    dialog.showModal()
  },

  listing({ id }) {
    const item = ledger.find("closet", id)
    dialog.innerHTML = renderListingForm(item, { ...ledger.listing(item), photos: ledger.photosOf(item) })
    photos.show(dialog)
    dialog.showModal()
  },

  copy({ words }, button) {
    copy(ledger.listing(ledger.saveListing(readForm(button.form).record))[words], button)
  },

  async "share-listing"(_, button) {
    const item = ledger.saveListing(readForm(button.form).record)
    const { title, description } = ledger.listing(item)
    share(await photosToShare(item), [title, description].filter(Boolean).join("\n\n"))
  },

  "share-photos": async ({ id }) => share(await photosToShare(ledger.find("closet", id))),

  "remove-photo": ({ id }, { form }) => takeOff(id, form),
  "switch-background"({ id }, { form }) {
    form.querySelector(".error")?.remove()
    switchBackground(id)
  },

  async "export-closet"() {
    const covers = [...ledger.inStock, ...ledger.sold].map(item => ledger.coverOf(item)).filter(Boolean)
    const squares = await photos.squares(covers)
    share(new File([buildClosetList(ledger, { squares })], `payoff-closet-${today()}.pdf`, { type: "application/pdf" }))
  },

  // Done adding. Anything still typed in gets added too.
  finish(_, { form }) {
    if (form.elements.name.value.trim()) form.requestSubmit()
    if (!form.querySelector(".error")) dialog.close()
  },

  "check-in"() {
    dialog.innerHTML = renderCheckIn(ledger.all("cards"), ledger.data.accounts, new CheckIn(ledger).steps)
    dialog.showModal()
    dialog.querySelector("input[type=text]").focus()
  },

  "count-charges": ({ id, amount }) => ledger.save("cards", { id, monthlyCharges: Number(amount) }),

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
    if (button.form.dataset.kind === "listing") rewriteListing(button.form)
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
    const name = fileName(thing?.name ?? category ?? "all")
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
    const inside = kind === "closet" && !record.soldOn && ledger.contents(record).length
    const held = kind === "races" && ledger.raceFund(id).held
    if (!confirm(inside ? `Take "${record.name}" apart? Its ${inside} items go back on the list, each on its own.` : `Delete "${record.name}"${count ? ` and its ${count} maintenance ${count === 1 ? "entry" : "entries"}` : ""}?${sent ? ` The payment stays: ${sent}.` : ""}${held ? ` The ${money(held)} you set aside stays in savings.` : ""}`)) return
    ledger.destroy(kind, id)
    dialog.close()
  },

  reset() {
    if (confirm("Erase all your cards, bills, budget, and closet from this phone? This can't be undone.")) ledger.reset()
  },

  async "export-photos"() {
    share(new File([await photos.export(ledger.photoIds)], `payoff-photos-${today()}.json`, { type: "application/json" }))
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

function fileName(text) { return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") }

// On iPhone this opens the share sheet (Save to Files, AirDrop, Mail…).
// Elsewhere it downloads the files and copies the words.
async function share(fileOrFiles, text) {
  const files = [fileOrFiles].flat()
  const together = { ...(files.length && { files }), ...(text && { text }) }

  if (navigator.canShare?.(together)) {
    try { await navigator.share(together) } catch { /* cancelled */ }
  } else {
    files.forEach(download)
    if (text) navigator.clipboard?.writeText(text).catch(() => {})
  }
}

function download(file) {
  const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(file), download: file.name })
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

// The button itself says it worked, because a toast would hide behind the form.
async function copy(text, button) {
  try {
    await navigator.clipboard.writeText(text)
    button.textContent = "Copied ✓"
  } catch {
    button.textContent = "Couldn't copy"
  }
  setTimeout(() => { button.textContent = "Copy" }, 1500)
}

function photosToShare(item) { return photos.files(ledger.photosOf(item), fileName(item.name) || "item") }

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

  if (error) return showError(form, error)

  if (kind === "payment") ledger.markDone({ ...record, refId: record.refId || null })
  else if (kind === "checkin") ledger.checkIn(checkIn)
  else if (kind === "sale") ledger.save("closet", record)
  else if (kind === "bundle") ledger.saveBundle(record)
  else if (kind === "listing") ledger.saveListing(record)
  else ledger.save(kind, record)
  if (FORMS[kind]?.another && !record.id) return nextOne(form, record)
  dialog.close()
})

function showError(form, message) {
  form.querySelector(".error")?.remove()
  form.querySelector(".fields").insertAdjacentHTML("beforebegin", html`<p class="error" role="alert">${message}</p>`)
}

// Clears the form for the next one and keeps the keyboard up.
function nextOne(form, { name }) {
  form.reset()
  form.querySelectorAll(".error, .added, .photo").forEach(leftover => leftover.remove())
  form.elements.photos.value = ""
  form.querySelector(".fields").insertAdjacentHTML("beforebegin", html`<p class="added" role="status">✓ Added ${name}. What's next?</p>`)
  Object.assign(form.querySelector("header .link"), { textContent: "Done" }).dataset.action = "finish"
  form.elements.name.focus()
}

// A photo joins the form right away and gets saved in the background. If it can't
// be, the item goes on without it.
dialog.addEventListener("change", event => {
  if (!event.target.matches("[data-add-photos]")) return
  const { form, files } = event.target
  const button = event.target.closest(".add-photo")

  for (const file of files) {
    const id = crypto.randomUUID()
    form.elements.photos.value = `${form.elements.photos.value} ${id}`.trim()
    keptPhotos.add(id)
    button.insertAdjacentHTML("beforebegin", photoInForm(id))
    photos.add(id, file).then(() => switchBackground(id), error => {
      takeOff(id, form)
      ledger.forgetPhoto(id)
      const message = `Photo not saved. ${error.message}`
      if (form.isConnected && dialog.open) showError(form, message)
      else celebrate(`📷 ${message}`)
    })
  }
  photos.show(form)
  event.target.value = ""
})

// The photo stays usable while its background is worked on, even after you save the
// item. If it can't be done, you keep the photo as you took it.
const switching = new Set()
async function switchBackground(id) {
  if (switching.has(id)) return
  switching.add(id)
  const tile = () => dialog.querySelector(`.photo:has([data-id="${id}"])`)
  tile()?.setAttribute("aria-busy", "true")
  try {
    await photos.switchBackground(id)
    photos.show(main)
    photos.show(dialog)
  } catch {
    const message = "Couldn't clear that background, so your photo stays as you took it. Tap Background to try again. The first time needs internet."
    if (tile()) showError(tile().closest("form"), message)
  }
  switching.delete(id)
  tile()?.removeAttribute("aria-busy")
}

function takeOff(id, form) {
  const input = form.elements.photos
  input.value = input.value.split(" ").filter(photo => photo !== id).join(" ")
  form.querySelector(`.photo:has([data-id="${id}"])`)?.remove()
}

// Once a form closes, photos no item uses go away: ones you took off, ones you
// added and then cancelled, and ones whose item is gone.
let keptPhotos = ledger.photoIds
function sweepPhotos() {
  if (dialog.open) return
  const used = ledger.photoIds
  for (const id of keptPhotos) if (!used.has(id)) photos.destroy(id).catch(() => {})
  keptPhotos = used
}
dialog.addEventListener("close", sweepPhotos)
ledger.addEventListener("change", sweepPhotos)

// A listing's words follow its details as you type them, until you change the
// words yourself. Clearing a box gives it back.
dialog.addEventListener("input", event => {
  const { form, dataset } = event.target
  if (form?.dataset.kind === "listing" && !("written" in dataset)) rewriteListing(form)
})
dialog.addEventListener("change", event => {
  if (event.target.form?.dataset.kind === "listing") rewriteListing(event.target.form)
})

function rewriteListing(form) {
  const { record } = readForm(form)
  const { written } = ledger.listing({ ...ledger.find("closet", record.id), ...record })

  for (const [words, text] of Object.entries(written)) {
    const box = form.elements[words]
    if (["", box.dataset.written].includes(box.value.trim())) box.value = text
    box.dataset.written = text
  }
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

// As you type your balances, what they say went through checks itself off. Whatever
// you tap yourself stays the way you left it.
dialog.addEventListener("input", ({ target }) => {
  if (target.form?.dataset.kind !== "checkin") return
  if (target.name === "done") return target.dataset.yours = "yes"

  const { error, ...typed } = readCheckIn(target.form)
  if (error) return
  const { likely } = new CheckIn(ledger, typed)
  target.form.querySelectorAll("[name=done]:not([data-yours])").forEach(box => { box.checked = likely.includes(box.value) })
})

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
  if (event.key !== "Enter" || !event.target.matches("input[type=text]")) return
  event.preventDefault()
  const inputs = [...dialog.querySelectorAll("input[type=text], textarea")].filter(input => !input.closest("[hidden]"))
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
    const backup = await file.text()
    if (backup.startsWith(PHOTO_BACKUP)) {
      const count = await photos.import(JSON.parse(backup))
      render()
      celebrate(`📷 ${count} ${count === 1 ? "photo" : "photos"} restored`)
    } else if (confirm("Replace everything on this phone with the backup?")) {
      ledger.import(backup)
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
