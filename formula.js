'use strict';

// Formula support for kind === 'formula' on the Fields screen (entities.js::resolveCell).
// Own tokenizer/parser/evaluator -- not eval/new Function: presets are plain JSON/JS files
// people share with each other, and a formula as real executable JS would let a shared
// preset run arbitrary code.
//
// Letter variables (A, B, ... Z, AA, AB, ...) are positional input names (letterFor); the
// caller (entities.js) supplies their per-row values. [Source.Field] is a direct reference
// to a raw joined field, bypassing letters. Functions live in FUNCTIONS below, an easily
// extensible table (arithmetic only for now).
//
// Depends on nothing but itself -- entities.js depends on this module, so the reverse
// dependency would create a cycle. Hence its own minimal toNumber/compare, not shared with
// entities.js::parseNum / dataset.js::compareValues, which need a different level of
// strictness.
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.DS_APP = root.DS_APP || {};
    Object.assign(root.DS_APP, factory());
  }
})(typeof window !== 'undefined' ? window : this, function () {

  // 0-based index -> "A".."Z", "AA".."AZ", "BA"... (like spreadsheet column numbering).
  var letterFor = function (index) {
    var n = index + 1;
    var s = '';
    while (n > 0) {
      var rem = (n - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  };

  // Rejects whitespace-only text (plain Number() would read it as 0) and hex/binary/octal
  // literals (Number() honours JS's 0x/0b/0o prefixes, which no spreadsheet does -- a value
  // like "0x10" would otherwise compute as 16 here while entities.js::parseNum reads the same
  // text as 10 in its own typed column).
  var toNumber = function (v) {
    if (v == null) return null;
    var s = String(v).trim();
    if (s === '' || /^[+-]?0[xXbBoO]/.test(s)) return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  };

  // A bare (non-comparison) condition in IF/ternary -- letters and raw fields are always
  // strings, so this defines what counts as "true" for e.g. IF(A, "yes", "no") when A isn't
  // itself a comparison. A real `cmp` result (an actual JS boolean) is handled by the first
  // branch, same as before this fix existed. Mirrors spreadsheet convention (a nonzero number
  // is true, zero is false) plus the literal string "true", rather than JS's own truthiness
  // (which would treat any non-empty string, "false" included, as true).
  var isTruthy = function (v) {
    if (v === true) return true;
    if (v === false || v === undefined || v === null || v === '') return false;
    var n = toNumber(v);
    if (n !== null) return n !== 0;
    return String(v).trim().toLowerCase() === 'true';
  };

  // present(...) is defined further down, but JS var hoisting makes it safe to reference here:
  // compare() only runs after the whole module factory has finished assigning every var.
  var compare = function (a, b, op) {
    if (!present(a) || !present(b)) return false;
    var na = toNumber(a), nb = toNumber(b);
    var cmp;
    if (na !== null && nb !== null) {
      cmp = na < nb ? -1 : na > nb ? 1 : 0;
    } else {
      var sa = String(a).toLowerCase(), sb = String(b).toLowerCase();
      cmp = sa < sb ? -1 : sa > sb ? 1 : 0;
    }
    if (op === '==') return cmp === 0;
    if (op === '!=') return cmp !== 0;
    if (op === '<') return cmp < 0;
    if (op === '<=') return cmp <= 0;
    if (op === '>') return cmp > 0;
    if (op === '>=') return cmp >= 0;
    return false;
  };

  // Aggregate functions skip non-numeric/missing arguments (except CONCAT/
  // FIRST_NONEMPTY/COUNT_NONEMPTY, which don't need to).
  var numericArgs = function (args) {
    return args.map(toNumber).filter(function (v) { return v !== null; });
  };
  var present = function (v) { return v !== undefined && v !== null && v !== ''; };

  // name -> [minArgs, maxArgs] (maxArgs: null = unbounded). Checked once at parse time
  // (parsePrimary below), the same way IF's own fixed arity already was -- a call with too
  // few/many arguments is now a clean parse error for every function, not just IF.
  var FUNCTION_ARITY = {
    SUM: [1, null], AVG: [1, null], MIN: [1, null], MAX: [1, null],
    CONCAT: [1, null], FIRST_NONEMPTY: [1, null], COUNT_NONEMPTY: [1, null]
  };

  var FUNCTIONS = {
    SUM: function (args) {
      var ns = numericArgs(args);
      if (!ns.length) return undefined;
      var r = ns.reduce(function (a, b) { return a + b; }, 0);
      return isFinite(r) ? r : undefined;
    },
    // Welford-style incremental mean instead of sum-then-divide: the running average of
    // finite inputs is itself always finite, so this never overflows mid-computation the way
    // summing first could (e.g. AVG of two 1e308 values has a representable answer, 1e308,
    // which a naive sum would overflow to Infinity before ever dividing by 2).
    AVG: function (args) {
      var ns = numericArgs(args);
      if (!ns.length) return undefined;
      var avg = 0;
      for (var i = 0; i < ns.length; i++) { avg += (ns[i] - avg) / (i + 1); }
      return isFinite(avg) ? avg : undefined;
    },
    // reduce, not Math.min.apply(null, ns) -- apply()/spread put one stack frame's worth of
    // argument-passing overhead per array element, and throws a RangeError on a large enough
    // group (confirmed around 150k+ values) instead of returning a result.
    MIN: function (args) {
      var ns = numericArgs(args);
      return ns.length ? ns.reduce(function (a, b) { return a < b ? a : b; }) : undefined;
    },
    MAX: function (args) {
      var ns = numericArgs(args);
      return ns.length ? ns.reduce(function (a, b) { return a > b ? a : b; }) : undefined;
    },
    CONCAT: function (args) {
      return args.filter(present).map(String).join('');
    },
    FIRST_NONEMPTY: function (args) {
      for (var i = 0; i < args.length; i++) { if (present(args[i])) return args[i]; }
      return undefined;
    },
    COUNT_NONEMPTY: function (args) {
      return String(args.filter(present).length);
    }
  };

  // --- tokenizer ---------------------------------------------------------------

  var isDigit = function (c) { return c >= '0' && c <= '9'; };
  var isUpper = function (c) { return c >= 'A' && c <= 'Z'; };

  var tokenize = function (text) {
    var tokens = [];
    var i = 0;
    var n = text.length;
    while (i < n) {
      var c = text[i];
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue; }
      var start = i;

      if (c === '"' || c === "'") {
        var quote = c; i++;
        var buf = '';
        var escFail = null;
        while (i < n && text[i] !== quote) {
          if (text[i] === '\\' && i + 1 < n) {
            // A small, explicit escape table -- \n and \t produce real whitespace, \\/\"/\'
            // produce a literal backslash/quote; anything else is rejected rather than
            // silently dropping the backslash (which used to make e.g. a pasted Windows path
            // "C:\new\tab" come out as "C:newtab").
            var esc = text[i + 1];
            var mapped = esc === 'n' ? '\n' : esc === 't' ? '\t'
              : esc === '\\' ? '\\' : esc === '"' ? '"' : esc === "'" ? "'" : null;
            if (mapped === null) { escFail = { seq: '\\' + esc, pos: i }; break; }
            buf += mapped; i += 2;
          } else { buf += text[i]; i++; }
        }
        if (escFail) return { errorKey: 'formulaError.unknownEscape', errorParams: { seq: escFail.seq }, pos: escFail.pos };
        if (i >= n) return { errorKey: 'formulaError.unterminatedString', errorParams: {}, pos: start };
        i++;
        tokens.push({ type: 'string', value: buf, pos: start });
        continue;
      }

      if (c === '[') {
        i++;
        var b = '';
        while (i < n && text[i] !== ']') { b += text[i]; i++; }
        if (i >= n) return { errorKey: 'formulaError.unterminatedBracket', errorParams: {}, pos: start };
        i++;
        // Trimmed, so "[ ERP.price ]" means the same thing as "[ERP.price]" -- whitespace is
        // insignificant everywhere else in the grammar, and an untrimmed path used to silently
        // fail to match the real row key, emptying the whole column with no error.
        tokens.push({ type: 'bracket', value: b.trim(), pos: start });
        continue;
      }

      if (isDigit(c)) {
        var num = '';
        var dotSeen = false;
        // Stops at a second "." instead of consuming it -- "1.2.3" used to swallow both dots
        // into one token, Number("1.2.3") === NaN, and the formula "parsed successfully" into
        // a cell silently showing the text "NaN". Now the second "." is left for the main loop,
        // which has no token for it and reports a clean unexpectedCharacter error instead.
        while (i < n && (isDigit(text[i]) || (text[i] === '.' && !dotSeen))) {
          if (text[i] === '.') dotSeen = true;
          num += text[i]; i++;
        }
        tokens.push({ type: 'number', value: Number(num), pos: start });
        continue;
      }

      if (isUpper(c)) {
        var id = '';
        // "_" is allowed inside an identifier (function names like FIRST_NONEMPTY), but
        // not as the first character -- we only get here when isUpper(c) is true.
        while (i < n && (isUpper(text[i]) || text[i] === '_')) { id += text[i]; i++; }
        tokens.push({ type: 'ident', value: id, pos: start });
        continue;
      }

      var two = text.slice(i, i + 2);
      if (two === '==' || two === '!=' || two === '<=' || two === '>=') {
        tokens.push({ type: 'op', value: two, pos: start });
        i += 2;
        continue;
      }
      if ('+-*/(),?:<>'.indexOf(c) !== -1) {
        tokens.push({ type: 'op', value: c, pos: start });
        i++;
        continue;
      }

      return { errorKey: 'formulaError.unexpectedCharacter', errorParams: { char: JSON.stringify(c) }, pos: start };
    }
    return { tokens: tokens };
  };

  // --- parser (recursive descent by operator precedence) -----------------------

  var CMP_OPS = { '==': 1, '!=': 1, '<': 1, '<=': 1, '>': 1, '>=': 1 };

  // A ceiling on how "big" (nested or chained) a formula is allowed to get, shared by every
  // construct that can make the resulting AST deep: nested parens/ternaries/IFs recurse
  // through parseTernary (bumped there), and a long flat chain like A+A+A+... never recurses
  // in the parser (parseAdditive/parseMultiplicative just loop) but still builds an
  // equally-deep, left-nested AST -- bumped once per loop iteration below. Either path, past
  // this limit, failed a real formula at ~1500+ nesting levels or ~8000+ chained terms with an
  // uncaught RangeError (stack overflow) instead of a clean error; MAX_COMPLEXITY is set
  // comfortably below both thresholds while staying far above anything a real formula needs.
  var MAX_COMPLEXITY = 300;

  var makeParser = function (tokens, knownLetters) {
    var pos = 0;
    var complexity = 0;
    var bumpComplexity = function (tok) {
      complexity++;
      if (complexity > MAX_COMPLEXITY) fail('formulaError.tooComplex', {}, tok);
    };
    var peek = function () { return tokens[pos]; };
    // Throws an error carrying an i18n key + params (translated only at the view layer,
    // see view-entities.js) instead of a baked-in English message -- caught once, in
    // parse() below.
    var fail = function (key, params, tok) {
      var p = tok ? tok.pos : (tokens.length ? tokens[tokens.length - 1].pos : 0);
      var err = new Error(key);
      err.i18nKey = key;
      err.i18nParams = params || {};
      err.pos = p;
      throw err;
    };
    var expectOp = function (op) {
      var t = peek();
      if (!t || t.type !== 'op' || t.value !== op) fail('formulaError.expectedOp', { op: op }, t);
      pos++;
    };

    var parseArgs = function () {
      var args = [];
      var t = peek();
      if (t && t.type === 'op' && t.value === ')') return args;
      args.push(parseTernary());
      while (true) {
        t = peek();
        if (t && t.type === 'op' && t.value === ',') { pos++; args.push(parseTernary()); }
        else break;
      }
      return args;
    };

    var parsePrimary = function () {
      var t = peek();
      if (!t) fail('formulaError.unexpectedEnd', {}, null);
      if (t.type === 'number') { pos++; return { type: 'num', value: t.value }; }
      if (t.type === 'string') { pos++; return { type: 'str', value: t.value }; }
      if (t.type === 'bracket') { pos++; return { type: 'raw', path: t.value }; }
      if (t.type === 'ident') {
        pos++;
        var nextT = peek();
        if (nextT && nextT.type === 'op' && nextT.value === '(') {
          pos++;
          var args = parseArgs();
          expectOp(')');
          if (t.value === 'IF') {
            if (args.length !== 3) fail('formulaError.ifArgCount', {}, t);
            return { type: 'if', cond: args[0], then: args[1], else: args[2] };
          }
          if (!FUNCTIONS[t.value]) fail('formulaError.unknownFunction', { name: t.value }, t);
          var arity = FUNCTION_ARITY[t.value];
          if (arity && (args.length < arity[0] || (arity[1] !== null && args.length > arity[1]))) {
            fail('formulaError.argCount', { name: t.value, min: arity[0] }, t);
          }
          return { type: 'call', name: t.value, args: args };
        }
        if (knownLetters.indexOf(t.value) === -1) fail('formulaError.unknownVariable', { name: t.value }, t);
        return { type: 'var', name: t.value };
      }
      if (t.type === 'op' && t.value === '(') {
        pos++;
        var inner = parseTernary();
        expectOp(')');
        return inner;
      }
      fail('formulaError.unexpectedToken', {}, t);
    };

    var parseUnary = function () {
      var t = peek();
      if (t && t.type === 'op' && t.value === '-') { pos++; return { type: 'neg', arg: parseUnary() }; }
      return parsePrimary();
    };

    var parseMultiplicative = function () {
      var left = parseUnary();
      while (true) {
        var t = peek();
        if (t && t.type === 'op' && (t.value === '*' || t.value === '/')) {
          pos++;
          bumpComplexity(t);
          left = { type: 'binop', op: t.value, left: left, right: parseUnary() };
        } else break;
      }
      return left;
    };

    var parseAdditive = function () {
      var left = parseMultiplicative();
      while (true) {
        var t = peek();
        if (t && t.type === 'op' && (t.value === '+' || t.value === '-')) {
          pos++;
          bumpComplexity(t);
          left = { type: 'binop', op: t.value, left: left, right: parseMultiplicative() };
        } else break;
      }
      return left;
    };

    var parseComparison = function () {
      var left = parseAdditive();
      var t = peek();
      if (t && t.type === 'op' && CMP_OPS[t.value]) {
        pos++;
        return { type: 'cmp', op: t.value, left: left, right: parseAdditive() };
      }
      return left;
    };

    function parseTernary() {
      bumpComplexity(peek());
      var cond = parseComparison();
      var t = peek();
      if (t && t.type === 'op' && t.value === '?') {
        pos++;
        var a = parseTernary();
        expectOp(':');
        var b = parseTernary();
        return { type: 'if', cond: cond, then: a, else: b };
      }
      return cond;
    }

    return {
      parse: function () {
        var ast = parseTernary();
        if (pos < tokens.length) fail('formulaError.trailingCharacters', {}, peek());
        return ast;
      }
    };
  };

  // text: the formula string. knownLetters: array of letters available as variables (entity
  // inputs, in letterFor order). Result: {ok:true, ast} | {ok:false, errorKey, errorParams, pos}.
  // errorKey/errorParams are translated only at the view layer (view-entities.js, via
  // i18n.js::t) -- this module stays English-string-free on the failure path, same as on
  // the success one. pos is null for errors that aren't tied to one particular character
  // (e.g. an empty formula).
  var parse = function (text, knownLetters) {
    text = text == null ? '' : String(text);
    if (!text.trim()) return { ok: false, errorKey: 'formulaError.emptyFormula', errorParams: {}, pos: null };
    var scan = tokenize(text);
    if (scan.errorKey) return { ok: false, errorKey: scan.errorKey, errorParams: scan.errorParams, pos: scan.pos };
    try {
      var ast = makeParser(scan.tokens, knownLetters || []).parse();
      return { ok: true, ast: ast };
    } catch (e) {
      if (!e.i18nKey) throw e;   // a real bug, not a user-facing parse failure -- don't swallow it
      return { ok: false, errorKey: e.i18nKey, errorParams: e.i18nParams, pos: e.pos };
    }
  };

  // --- evaluator -----------------------------------------------------------------

  // ast: from parse(...).ast. ctx.letters: {[letter]: string value}. ctx.lookupRaw(path):
  // raw field value for [path] references. Result: a string | undefined (values are always
  // strings; undefined means the evaluation missed, not a silent 0/"").
  var evaluate = function (ast, ctx) {
    var letters = (ctx && ctx.letters) || {};
    var lookupRaw = (ctx && ctx.lookupRaw) || function () { return undefined; };

    var evalNode = function (node) {
      switch (node.type) {
        case 'num': return node.value;
        case 'str': return node.value;
        case 'raw': return lookupRaw(node.path);
        case 'var': return letters[node.name];
        case 'neg': {
          var v = toNumber(evalNode(node.arg));
          return v === null ? undefined : -v;
        }
        case 'binop': {
          var a = toNumber(evalNode(node.left));
          var b = toNumber(evalNode(node.right));
          if (a === null || b === null) return undefined;
          var r = node.op === '+' ? a + b
            : node.op === '-' ? a - b
            : node.op === '*' ? a * b
            : (b === 0 ? null : a / b);   // '/'
          // isFinite catches overflow (e.g. 1e308 + 1e308), not just the division-by-zero
          // case above -- toNumber already rejects non-finite *inputs*, but nothing used to
          // re-check the *result*, so two accepted finite operands could still combine into
          // Infinity/-Infinity and display as that literal text in a cell.
          return r === null || !isFinite(r) ? undefined : r;
        }
        case 'cmp':
          return compare(evalNode(node.left), evalNode(node.right), node.op);
        case 'if':
          return isTruthy(evalNode(node.cond)) ? evalNode(node.then) : evalNode(node.else);
        case 'call':
          return FUNCTIONS[node.name](node.args.map(evalNode));
        default: return undefined;
      }
    };

    var result = evalNode(ast);
    return result === undefined || result === null ? undefined : String(result);
  };

  return {
    letterFor: letterFor,
    FUNCTIONS: FUNCTIONS,
    parse: parse,
    evaluate: evaluate
  };
});
