// Text engine for the trip report PDF.
//
// pdf-lib draws one font per call, and no single font covers everything a
// trip can contain, so every string is split into runs: Devanagari (Marathi /
// Hindi) goes to Noto Sans Devanagari, which fontkit shapes (conjuncts, matra
// reordering, reph); everything else goes to Noto Sans. Characters neither
// font can draw (emoji, pictographs) are dropped instead of printing boxes.

const ZWNJ = 0x200c
const ZWJ = 0x200d
const DOTTED_CIRCLE = 0x25cc

const isDevanagari = (cp) =>
  (cp >= 0x0900 && cp <= 0x097f) || (cp >= 0xa8e0 && cp <= 0xa8ff) || (cp >= 0x1cd0 && cp <= 0x1cff)

// Emoji presentation selectors, skin tones, tags: meaningless without the emoji.
const isEmojiModifier = (cp) =>
  cp === 0xfe0e || cp === 0xfe0f || (cp >= 0x1f3fb && cp <= 0x1f3ff) || (cp >= 0xe0020 && cp <= 0xe007f) || cp === 0x20e3

const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter
  ? new Intl.Segmenter('mr', { granularity: 'grapheme' })
  : null

/** Splits text into user-perceived characters; never breaks a Devanagari cluster. */
export const graphemes = (text) => (segmenter
  ? Array.from(segmenter.segment(text), (part) => part.segment)
  : Array.from(text))

/**
 * Creates a text engine over a font set:
 * { latin: { regular, semibold }, deva: { regular, semibold } } of pdf-lib PDFFonts.
 * `has(fontKind, codePoint)` reports glyph coverage (from fontkit).
 */
export const createTextEngine = ({ fonts, has }) => {
  const widthCache = new Map()

  const fontFor = (kind, weight = 'regular') => fonts[kind][weight] || fonts[kind].regular

  /** Normalizes and splits text into [{ kind: 'latin' | 'deva', text }] runs. */
  const runs = (input) => {
    const text = String(input ?? '').normalize('NFC').replace(/[\t\r\n]+/g, ' ')
    const result = []
    let current = null
    const push = (kind, char) => {
      if (current && current.kind === kind) current.text += char
      else {
        current = { kind, text: char }
        result.push(current)
      }
    }

    for (const char of text) {
      const cp = char.codePointAt(0)
      if (isEmojiModifier(cp)) continue
      if (cp === ZWJ || cp === ZWNJ) {
        // Joiners only matter inside Devanagari (e.g. eyelash ra); drop elsewhere.
        if (current?.kind === 'deva') push('deva', char)
        continue
      }
      if (isDevanagari(cp) || cp === DOTTED_CIRCLE) {
        if (has('deva', cp)) push('deva', char)
        continue
      }
      // Neutral characters (spaces, digits, ₹, punctuation) stay inside a
      // Devanagari run when that font can draw them, so shaping is continuous.
      if (current?.kind === 'deva' && /[\s\d₹.,:;!?()'"\-–—/।॥]/u.test(char) && has('deva', cp)) {
        push('deva', char)
        continue
      }
      if (has('latin', cp)) push('latin', char)
      else if (has('deva', cp)) push('deva', char)
      // else: no font can draw it (emoji etc.) — skip it.
    }

    // Collapse the double spaces left behind by dropped characters.
    const cleaned = []
    let lastWasSpace = true
    result.forEach((run) => {
      let out = ''
      for (const char of run.text) {
        const space = char === ' '
        if (space && lastWasSpace) continue
        out += char
        lastWasSpace = space
      }
      if (out) cleaned.push({ kind: run.kind, text: out })
    })
    const last = cleaned.at(-1)
    if (last) {
      last.text = last.text.replace(/\s+$/u, '')
      if (!last.text) cleaned.pop()
    }
    return cleaned
  }

  /** Width of `text` in points at `size`. Cached: reports measure the same strings often. */
  const width = (text, size, weight = 'regular') => {
    const key = `${weight}|${size}|${text}`
    if (widthCache.has(key)) return widthCache.get(key)
    const total = runs(text).reduce((sum, run) => sum + fontFor(run.kind, weight).widthOfTextAtSize(run.text, size), 0)
    widthCache.set(key, total)
    return total
  }

  /** Visible text after cleaning (what will actually be printed). */
  const clean = (text) => runs(text).map((run) => run.text).join('')

  const ELLIPSIS = '…'

  /** Cuts `text` to fit `maxWidth`, ending in an ellipsis, on grapheme boundaries. */
  const truncate = (text, maxWidth, size, weight = 'regular') => {
    const visible = clean(text)
    if (width(visible, size, weight) <= maxWidth) return visible
    const parts = graphemes(visible)
    let low = 0
    let high = parts.length
    while (low < high) {
      const mid = Math.ceil((low + high) / 2)
      if (width(parts.slice(0, mid).join('').trimEnd() + ELLIPSIS, size, weight) <= maxWidth) low = mid
      else high = mid - 1
    }
    return parts.slice(0, low).join('').trimEnd() + ELLIPSIS
  }

  /**
   * Word-wraps text into lines no wider than maxWidth. Words longer than a
   * line are broken between grapheme clusters. With maxLines, the last line
   * ends in an ellipsis rather than being clipped.
   */
  const wrap = (text, maxWidth, size, { weight = 'regular', maxLines = Infinity } = {}) => {
    const visible = clean(text)
    if (!visible) return ['']
    const words = visible.split(' ')
    const lines = []
    let line = ''

    const pushLongWord = (word) => {
      let chunk = ''
      graphemes(word).forEach((part) => {
        if (chunk && width(chunk + part, size, weight) > maxWidth) {
          lines.push(chunk)
          chunk = part
        } else chunk += part
      })
      return chunk
    }

    words.forEach((word) => {
      const candidate = line ? `${line} ${word}` : word
      if (width(candidate, size, weight) <= maxWidth) {
        line = candidate
        return
      }
      if (line) lines.push(line)
      line = width(word, size, weight) > maxWidth ? pushLongWord(word) : word
    })
    if (line) lines.push(line)

    if (lines.length > maxLines) {
      const kept = lines.slice(0, maxLines)
      kept[maxLines - 1] = truncate(`${kept[maxLines - 1]} ${lines[maxLines]}`, maxWidth, size, weight)
      return kept
    }
    return lines
  }

  /** Draws one line at (x, baseline y), switching fonts per run. Returns its width. */
  const draw = (page, text, { x, y, size, weight = 'regular', color }) => {
    let cursor = x
    runs(text).forEach((run) => {
      const font = fontFor(run.kind, weight)
      page.drawText(run.text, { x: cursor, y, size, font, color })
      cursor += font.widthOfTextAtSize(run.text, size)
    })
    return cursor - x
  }

  return { runs, width, wrap, truncate, draw, clean }
}
