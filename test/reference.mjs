// Independent reference implementation, written directly from the RFC 8259
// grammar. It never calls JSON.parse, so the fuzz harness compares two
// genuinely separate judges of "is this line a JSON object?".
//
// isJsonObjectLine(text): true iff the whole string is one JSON value
// (surrounded only by JSON white space: space, tab, CR, LF) and that value
// is an object.

export function isJsonObjectLine(s) {
  let i = 0;
  const n = s.length;

  function skipWs() {
    while (i < n) {
      const c = s.charCodeAt(i);
      if (c === 0x20 || c === 0x09 || c === 0x0d || c === 0x0a) i++;
      else break;
    }
  }

  function parseString() {
    // s[i] === '"'
    i++;
    while (i < n) {
      const c = s.charCodeAt(i);
      if (c === 0x22) {
        i++;
        return true;
      }
      if (c === 0x5c) {
        // backslash escape: only " \ / b f n r t and uXXXX are named by the RFC
        i++;
        if (i >= n) return false;
        const e = s[i];
        if (e === 'u') {
          if (i + 4 >= n) return false;
          for (let k = 1; k <= 4; k++) {
            const h = s.charCodeAt(i + k);
            const hex =
              (h >= 0x30 && h <= 0x39) ||
              (h >= 0x41 && h <= 0x46) ||
              (h >= 0x61 && h <= 0x66);
            if (!hex) return false;
          }
          i += 5;
        } else if ('"\\/bfnrt'.includes(e)) {
          i++;
        } else {
          return false;
        }
      } else if (c < 0x20) {
        return false; // raw control character in a string
      } else {
        i++;
      }
    }
    return false; // unterminated
  }

  function parseNumber() {
    if (s[i] === '-') i++;
    if (i >= n) return false;
    if (s[i] === '0') {
      i++;
    } else if (s[i] >= '1' && s[i] <= '9') {
      while (i < n && s[i] >= '0' && s[i] <= '9') i++;
    } else {
      return false;
    }
    if (s[i] === '.') {
      i++;
      if (!(s[i] >= '0' && s[i] <= '9')) return false;
      while (i < n && s[i] >= '0' && s[i] <= '9') i++;
    }
    if (s[i] === 'e' || s[i] === 'E') {
      i++;
      if (s[i] === '+' || s[i] === '-') i++;
      if (!(s[i] >= '0' && s[i] <= '9')) return false;
      while (i < n && s[i] >= '0' && s[i] <= '9') i++;
    }
    return true;
  }

  function parseLiteral(word) {
    if (s.startsWith(word, i)) {
      i += word.length;
      return true;
    }
    return false;
  }

  function parseValue() {
    if (i >= n) return false;
    const c = s[i];
    if (c === '{') return parseObject();
    if (c === '[') return parseArray();
    if (c === '"') return parseString();
    if (c === 't') return parseLiteral('true');
    if (c === 'f') return parseLiteral('false');
    if (c === 'n') return parseLiteral('null');
    return parseNumber();
  }

  function parseObject() {
    i++; // '{'
    skipWs();
    if (s[i] === '}') {
      i++;
      return true;
    }
    for (;;) {
      skipWs();
      if (s[i] !== '"') return false;
      if (!parseString()) return false;
      skipWs();
      if (s[i] !== ':') return false;
      i++;
      skipWs();
      if (!parseValue()) return false;
      skipWs();
      if (s[i] === ',') {
        i++;
        continue;
      }
      if (s[i] === '}') {
        i++;
        return true;
      }
      return false;
    }
  }

  function parseArray() {
    i++; // '['
    skipWs();
    if (s[i] === ']') {
      i++;
      return true;
    }
    for (;;) {
      skipWs();
      if (!parseValue()) return false;
      skipWs();
      if (s[i] === ',') {
        i++;
        continue;
      }
      if (s[i] === ']') {
        i++;
        return true;
      }
      return false;
    }
  }

  skipWs();
  if (s[i] !== '{') return false;
  if (!parseObject()) return false;
  skipWs();
  return i === n;
}

// Reference filter over a whole file Buffer: split at LF bytes only, keep a
// line (original bytes + LF) iff the reference judge accepts it.
export function referenceFilter(data) {
  const out = [];
  const n = data.length;
  let start = 0;
  while (start < n) {
    let end = data.indexOf(0x0a, start);
    if (end === -1) end = n;
    const text = data.toString('utf8', start, end);
    if (isJsonObjectLine(text)) {
      out.push(data.subarray(start, end), Buffer.from([0x0a]));
    }
    start = end + 1;
  }
  return Buffer.concat(out);
}
