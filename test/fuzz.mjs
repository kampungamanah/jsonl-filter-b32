// Fuzz harness: compares main.ts's filterBuffer against the independent
// RFC 8259 reference (test/reference.mjs, no JSON.parse) on seeded random
// inputs. Deterministic: same seed, same cases, same verdict.
//
// Case families, mixed line by line into whole files (so line splitting,
// CR handling, a missing final LF and blank lines are fuzzed too):
//   1. generated valid JSON values of every top-level kind, with random
//      JSON white space around/inside, duplicate and odd keys, escapes,
//      lone-surrogate escapes, raw Unicode, extreme numbers;
//   2. mutations of valid objects (insert/delete/replace/truncate/duplicate
//      a character, swap a brace, append junk) -- mostly malformed, some
//      still valid, which is exactly where two judges could disagree;
//   3. random soup from a JSON-ish alphabet including non-JSON white space
//      (form feed, NBSP, U+2028) and raw control characters;
//   4. hand-picked corner lines from the brief's rules.

import { createRequire } from 'node:module';
import { referenceFilter } from './reference.mjs';

const require = createRequire(import.meta.url);
const { filterBuffer } = require('../main.ts');

// mulberry32: small deterministic PRNG.
function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = rng(0x5eed1234);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const int = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
const chance = (p) => rand() < p;

const WS = ['', ' ', '  ', '\t', '\r', ' \t ', '\r '];
const KEYS = [
  'a', 'b', '', '__proto__', 'constructor', 'length', 'toJSON', '10', '2',
  'key with spaces', 'é', '中文', '😀', 'a"b', 'a\\b', 'tab\\there',
  '\\u0041', '\\ud800', 'line\\u2028sep',
];
const NUMBERS = [
  '0', '-0', '1', '-1', '3.14', '1.0', '1e0', '1E+10', '1e-10', '0.5e2',
  '9007199254740993', '1e400', '-1e400', '123456789012345678901234567890',
  '0e0', '6.02e23',
];
const STRING_BODIES = [
  '', 'hello', 'a{b}[c]', '\\"', '\\\\', '\\/', '\\b\\f\\n\\r\\t',
  '\\u0041\\u00e9', '\\ud83d\\ude00', '\\ud800', '\\udc00', '\\ud800\\ud800',
  'é中文😀', '  ', '', 'a/b', '{\\"a\\":1}',
];

function genString() {
  return '"' + pick(STRING_BODIES) + (chance(0.3) ? pick(STRING_BODIES) : '') + '"';
}

function genValue(depth) {
  const kinds =
    depth > 4
      ? ['number', 'string', 'bool', 'null']
      : ['object', 'array', 'number', 'string', 'bool', 'null', 'object', 'array'];
  switch (pick(kinds)) {
    case 'object': {
      const members = [];
      const count = int(0, 4);
      for (let k = 0; k < count; k++) {
        members.push(
          '"' + pick(KEYS) + '"' + pick(WS) + ':' + pick(WS) + genValue(depth + 1),
        );
      }
      // Occasionally repeat a key verbatim (legal JSON, must be kept).
      if (members.length > 0 && chance(0.15)) members.push(members[0]);
      return '{' + pick(WS) + members.join(',' + pick(WS)) + pick(WS) + '}';
    }
    case 'array': {
      const items = [];
      const count = int(0, 4);
      for (let k = 0; k < count; k++) items.push(genValue(depth + 1));
      return '[' + pick(WS) + items.join(',' + pick(WS)) + pick(WS) + ']';
    }
    case 'number':
      return pick(NUMBERS);
    case 'string':
      return genString();
    case 'bool':
      return chance(0.5) ? 'true' : 'false';
    default:
      return 'null';
  }
}

function genValidLine() {
  // Bias towards objects so roughly half the lines should pass.
  const value = chance(0.55) ? genObjectLine() : genValue(0);
  return pick(WS) + value + pick(WS);
}

function genObjectLine() {
  const members = [];
  const count = int(0, 5);
  for (let k = 0; k < count; k++) {
    members.push(
      '"' + pick(KEYS) + '"' + pick(WS) + ':' + pick(WS) + genValue(1),
    );
  }
  return '{' + pick(WS) + members.join(',' + pick(WS)) + pick(WS) + '}';
}

const MUTATE_CHARS = '{}[]",:0123456789.eE+-truefalsn \t\r\x0c\x00\x1f\x7f   \'\\/x_';

function mutate(line) {
  let s = line;
  const edits = int(1, 3);
  for (let e = 0; e < edits; e++) {
    if (s.length === 0) break;
    const at = int(0, s.length - 1);
    switch (int(0, 5)) {
      case 0: // insert
        s = s.slice(0, at) + pick(MUTATE_CHARS.split('')) + s.slice(at);
        break;
      case 1: // delete
        s = s.slice(0, at) + s.slice(at + 1);
        break;
      case 2: // replace
        s = s.slice(0, at) + pick(MUTATE_CHARS.split('')) + s.slice(at + 1);
        break;
      case 3: // truncate
        s = s.slice(0, at);
        break;
      case 4: // duplicate a slice
        s = s.slice(0, at) + s.slice(at, at + int(1, 6)) + s.slice(at);
        break;
      default: // append junk / a second value
        s = s + pick(['{}', ',', ' // note', 'x', ' ', '\r', '{"b":2}', ']']);
        break;
    }
  }
  return s;
}

