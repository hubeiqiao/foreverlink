export const MAX_FILE_BYTES = 16 * 1024 * 1024
const MAX_DEPTH = 80
const MAX_FIELDS = 500_000
const numberLiteral = /[+-]?(?:0[xX][\da-fA-F]+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)/y
const identifier = /[A-Za-z_]\w*/y
const whitespace = /\s*/y
const longOpen = /\[(=*)\[/y
const escapedByte = /(?:\d{1,3}|x[\da-fA-F]{2})/y
const unicodeEscape = /u\{([\da-fA-F]{1,6})\}/y
const escapes = new Map(Object.entries({
  a: '\x07', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '\\': '\\', '"': '"', "'": "'",
}))
const utf8 = new TextDecoder()

// SavedVariables are assignments of literals. Maps retain Lua's numeric and string keys separately.
export function parseLuaLiteral(source) {
  if (source.length > MAX_FILE_BYTES ||
      (source.length > MAX_FILE_BYTES / 3 && new TextEncoder().encode(source).length > MAX_FILE_BYTES)) {
    throw new Error('This file is over the 16 MB limit.')
  }
  let offset = 0
  let fieldsRead = 0

  function match(pattern) {
    pattern.lastIndex = offset
    const token = pattern.exec(source)
    if (token) offset = pattern.lastIndex
    return token
  }

  function fail(message) {
    let line = 1
    for (let index = source.indexOf('\n'); index >= 0 && index < offset; index = source.indexOf('\n', index + 1)) line++
    throw new Error(`${message} (line ${line}).`)
  }

  function longString(open) {
    const close = ']' + open[1] + ']'
    const end = source.indexOf(close, offset)
    if (end < 0) fail('Unfinished long string or comment')
    const start = offset
    offset = end + close.length
    return source.slice(start, end).replace(/^(?:\r\n|\n\r|\r|\n)/, '')
      .replace(/\r\n|\n\r|\r/g, '\n')
  }

  function skip() {
    match(whitespace)
    while (source.startsWith('--', offset)) {
      offset += 2
      const open = match(longOpen)
      if (open) longString(open)
      else {
        const end = source.indexOf('\n', offset)
        offset = end < 0 ? source.length : end + 1
      }
      match(whitespace)
    }
  }

  function expect(char) {
    if (source[offset] !== char) fail(`Expected '${char}'`)
    offset++
  }

  function quoted(quote) {
    offset++
    let start = offset
    const parts = []
    while (offset < source.length) {
      const char = source[offset++]
      if (char === quote) return parts.join('') + source.slice(start, offset - 1)
      if (char === '\n' || char === '\r') fail('Unfinished quoted string')
      if (char !== '\\') continue

      parts.push(source.slice(start, offset - 1))
      const byte = match(escapedByte)
      if (byte) {
        const bytes = []
        let token = byte
        while (token) {
          const text = token[0]
          const value = text[0] === 'x' ? Number.parseInt(text.slice(1), 16) : Number(text)
          if (value > 255) fail('Invalid byte escape')
          bytes.push(value)
          if (source[offset] !== '\\') break
          offset++
          token = match(escapedByte)
          if (!token) offset--
        }
        parts.push(utf8.decode(Uint8Array.from(bytes)))
      } else {
        const unicode = match(unicodeEscape)
        if (unicode) {
          const codePoint = Number.parseInt(unicode[1], 16)
          if (codePoint > 0x10ffff) fail('Invalid Unicode escape')
          parts.push(String.fromCodePoint(codePoint))
        } else {
          const escaped = source[offset++]
          if (escaped === 'z') match(whitespace)
          else if (escaped === '\n' || escaped === '\r') {
            if (source[offset] === (escaped === '\n' ? '\r' : '\n')) offset++
            parts.push('\n')
          } else if (escapes.has(escaped)) parts.push(escapes.get(escaped))
          else fail('Unsupported string escape')
        }
      }
      start = offset
    }
    fail('Unfinished quoted string')
  }

  function value(depth) {
    if (++fieldsRead > MAX_FIELDS) fail('Saved table contains too many values')
    const char = source[offset]
    if (char === '{') return table(depth + 1)
    if (char === '"' || char === "'") return quoted(char)
    const open = match(longOpen)
    if (open) return longString(open)
    const numeric = match(numberLiteral)
    if (numeric) {
      const text = numeric[0]
      const result = /^[-+]0x/i.test(text) ? Number(text.slice(1)) * (text[0] === '-' ? -1 : 1) : Number(text)
      if (!Number.isFinite(result)) fail('Number is out of range')
      return result
    }
    const word = match(identifier)?.[0]
    if (word === 'true') return true
    if (word === 'false') return false
    if (word === 'nil') return null
    fail('Expected a Lua literal')
  }

  function table(depth) {
    if (depth > MAX_DEPTH) fail('Saved table is nested too deeply')
    expect('{')
    skip()
    const fields = new Map()
    let index = 1
    while (source[offset] !== '}') {
      let key
      const start = offset
      if (source[offset] === '[' && !match(longOpen)) {
        offset++
        skip()
        key = value(depth)
        if (key === null || typeof key === 'object') fail('Unsupported table key')
        skip()
        expect(']')
      } else {
        offset = start
        const word = match(identifier)?.[0]
        skip()
        if (word && source[offset] === '=' && !['nil', 'true', 'false'].includes(word)) key = word
      }
      if (key === undefined) {
        offset = start
        key = index++
      } else {
        skip()
        expect('=')
        skip()
      }
      fields.set(key, value(depth))
      skip()
      if (source[offset] === '}') break
      if (source[offset] !== ',' && source[offset] !== ';') fail('Expected a table separator')
      offset++
      skip()
    }
    expect('}')
    return fields
  }

  const globals = new Map()
  skip()
  while (offset < source.length) {
    const name = match(identifier)?.[0]
    if (!name || ['nil', 'true', 'false', 'local', 'return'].includes(name)) fail('Expected a SavedVariables assignment')
    skip()
    expect('=')
    skip()
    globals.set(name, value(0))
    skip()
    if (source[offset] === ';') {
      offset++
      skip()
    }
  }
  return globals
}
