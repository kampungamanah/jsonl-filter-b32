// JSONL object filter (Node 22, standard library only).
//
// Grader contract: started with no argument as `node /bot/main.ts`, reads the
// only file in /input (<id>.in) and writes /output/<id>.out. The answer file
// is always written, even when it is empty (empty input, or no line passes).
//
// A line ends at an LF byte (0x0A) and nowhere else: a CR is a byte of its
// line and is written back with it, a last line without an LF is still a
// line, and a file ending in LF has no extra line after it. A line is kept
// exactly when the whole line is one RFC 8259 JSON value whose top level is
// an object; kept lines are written byte for byte as read, plus one LF.
//
// JSON.parse accepts exactly the RFC 8259 grammar, so it is the judge. Two
// necessary conditions are checked on the raw bytes first so that lines that
// cannot be objects never reach the parser: the first byte that is not JSON
// white space (space, tab, CR; LF cannot occur inside a line) must be '{',
// and the last such byte must be '}'. That drops arrays, strings, numbers,
// literals, blank lines and most malformed lines for the cost of a byte scan.
// Everything else is decided by JSON.parse on the trimmed slice, and the
// original bytes (leading/trailing white space and any CR included) are what
// gets written -- never a re-serialisation.

const fs = require('fs');

const LF = Buffer.from([0x0a]);

// Filter a whole input file held in a Buffer; returns the answer Buffer.
function filterBuffer(data) {
  const out = [];
  const n = data.length;
  let start = 0;
  while (start < n) {
    let end = data.indexOf(0x0a, start);
    const hasLf = end !== -1;
    if (!hasLf) end = n;

    // First non-white-space byte of the line must be '{'.
    let i = start;
    while (i < end) {
      const b = data[i];
      if (b !== 0x20 && b !== 0x09 && b !== 0x0d) break;
      i++;
    }
    if (i < end && data[i] === 0x7b) {
      // Last non-white-space byte must be '}'.
      let j = end - 1;
      while (j > i) {
        const b = data[j];
        if (b !== 0x20 && b !== 0x09 && b !== 0x0d) break;
        j--;
      }
      if (data[j] === 0x7d) {
        let value;
        try {
          value = JSON.parse(data.toString('utf8', i, j + 1));
        } catch {
          value = null;
        }
        if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
          // Original bytes; reuse the input's own LF when the line had one.
          out.push(data.subarray(start, hasLf ? end + 1 : end));
          if (!hasLf) out.push(LF);
        }
      }
    }
    start = end + 1;
  }
  return Buffer.concat(out);
}

function main() {
  const names = fs
    .readdirSync('/input')
    .filter((name) => name.endsWith('.in'))
    .sort();
  if (names.length === 0) {
    // The contract guarantees one <id>.in, so this only fires on a setup
    // mistake; say so on stderr instead of failing silently, but still
    // exit 0 -- there is no <id> whose answer file could be written.
    console.error('jsonl-filter: no .in file in /input; nothing to do');
    return;
  }
  fs.mkdirSync('/output', { recursive: true });
  // Normally exactly one name; if several .in files are present, answer
  // each of them rather than silently dropping all but the first.
  for (const name of names) {
    const data = fs.readFileSync('/input/' + name);
    const answer = filterBuffer(data);
    fs.writeFileSync('/output/' + name.slice(0, -3) + '.out', answer);
  }
}

if (require.main === module) main();

module.exports = { filterBuffer };