function soupLine() {
  const len = int(0, 40);
  let s = chance(0.5) ? '{' : '';
  for (let k = 0; k < len; k++) s += pick(MUTATE_CHARS.split(''));
  if (chance(0.5)) s += '}';
  return s;
}

const CORNERS = [
  '', ' ', '\t', '\r', ' \t\r ', '{}', ' {} ', '\t{}\r', '{"a":1}\r',
  '{"a":1}\r{"b":2}', '[]', '[{"a":1}]', '"{\\"a\\":1}"', 'null', 'true',
  '42', '{"n":01}', '{"n":+1}', '{"n":1.}', '{"n":.5}', '{"n":0x1F}',
  '{"n":NaN}', '{"n":Infinity}', '{"n":1e400}', '{"s":"\\x41"}',
  '{"s":"\\\'"}', '{"s":"a\tb"}', '{"s":"a\rb"}', '{"s":"\\ud800"}',
  '{"__proto__":null}', '{"a":1,"a":2}', '{"":1}', '{"10":"x","2":"y"}',
  ' {"a":1}', '{"a":1} ', '{"a":1}\x0c', '{"a":1} ', ' {"a":1}',
  '{"a":1}{"b":2}', '{"a":1},', "{'a':1}", '{a:1}', '{"a":1,}', '{"a":[1,]}',
  '{"a" 1}', '{"a":}', '{,}', '{"a":tru}', '{"a":truex}', '{"a":nulll}',
  '{"deep":' + '['.repeat(100) + '1' + ']'.repeat(100) + '}',
  '{"deep":' + '{"x":'.repeat(200) + '1' + '}'.repeat(200) + '}',
  '{'.repeat(50), '}'.repeat(50), '{"a":"' + 'x'.repeat(5000) + '"}',
];

let totalLines = 0;
let totalFiles = 0;
let keptLines = 0;

function checkFile(lines, trailingLf, label) {
  const text = lines.join('\n') + (trailingLf && lines.length > 0 ? '\n' : '');
  const data = Buffer.from(text, 'utf8');
  const got = filterBuffer(data);
  const want = referenceFilter(data);
  totalLines += lines.length;
  totalFiles++;
  keptLines += want.length === 0 ? 0 : want.toString('utf8').split('\n').length - 1;
  if (!got.equals(want)) {
    console.error('MISMATCH in', label);
    console.error('input bytes:', JSON.stringify(text.slice(0, 2000)));
    console.error('got :', JSON.stringify(got.toString('utf8').slice(0, 2000)));
    console.error('want:', JSON.stringify(want.toString('utf8').slice(0, 2000)));
    process.exit(1);
  }
}

// Corner lines, alone and together, with and without a final LF.
for (const line of CORNERS) {
  checkFile([line], true, 'corner+lf');
  checkFile([line], false, 'corner-no-lf');
}
checkFile(CORNERS, true, 'corners+lf');
checkFile(CORNERS, false, 'corners-no-lf');
checkFile([], false, 'empty file');
checkFile([''], true, 'one blank line');
checkFile(['', '', ''], true, 'blank lines only');

// Random files mixing all families.
const FILES = 400;
const LINES_PER_FILE = 500;
for (let f = 0; f < FILES; f++) {
  const lines = [];
  for (let k = 0; k < LINES_PER_FILE; k++) {
    const r = rand();
    if (r < 0.4) lines.push(genValidLine());
    else if (r < 0.75) lines.push(mutate(genValidLine()));
    else if (r < 0.9) lines.push(soupLine());
    else lines.push(pick(CORNERS));
  }
  checkFile(lines, chance(0.7), 'random file ' + f);
}

// One deep-nesting file at the stated bound: 1,000 open containers.
{
  const deep = [];
  for (const depth of [2, 100, 500, 999, 1000]) {
    deep.push('{"x":'.repeat(depth) + '1' + '}'.repeat(depth));
    deep.push('{"x":['.repeat(Math.floor(depth / 2)) + '1' + ']}'.repeat(Math.floor(depth / 2)));
    deep.push('{"x":'.repeat(depth) + '1' + '}'.repeat(depth - 1)); // one short
    deep.push('{"x":'.repeat(depth) + '1' + '}'.repeat(depth) + '}'); // one too many
  }
  checkFile(deep, true, 'deep nesting');
}

console.log(
  `fuzz OK: ${totalFiles} files, ${totalLines} lines checked byte-for-byte ` +
    `against the independent reference (${keptLines} lines kept)`,
);
