'use strict';

// Tests for formula.js: the tokenizer/parser/evaluator for kind === 'formula' on the
// Fields screen. Run with: node --test.

const test = require('node:test');
const assert = require('node:assert/strict');
const Formula = require('../formula.js');

var evalStr = function (text, letters, lookupRaw) {
  const r = Formula.parse(text, Object.keys(letters || {}));
  assert.ok(r.ok, 'expected a successful parse: ' + (r.errorKey || ''));
  return Formula.evaluate(r.ast, { letters: letters || {}, lookupRaw: lookupRaw });
};

// --- letterFor ----------------------------------------------------------

test('letterFor: 0..25 -> A..Z', () => {
  assert.equal(Formula.letterFor(0), 'A');
  assert.equal(Formula.letterFor(25), 'Z');
});

test('letterFor: 26 -> AA, crossing the boundary', () => {
  assert.equal(Formula.letterFor(26), 'AA');
  assert.equal(Formula.letterFor(27), 'AB');
});

test('letterFor: 51 -> AZ, 52 -> BA', () => {
  assert.equal(Formula.letterFor(51), 'AZ');
  assert.equal(Formula.letterFor(52), 'BA');
});

// --- arithmetic and operator precedence -----------------------------------

test('arithmetic: * outranks +', () => {
  assert.equal(evalStr('A + B*C', { A: '1', B: '2', C: '3' }), '7');
});

test('arithmetic: parentheses change the order', () => {
  assert.equal(evalStr('(A + B)*C', { A: '1', B: '2', C: '3' }), '9');
});

test('arithmetic: unary minus', () => {
  assert.equal(evalStr('-A + B', { A: '5', B: '1' }), '-4');
});

test('arithmetic: division by zero -> undefined', () => {
  assert.equal(evalStr('A / B', { A: '1', B: '0' }), undefined);
});

test('arithmetic: a missing operand -> the whole formula is undefined (not 0)', () => {
  assert.equal(evalStr('A + B', { A: '1', B: undefined }), undefined);
});

test('arithmetic: an overflowing result -> undefined, not the literal text "Infinity"', () => {
  assert.equal(evalStr('A + B', { A: '1e308', B: '1e308' }), undefined);
  assert.equal(evalStr('A - B', { A: '-1e308', B: '1e308' }), undefined);
});

test('toNumber: whitespace-only text is missing, not 0', () => {
  assert.equal(evalStr('AVG(A, B)', { A: '5', B: '   ' }), '5');
});

test('toNumber: hex/binary/octal literals are rejected (no spreadsheet reads "0x10" as 16)', () => {
  assert.equal(evalStr('A + 0', { A: '0x10' }), undefined);
});

// --- strings, comparison, the ternary operator, IF --------------------------

test('ternary operator: cond ? a : b', () => {
  assert.equal(evalStr('A > 10 ? "many" : "few"', { A: '20' }), 'many');
  assert.equal(evalStr('A > 10 ? "many" : "few"', { A: '5' }), 'few');
});

test('IF as a function -- the same as the ternary operator', () => {
  assert.equal(evalStr('IF(A > 10, "many", "few")', { A: '20' }), 'many');
});

test('IF requires exactly 3 arguments', () => {
  const r = Formula.parse('IF(A > 10, "x")', ['A']);
  assert.equal(r.ok, false);
  assert.equal(r.errorKey, 'formulaError.ifArgCount');
});

test('comparison: numeric when both sides look like numbers', () => {
  assert.equal(evalStr('A == B', { A: '5', B: '5.0' }), 'true');
  assert.equal(evalStr('A >= B', { A: '3', B: '10' }), 'false');
});

test('comparison: comparing against a missing value -> false (IF takes the else branch)', () => {
  assert.equal(evalStr('IF(A > 10, "yes", "no")', { A: undefined }), 'no');
});

test('comparison: null and "" are also missing, not the literal text "null"/""', () => {
  assert.equal(evalStr('IF(A > 10, "yes", "no")', { A: null }), 'no');
  assert.equal(evalStr('IF(A < 10, "yes", "no")', { A: '' }), 'no');
});

