// Benchmark of four approaches to the same filter. Every approach must
// produce byte-identical output; the bench asserts that before timing.
//
//   A string-split   decode whole file, split('\n'), JSON.parse every line
//   B buffer-prefilter (shipped in main.ts) byte scan, '{'...'}' prefilter,
//                    JSON.parse only candidate lines, original byte slices out
//   C buffer-parse-all byte scan, JSON.parse every non-blank line
//   D buffer-validator byte scan + the independent RFC 8259 validator
//                    (test/reference.mjs), no JSON.parse at all
//
// Usage: node bench/bench.mjs [practice-input-path]
// Without a path, only the synthetic largest-size mix is timed.

import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { isJsonObjectLine } from '../test/reference.mjs';

const require = createRequire(import.meta.url);
const { filterBuffer } = require('../main.ts');

function approachA(data) {
  const lines = data.toString('utf8').split('\n');
  // A trailing LF produces a final '' that is not a line; a file with no
  // trailing LF keeps its last element as a line. Empty file: [''] -> the
  // '' is dropped as unparseable, which coincides with "no lines".
  const out = [];
  for (const line of lines) {
    let value;
    try {
      value = JSON.parse(line);
    } catch {
      continue;
    }
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      out.push(line, '\n');
    }
  }
  return Buffer.from(out.join(''), 'utf8');
}

function approachC(data) {
  const out = [];
  const n = data.length;
  let start = 0;
  while (start < n) {
    let end = data.indexOf(0x0a, start);
    const hasLf = end !== -1;
    if (!hasLf) end = n;
    if (end > start) {
      let value;
      try {
        value = JSON.parse(data.toString('utf8', start, end));
      } catch {
        value = null;
      }
      if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        out.push(data.subarray(start, hasLf ? end + 1 : end));
        if (!hasLf) out.push(Buffer.from([0x0a]));
      }
    }
    start = end + 1;
  }
  return Buffer.concat(out);
}

function approachD(data) {
  const out = [];
  const n = data.length;
  let start = 0;
  while (start < n) {
    let end = data.indexOf(0x0a, start);
    const hasLf = end !== -1;
    if (!hasLf) end = n;
    if (isJsonObjectLine(data.toString('utf8', start, end))) {
      out.push(data.subarray(start, hasLf ? end + 1 : end));
      if (!hasLf) out.push(Buffer.from([0x0a]));
    }
    start = end + 1;
  }
  return Buffer.concat(out);
}

const approaches = [
  ['A string-split + parse-all', approachA],
  ['B buffer + prefilter (shipped)', filterBuffer],
  ['C buffer + parse-all', approachC],
  ['D buffer + own validator', approachD],
];

// Synthetic mix at the largest hidden size: 100,000 lines, ~20 MB, log-like
// records with some broken / array-wrapped / short / blank lines.
function synthetic() {
  const lines = [];
  for (let i = 0; i < 100000; i++) {
    switch (i % 10) {
      case 0:
        lines.push('');
        break;
      case 1:
        lines.push('[' + i + ',2,3]');
        break;
      case 2:
        lines.push('not json ' + i);
        break;
      case 3:
        lines.push('{"ts":' + (1700000000 + i) + ',"level":"info","msg":"request handled","path":"/api/v1/items/' + i + '","ms":' + (i % 97) + ',"ok":true}');
        break;
      case 4:
        lines.push('{"ts":' + (1700000000 + i) + ',"level":"warn","msg":"slow query é中文","tags":["db","cache"],"meta":{"rows":' + (i % 500) + ',"plan":null}}');
        break;
      case 5:
        lines.push('{"broken":' + i + ',}');
        break;
      case 6:
        lines.push('  {"id":' + i + ',"name":"user-' + i + '","score":' + (i % 1000) / 10 + '}  ');
        break;
      case 7:
        lines.push('"' + i + '"');
        break;
      case 8:
        lines.push('{"a":[1,2,{"b":"c"}],"n":1e10,"s":"\\u00e9\\ud83d\\ude00"}');
        break;
      default:
        lines.push(String(i));
    }
  }
  // Pad the object lines so the file lands near 20,000,000 bytes.
  const base = Buffer.from(lines.join('\n') + '\n', 'utf8');
  const padLine = Buffer.from('{"pad":"' + 'x'.repeat(900) + '"}\n', 'utf8');
  const pads = Math.max(0, Math.floor((19900000 - base.length) / padLine.length));
  return Buffer.concat([base, ...Array.from({ length: pads }, () => padLine)]);
}

function bench(label, data, reps) {
  console.log(`\n${label}: ${data.length} bytes`);
  const expected = filterBuffer(data);
  console.log(`  answer: ${expected.length} bytes`);
  for (const [name, fn] of approaches) {
    const got = fn(data);
    if (!got.equals(expected)) {
      console.error(`  ${name}: OUTPUT DIFFERS (${got.length} vs ${expected.length} bytes)`);
      process.exit(1);
    }
    const times = [];
    for (let r = 0; r < reps; r++) {
      const t0 = process.hrtime.bigint();
      fn(data);
      times.push(Number(process.hrtime.bigint() - t0) / 1e6);
    }
    times.sort((a, b) => a - b);
    const median = times[Math.floor(times.length / 2)];
    console.log(
      `  ${name.padEnd(34)} median ${median.toFixed(1)} ms  ` +
        `(min ${times[0].toFixed(1)}, max ${times[times.length - 1].toFixed(1)}, ${reps} reps)`,
    );
  }
}

if (process.argv[2]) {
  bench('practice file', readFileSync(process.argv[2]), 15);
}
bench('synthetic largest-size mix', synthetic(), 7);
