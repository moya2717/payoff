// A tiny PDF writer: text in Helvetica, filled rectangles, lines, and square photos. Enough
// for a clean report, with nothing to download. Coordinates are in points
// (1/72 inch) measured from the top-left, like the screen.
//
// PDF's built-in fonts can't draw emoji, so anything outside the Windows
// Latin character set is left out of the text.

const HELVETICA = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584]
const HELVETICA_BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584]

// Characters outside plain ASCII that Windows Latin (WinAnsi) can still draw.
const WIN_ANSI = { "€": 0x80, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "™": 0x99 }
const WIDE = { 0x85: 1000, 0x91: 222, 0x92: 222, 0x93: 333, 0x94: 333, 0x95: 350, 0x96: 556, 0x97: 1000, 0xb7: 278 }

export class PdfDocument {
  constructor({ width = 612, height = 792, title = "" } = {}) {
    this.width = width
    this.height = height
    this.title = title
    this.pages = []
    this.images = []
    this.addPage()
  }

  addPage() {
    this.ops = []
    this.pages.push(this.ops)
    return this
  }

  text(string, x, y, { size = 10, bold = false, color = "#000000", align = "left" } = {}) {
    const codes = encode(string)
    if (codes.length === 0) return this
    const width = measure(codes, size, bold)
    const left = align === "right" ? x - width : align === "center" ? x - width / 2 : x
    this.ops.push(`BT /${bold ? "F2" : "F1"} ${n(size)} Tf ${rgb(color)} rg ${n(left)} ${n(this.height - y)} Td (${escape(codes)}) Tj ET`)
    return this
  }

  textWidth(string, size = 10, bold = false) { return measure(encode(string), size, bold) }

  // Splits text into lines no wider than `width`.
  wrap(string, width, size = 10, bold = false) {
    const lines = []
    let line = ""
    for (const word of String(string ?? "").split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word
      if (line && this.textWidth(next, size, bold) > width) {
        lines.push(line)
        line = word
      } else {
        line = next
      }
    }
    if (line) lines.push(line)
    return lines
  }

  rect(x, y, width, height, color) {
    this.ops.push(`${rgb(color)} rg ${n(x)} ${n(this.height - y - height)} ${n(width)} ${n(height)} re f`)
    return this
  }

  line(x1, y1, x2, y2, { color = "#000000", width = 0.5 } = {}) {
    this.ops.push(`${rgb(color)} RG ${n(width)} w ${n(x1)} ${n(this.height - y1)} m ${n(x2)} ${n(this.height - y2)} l S`)
    return this
  }

  circle(x, y, radius, color) {
    const k = radius * 0.5523
    const cy = this.height - y
    this.ops.push(`${rgb(color)} rg ${n(x + radius)} ${n(cy)} m ${n(x + radius)} ${n(cy + k)} ${n(x + k)} ${n(cy + radius)} ${n(x)} ${n(cy + radius)} c ${n(x - k)} ${n(cy + radius)} ${n(x - radius)} ${n(cy + k)} ${n(x - radius)} ${n(cy)} c ${n(x - radius)} ${n(cy - k)} ${n(x - k)} ${n(cy - radius)} ${n(x)} ${n(cy - radius)} c ${n(x + k)} ${n(cy - radius)} ${n(x + radius)} ${n(cy - k)} ${n(x + radius)} ${n(cy)} c f`)
    return this
  }

  // A square JPEG, given as bytes. pixels is how many it is on each side.
  jpeg(bytes, x, y, width, height, { pixels }) {
    this.images.push({ hex: Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join(""), pixels })
    this.ops.push(`q ${n(width)} 0 0 ${n(height)} ${n(x)} ${n(this.height - y - height)} cm /P${this.images.length} Do Q`)
    return this
  }

  // The finished file, as a string of plain ASCII (so its length is its size in bytes).
  output() {
    const objects = []
    const add = body => objects.push(body) // object number = index + 1

    add("<< /Type /Catalog /Pages 2 0 R >>")
    add(null) // the page tree, filled in once page numbers are known
    add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")
    add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>")
    add(`<< /Title (${escape(encode(this.title))}) /Producer (Payoff) >>`)

    const photos = this.images.map(({ hex, pixels }, i) => {
      add(`<< /Type /XObject /Subtype /Image /Width ${pixels} /Height ${pixels} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode] /Length ${hex.length + 1} >>\nstream\n${hex}>\nendstream`)
      return `/P${i + 1} ${objects.length} 0 R`
    })

    const kids = this.pages.map(ops => {
      const stream = ops.join("\n")
      add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`)
      add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.width} ${this.height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << ${photos.join(" ")} >> >> /Contents ${objects.length} 0 R >>`)
      return `${objects.length} 0 R`
    })
    objects[1] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${kids.length} >>`

    let file = "%PDF-1.4\n"
    const offsets = objects.map((body, i) => {
      const offset = file.length
      file += `${i + 1} 0 obj\n${body}\nendobj\n`
      return offset
    })
    const xref = file.length
    file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`
    file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`
    return file
  }
}

// Text → WinAnsi character codes, dropping what the font can't draw.
function encode(string) {
  const codes = []
  for (const char of String(string ?? "").normalize("NFC")) {
    const code = char.codePointAt(0)
    if (code >= 32 && code <= 126) codes.push(code)
    else if (code >= 0xa0 && code <= 0xff) codes.push(code)
    else if (WIN_ANSI[char]) codes.push(WIN_ANSI[char])
  }
  // Emoji leave stray spaces behind; tidy them up.
  while (codes[0] === 32) codes.shift()
  while (codes.at(-1) === 32) codes.pop()
  return codes.filter((code, i) => !(code === 32 && codes[i - 1] === 32))
}

function measure(codes, size, bold) {
  const widths = bold ? HELVETICA_BOLD : HELVETICA
  return codes.reduce((sum, code) => sum + (code <= 126 ? widths[code - 32] : WIDE[code] ?? 556), 0) * size / 1000
}

function escape(codes) {
  return codes.map(code => {
    if (code === 40 || code === 41 || code === 92) return `\\${String.fromCharCode(code)}`
    if (code > 126) return `\\${code.toString(8).padStart(3, "0")}`
    return String.fromCharCode(code)
  }).join("")
}

function rgb(hex) {
  const value = parseInt(hex.slice(1), 16)
  return [value >> 16, (value >> 8) & 255, value & 255].map(channel => n(channel / 255)).join(" ")
}

function n(number) { return String(Math.round(number * 100) / 100) }