test('IF: a bare (non-comparison) condition is true for "true"/a nonzero number, false otherwise', () => {
  assert.equal(evalStr('IF(A, "yes", "no")', { A: 'true' }), 'yes');
  assert.equal(evalStr('IF(A, "yes", "no")', { A: '1' }), 'yes');
  assert.equal(evalStr('IF(A, "yes", "no")', { A: '0' }), 'no');
  assert.equal(evalStr('IF(A, "yes", "no")', { A: 'false' }), 'no');
  assert.equal(evalStr('IF(1, "yes", "no")', {}), 'yes');
});

test('parse: a malformed number literal (two decimal points) -> a parse error, not NaN', () => {
  const r = Formula.parse('A + 1.2.3', ['A']);
  assert.equal(r.ok, false);
  assert.equal(r.errorKey, 'formulaError.unexpectedCharacter');
});

// --- aggregate functions ------------------------------------------------------

test('SUM/AVG/MIN/MAX: skip non-numeric/missing arguments', () => {
  assert.equal(evalStr('SUM(A, B, C)', { A: '1', B: undefined, C: '3' }), '4');
  assert.equal(evalStr('AVG(A, B)', { A: '2', B: '4' }), '3');
  assert.equal(evalStr('MIN(A, B)', { A: '2', B: '4' }), '2');
  assert.equal(evalStr('MAX(A, B)', { A: '2', B: '4' }), '4');
});

test('SUM: every argument non-numeric -> undefined, not 0', () => {
  assert.equal(evalStr('SUM(A)', { A: undefined }), undefined);
});

test('CONCAT: joins non-empty values with no separator', () => {
  assert.equal(evalStr('CONCAT(A, B)', { A: 'x', B: 'y' }), 'xy');
});

test('FIRST_NONEMPTY: the first non-empty value', () => {
  assert.equal(evalStr('FIRST_NONEMPTY(A, B)', { A: '', B: 'y' }), 'y');
});

test('COUNT_NONEMPTY: counts the non-empty ones', () => {
  assert.equal(evalStr('COUNT_NONEMPTY(A, B, C)', { A: '1', B: '', C: '3' }), '2');
});

test('functions combine with arithmetic: A + MAX(B, C)', () => {
  assert.equal(evalStr('A + MAX(B, C)', { A: '1', B: '2', C: '5' }), '6');
});

test('AVG: a representable result doesn\'t overflow mid-computation', () => {
  // sum-then-divide would overflow 1e308+1e308 to Infinity before ever dividing by 2; the
  // true average, 1e308, is representable and must come back as such.
  assert.equal(evalStr('AVG(A, B)', { A: '1e308', B: '1e308' }), '1e+308');
});

test('MIN/MAX: a large group doesn\'t crash (reduce, not Math.min/max.apply)', () => {
  const letters = {};
  const terms = [];
  for (let i = 0; i < 200000; i++) { letters['V' + i] = String(i); terms.push('V' + i); }
  // Built directly rather than through the parser/letterFor, since 200000 distinct formula
  // variables isn't a realistic input shape -- this exercises FUNCTIONS.MIN/MAX in isolation,
  // the actual place the crash came from (Math.min.apply(null, ns) on a large array).
  const ns = terms.map((k) => Number(letters[k]));
  assert.equal(Formula.FUNCTIONS.MIN(ns), 0);
  assert.equal(Formula.FUNCTIONS.MAX(ns), 199999);
});

test('every FUNCTIONS entry requires at least one argument -- a clean error, not a fabricated value', () => {
  ['CONCAT()', 'COUNT_NONEMPTY()', 'SUM()', 'AVG()', 'MIN()', 'MAX()', 'FIRST_NONEMPTY()'].forEach((text) => {
    const r = Formula.parse(text, []);
    assert.equal(r.ok, false, text + ' should fail to parse');
    assert.equal(r.errorKey, 'formulaError.argCount', text);
  });
});

// --- [Source.Field] -- a direct reference to a raw field --------------------

