// Getting things out of the app: files, photos, and words.

import { isoDate } from "./pay_schedule.js"

export function sharePdf(name, contents) { return share([dated(name, "pdf", contents, "application/pdf")]) }
export function shareJson(name, contents) { return share([dated(name, "json", contents, "application/json")]) }
export function shareCalendar(contents) { return share([new File([contents], "payoff-calendar.ics", { type: "text/calendar" })]) }

// On iPhone this opens the share sheet (Save to Files, AirDrop, Mail…).
// Elsewhere it downloads the files and copies the words.
export async function share(files, text) {
  const together = { ...(files.length && { files }), ...(text && { text }) }

  if (navigator.canShare?.(together)) {
    try { await navigator.share(together) } catch { /* cancelled */ }
  } else {
    files.forEach(download)
    if (text) navigator.clipboard?.writeText(text).catch(() => {})
  }
}

// The button itself says it worked, because a toast would hide behind the form.
export async function copy(text, button) {
  try {
    await navigator.clipboard.writeText(text)
    button.textContent = "Copied ✓"
  } catch {
    button.textContent = "Couldn't copy"
  }
  setTimeout(() => { button.textContent = "Copy" }, 1500)
}

// "Denim jacket, size M" → "denim-jacket-size-m".
export function fileName(text) { return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") }

function dated(name, extension, contents, type) {
  return new File([contents], `payoff-${name}-${isoDate(new Date())}.${extension}`, { type })
}

function download(file) {
  const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(file), download: file.name })
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
