// Wires the Ledger to the page. Views are plain functions that return HTML;
// whenever the ledger changes, we re-render the current tab. With a few dozen
// records that's instant, and it means there's no view state to get out of sync.

import { Ledger } from "./ledger.js"
import { buildCalendar } from "./calendar.js"
import { renderPlan, renderWhatIf } from "./plan.js"
import { renderPaychecks } from "./paychecks.js"
import { renderCards } from "./cards.js"
import { renderBudget } from "./budget.js"
import { renderMore } from "./more.js"
import { renderMaintenance } from "./maintenance.js"
import { renderSavingsWhatIf } from "./budget.js"
import { renderForm, readForm } from "./forms.js"
import { parseNumber, typeDate } from "./helpers.js"

const TABS = {
  plan: { title: "Payoff Plan", render: renderPlan },
  paychecks: { title: "Paychecks", render: renderPaychecks },
  cards: { title: "Credit Cards", render: renderCards },
  budget: { title: "Budget", render: renderBudget },
  maintenance: { title: "Maintenance", render: renderMaintenance },
  more: { title: "Settings", render: renderMore }
}

const ledger = new Ledger()
const main = document.querySelector("main")
const title = document.querySelector("header h1")
const dialog = document.querySelector("dialog")

// Screen state that isn't worth saving: which month the Paychecks tab shows,
// and which thing's maintenance log is open.
const view = { monthOffset: 0, assetId: null }

function currentTab() {
  const tab = location.hash.slice(1)
  return TABS[tab] ? tab : "plan"
}

function render() {
  const tab = currentTab()
  title.textContent = TABS[tab].title
  main.innerHTML = TABS[tab].render(ledger, view)
  document.querySelectorAll("nav [data-tab]").forEach(link => link.toggleAttribute("aria-current", link.dataset.tab === tab))
}

function showTab(tab) {
  view.assetId = null
  if (location.hash !== `#${tab}`) history.replaceState(null, "", `#${tab}`)
  render()
  window.scrollTo(0, 0)
}

function openForm(kind, id, defaults = {}) {
  dialog.innerHTML = renderForm(kind, id ? ledger.find(kind, id) : defaults)
  dialog.showModal()
  if (!id) dialog.querySelector("input:not([type=hidden])").focus()
}

const actions = {
  tab: ({ tab }) => showTab(tab),
  new: ({ kind, assetId }) => openForm(kind, null, assetId ? { assetId, date: today() } : {}),
  edit: ({ kind, id }) => openForm(kind, id),
  "close-dialog": () => dialog.close(),
  strategy: ({ strategy }) => ledger.update({ strategy }),

  // A tap-button choice in a form; shows the fields that go with it.
  choose(_, button) {
    const field = button.closest(".field")
    const input = field.querySelector("input[type=hidden]")
    input.value = button.dataset.value
    field.querySelectorAll("[role=radio]").forEach(radio => radio.setAttribute("aria-checked", radio === button))
    button.form.querySelectorAll(`[data-show-when="${input.name}"]`).forEach(dependent => {
      dependent.hidden = !dependent.dataset.showValues.split(" ").includes(input.value)
    })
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

  "set-aside": ({ id, amount }) => ledger.setAsideFor(id, Number(amount)),

  month({ step }) {
    view.monthOffset += Number(step)
    render()
  },

  calendar() {
    share(new File([buildCalendar(ledger)], "payoff-calendar.ics", { type: "text/calendar" }))
  },

  destroy({ kind, id }) {
    const count = kind === "assets" ? ledger.upkeepFor(id).length : 0
    if (!confirm(`Delete "${ledger.find(kind, id).name}"${count ? ` and its ${count} maintenance ${count === 1 ? "entry" : "entries"}` : ""}?`)) return
    ledger.destroy(kind, id)
    dialog.close()
  },

  reset() {
    if (confirm("Erase all your cards, bills, and budget from this phone? This can't be undone.")) ledger.reset()
  },

  export() {
    const name = `payoff-backup-${new Date().toISOString().slice(0, 10)}.json`
    share(new File([ledger.export()], name, { type: "application/json" }))
  }
}

function today() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
}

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
  const { record, error } = readForm(form)

  if (error) {
    form.querySelector(".error")?.remove()
    form.querySelector(".fields").insertAdjacentHTML("beforebegin", `<p class="error"></p>`)
    form.querySelector(".error").textContent = error
    return
  }

  ledger.save(form.dataset.kind, record)
  dialog.close()
})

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
      showTab("plan")
    }
  } catch (error) {
    alert(error instanceof SyntaxError ? "That file couldn't be read." : error.message)
  }
  input.value = ""
}

ledger.addEventListener("change", render)
window.addEventListener("hashchange", render)
render()

// Work offline, and ask iOS not to clear our storage.
navigator.serviceWorker?.register("service-worker.js")
navigator.storage?.persist?.()