test('[Source.Field]: reads the value via lookupRaw, bypassing letters', () => {
  const lookup = function (path) { return path === 'ERP.price' ? '99' : undefined; };
  assert.equal(evalStr('A + [ERP.price]', { A: '1' }, lookup), '100');
});

test('[Source.Field]: surrounding whitespace inside the brackets is trimmed', () => {
  const lookup = function (path) { return path === 'ERP.price' ? '99' : undefined; };
  assert.equal(evalStr('A + [ ERP.price ]', { A: '1' }, lookup), '100');
});

// --- parse errors -------------------------------------------------------------

test('parse: an unknown letter -> a clear error', () => {
  const r = Formula.parse('A + B', ['A']);
  assert.equal(r.ok, false);
  assert.equal(r.errorKey, 'formulaError.unknownVariable');
  assert.equal(r.errorParams.name, 'B');
});

test('parse: an unknown function -> a clear error', () => {
  const r = Formula.parse('NOPE(A)', ['A']);
  assert.equal(r.ok, false);
  assert.equal(r.errorKey, 'formulaError.unknownFunction');
  assert.equal(r.errorParams.name, 'NOPE');
});

test('parse: an unclosed parenthesis -> an error', () => {
  const r = Formula.parse('(A + B', ['A', 'B']);
  assert.equal(r.ok, false);
  assert.equal(r.errorKey, 'formulaError.expectedOp');
  assert.equal(r.errorParams.op, ')');
});

test('parse: an unclosed [ -> an error', () => {
  const r = Formula.parse('A + [ERP.price', ['A']);
  assert.equal(r.ok, false);
  assert.equal(r.errorKey, 'formulaError.unterminatedBracket');
});

test('parse: an unterminated string -> an error', () => {
  const r = Formula.parse('IF(A > 1, "x, y)', ['A']);
  assert.equal(r.ok, false);
  assert.equal(r.errorKey, 'formulaError.unterminatedString');
});

test('parse: an empty formula -> an error', () => {
  const r1 = Formula.parse('', ['A']);
  const r2 = Formula.parse('   ', ['A']);
  assert.equal(r1.ok, false);
  assert.equal(r1.errorKey, 'formulaError.emptyFormula');
  assert.equal(r2.ok, false);
  assert.equal(r2.errorKey, 'formulaError.emptyFormula');
});

test('parse: trailing characters after the end of the expression -> an error', () => {
  const r = Formula.parse('A + B)', ['A', 'B']);
  assert.equal(r.ok, false);
  assert.equal(r.errorKey, 'formulaError.trailingCharacters');
});

test('parse: an unexpected character -> a clear error naming it', () => {
  const r = Formula.parse('A & B', ['A', 'B']);
  assert.equal(r.ok, false);
  assert.equal(r.errorKey, 'formulaError.unexpectedCharacter');
  assert.equal(r.errorParams.char, '"&"');
});

test('string literals: \\n/\\t/\\\\/\\"/\\\' are a real escape, anything else is a clear error', () => {
  assert.equal(evalStr('CONCAT("a\\nb")', {}), 'a\nb');
  assert.equal(evalStr('CONCAT("a\\tb")', {}), 'a\tb');
  assert.equal(evalStr('CONCAT("a\\\\b")', {}), 'a\\b');
  const r = Formula.parse('CONCAT("a\\qb")', []);
  assert.equal(r.ok, false);
  assert.equal(r.errorKey, 'formulaError.unknownEscape');
  assert.equal(r.errorParams.seq, '\\q');
});

test('parse: deeply nested parentheses -> a clean error, not an uncaught RangeError', () => {
  const r = Formula.parse('('.repeat(400) + 'A' + ')'.repeat(400), ['A']);
  assert.equal(r.ok, false);
  assert.equal(r.errorKey, 'formulaError.tooComplex');
});

test('parse: a very long flat chain -> a clean error, not a stack overflow during evaluation', () => {
  const r = Formula.parse('A' + '+A'.repeat(5000), ['A']);
  assert.equal(r.ok, false);
  assert.equal(r.errorKey, 'formulaError.tooComplex');
});
