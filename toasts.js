// Short messages that fade away on their own, one at a time.

const waiting = []

export function toast(message) {
  waiting.push(message)
  if (waiting.length === 1) showNext()
}

function showNext() {
  if (!waiting.length) return
  const bubble = Object.assign(document.createElement("div"), { className: "toast", textContent: waiting[0], role: "status" })
  document.body.append(bubble)
  setTimeout(() => {
    bubble.remove()
    waiting.shift()
    showNext()
  }, 3200)
}
