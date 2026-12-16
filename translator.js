/* Code 97 - in-browser source translator.
 * C++ / Java / JavaScript  ->  Python / Dart
 *
 * This is a real translator, not a text rewriter: the source is tokenised,
 * parsed into an AST, and the target code is generated from that AST. Anything
 * the parser does not understand raises a TranslateError with the line number
 * instead of guessing, so the output is either correct or it says why not.
 */
(function (root) {
  'use strict';

  /* ------------------------------------------------------------------ *
   * errors
   * ------------------------------------------------------------------ */

  function TranslateError(message, line) {
    this.name = 'TranslateError';
    this.message = message;
    this.line = line || 0;
  }
  TranslateError.prototype = Object.create(Error.prototype);
  TranslateError.prototype.constructor = TranslateError;

  /* ------------------------------------------------------------------ *
   * tokenizer
   * ------------------------------------------------------------------ */

  var MULTI_OPS = [
    '<<=', '>>=', '===', '!==', '...', '->', '=>', '::', '==', '!=', '<=', '>=',
    '&&', '||', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=',
    '<<', '>>'
  ];

  var TYPE_WORDS = {
    'int': 1, 'long': 1, 'short': 1, 'char': 1, 'float': 1, 'double': 1,
    'bool': 1, 'boolean': 1, 'byte': 1, 'void': 1, 'unsigned': 1, 'signed': 1,
    'string': 1, 'String': 1, 'var': 1, 'auto': 1, 'dynamic': 1, 'num': 1,
    'Integer': 1, 'Double': 1, 'Boolean': 1, 'Character': 1, 'Long': 1,
    'Object': 1, 'ArrayList': 1, 'List': 1, 'Map': 1, 'HashMap': 1,
    'HashSet': 1, 'Set': 1, 'Vector': 1, 'vector': 1, 'std': 1,
    'LinkedList': 1, 'Queue': 1, 'Stack': 1, 'DateTime': 1, 'final': 1,
    'const': 1, 'late': 1, 'let': 1
  };

  var MODIFIERS = {
    'public': 1, 'private': 1, 'protected': 1, 'static': 1, 'final': 1,
    'const': 1, 'abstract': 1, 'synchronized': 1, 'inline': 1, 'late': 1,
    'readonly': 1, 'override': 1
  };

  function isDigit(c) { return c >= '0' && c <= '9'; }
  function isIdentStart(c) {
    return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_' || c === '$';
  }
  function isIdentPart(c) { return isIdentStart(c) || isDigit(c); }

  function tokenize(src) {
    var toks = [], i = 0, line = 1, n = src.length;

    while (i < n) {
      var c = src[i];

      if (c === '\n') { line++; i++; continue; }
      if (c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\v') { i++; continue; }

      if (c === '/' && src[i + 1] === '/') {
        var j = i;
        while (j < n && src[j] !== '\n') j++;
        toks.push({ t: 'comment', v: src.slice(i, j), line: line, block: false });
        i = j;
        continue;
      }
      if (c === '/' && src[i + 1] === '*') {
        var k = src.indexOf('*/', i + 2);
        var end = k < 0 ? n : k + 2;
        var v = src.slice(i, end);
        toks.push({ t: 'comment', v: v, line: line, block: true });
        line += (v.match(/\n/g) || []).length;
        i = end;
        continue;
      }
      if (c === '#') {
        var m = i;
        while (m < n && src[m] !== '\n') m++;
        toks.push({ t: 'pp', v: src.slice(i, m).trim(), line: line });
        i = m;
        continue;
      }
      if (c === '"' || c === "'" || c === '`') {
        var q = c, start = i, sLine = line, raw = '';
        i++;
        var parts = null, buf = '';
        while (i < n) {
          var d = src[i];
          if (d === '\\') { buf += d + (src[i + 1] || ''); i += 2; continue; }
          if (d === q) { i++; break; }
          if (d === '\n') { line++; }
          if (q === '`' && d === '$' && src[i + 1] === '{') {
            // template interpolation: keep the inner source to parse later
            if (!parts) { parts = []; }
            parts.push({ lit: buf }); buf = '';
            var depth = 1, e = i + 2, inner = '';
            while (e < n && depth > 0) {
              if (src[e] === '{') depth++;
              else if (src[e] === '}') { depth--; if (depth === 0) break; }
              inner += src[e]; e++;
            }
            parts.push({ expr: inner.trim(), line: line });
            i = e + 1;
            continue;
          }
          buf += d; i++;
        }
        if (i > n) throw new TranslateError('Unterminated string literal', sLine);
        if (parts) {
          parts.push({ lit: buf });
          toks.push({ t: 'tstring', parts: parts, line: sLine, raw: src.slice(start, i) });
        } else {
          toks.push({ t: 'string', v: buf, q: q, line: sLine, raw: src.slice(start, i) });
        }
        continue;
      }
      if (isDigit(c) || (c === '.' && isDigit(src[i + 1]))) {
        var st = i;
        if (c === '0' && (src[i + 1] === 'x' || src[i + 1] === 'X')) {
          i += 2;
          while (i < n && /[0-9a-fA-F_]/.test(src[i])) i++;
        } else if (c === '0' && (src[i + 1] === 'b' || src[i + 1] === 'B')) {
          i += 2;
          while (i < n && /[01_]/.test(src[i])) i++;
        } else {
          while (i < n && (isDigit(src[i]) || src[i] === '_')) i++;
          if (src[i] === '.') { i++; while (i < n && isDigit(src[i])) i++; }
          if (src[i] === 'e' || src[i] === 'E') {
            i++;
            if (src[i] === '+' || src[i] === '-') i++;
            while (i < n && isDigit(src[i])) i++;
          }
        }
        while (i < n && /[fFlLuUdD]/.test(src[i])) i++;
        toks.push({ t: 'num', v: src.slice(st, i), line: line });
        continue;
      }
      if (isIdentStart(c)) {
        var idst = i;
        while (i < n && isIdentPart(src[i])) i++;
        var word = src.slice(idst, i);
        toks.push({ t: 'ident', v: word, line: line });
        continue;
      }

      var matched = null;
      for (var mi = 0; mi < MULTI_OPS.length; mi++) {
        var op = MULTI_OPS[mi];
        if (src.substr(i, op.length) === op) { matched = op; break; }
      }
      if (matched) { toks.push({ t: 'op', v: matched, line: line }); i += matched.length; continue; }

      if ('+-*/%<>=!&|^~?:;,.(){}[]@'.indexOf(c) >= 0) {
        toks.push({ t: 'op', v: c, line: line });
        i++;
        continue;
      }

      throw new TranslateError('Unexpected character "' + c + '"', line);
    }
    toks.push({ t: 'eof', v: '', line: line });
    return toks;
  }

  /* ------------------------------------------------------------------ *
   * types
   * ------------------------------------------------------------------ */

  function makeType(base, elem, dims) {
    return { base: base, elem: elem || null, dims: dims || 0 };
  }

  var INT_TYPES = { int: 1, long: 1, short: 1, byte: 1, Integer: 1, Long: 1, char: 1 };

  function normalizeType(t) {
    if (!t) return makeType('dynamic');
    var base = t.base;
    if (INT_TYPES[base]) return makeType(base === 'Integer' || base === 'Long' ? 'int' : base, t.elem, t.dims);
    if (base === 'float' || base === 'Double') return makeType('double', t.elem, t.dims);
    if (base === 'String' || base === 'Character') return makeType(base === 'Character' ? 'char' : 'string', t.elem, t.dims);
    if (base === 'Boolean') return makeType('bool', t.elem, t.dims);
    if (base === 'boolean') return makeType('bool', t.elem, t.dims);
    var lb = base.toLowerCase();
    if (lb === 'arraylist' || lb === 'vector' || lb === 'linkedlist' || lb === 'stack' || lb === 'list' || lb === 'array') return makeType('list', t.elem, t.dims);
    if (lb === 'hashmap' || lb === 'map' || lb === 'dict' || lb === 'dictionary') return makeType('map', t.elem, t.dims);
    if (lb === 'hashset' || lb === 'set') return makeType('set', t.elem, t.dims);
    return makeType(base, t.elem, t.dims);
  }

  function inferFromInit(init) {
    if (!init) return makeType('var');
    if (init.k === 'Lit') {
      if (init.kind === 'int') return makeType('int');
      if (init.kind === 'double') return makeType('double');
      if (init.kind === 'string') return makeType('string');
      if (init.kind === 'bool') return makeType('bool');
      return makeType('var');
    }
    if (init.k === 'ArrayLit') return makeType('list', init.items.length ? inferFromInit(init.items[0]) : null, 0);
    if (init.k === 'Template') return makeType('string');
    return makeType('var');
  }

  function isIntType(t) {
    if (!t) return false;
    return t.base === 'int' || t.base === 'long' || t.base === 'short' || t.base === 'byte' || t.base === 'char';
  }
  function isNumType(t) { return isIntType(t) || (t && t.base === 'double'); }

  var ACTIVE_SRC_LANG = 'cpp';

  function dartType(t) {
    t = normalizeType(t);
    if (ACTIVE_SRC_LANG === 'js' && (t.base === 'int' || t.base === 'double' || t.base === 'long')) return 'num';
    if (t.dims > 0) {
      var el = (t.elem && t.elem !== t) ? t.elem : makeType(t.base);
      var inner = dartType(el);
      for (var d = 0; d < t.dims; d++) inner = 'List<' + inner + '>';
      return inner;
    }
    switch (t.base) {
      case 'int': return 'int';
      case 'long': return 'int';
      case 'short': return 'int';
      case 'byte': return 'int';
      case 'double': return 'double';
      case 'float': return 'double';
      case 'bool': return 'bool';
      case 'char': return 'String';
      case 'string': return 'String';
      case 'void': return 'void';
      case 'var': return 'var';
      case 'dynamic': return 'dynamic';
      case 'list': return 'List<' + ((t.elem && t.elem !== t) ? dartType(t.elem) : 'dynamic') + '>';
      case 'set': return 'Set<' + ((t.elem && t.elem !== t) ? dartType(t.elem) : 'dynamic') + '>';
      case 'map': return 'Map<' + (t.elem ? dartType(t.elem) : 'dynamic') + ', dynamic>';
      default: return t.base;
    }
  }

  function defaultValue(t, target) {
    t = normalizeType(t);
    if (target === 'python') {
      switch (t.base) {
        case 'int': case 'long': case 'short': case 'byte': return '0';
        case 'double': case 'float': return '0.0';
        case 'bool': return 'False';
        case 'char': case 'string': return "''";
        case 'list': case 'set': return '[]';
        case 'map': return '{}';
        default: return 'None';
      }
    }
    switch (t.base) {
      case 'int': case 'long': case 'short': case 'byte': return '0';
      case 'double': case 'float': return '0.0';
      case 'bool': return 'false';
      case 'char': case 'string': return "''";
      case 'list': return '[]';
      case 'set': return '<dynamic>{}';
      case 'map': return '{}';
      default: return 'null';
    }
  }

  /* ------------------------------------------------------------------ *
   * parser
   * ------------------------------------------------------------------ */

  function Parser(tokens, opts) {
    this.toks = tokens;
    this.pos = 0;
    this.srcLang = opts.srcLang || 'auto';
    this.className = null;
  }

  Parser.prototype.peek = function (k) {
    var i = this.pos + (k || 0);
    return this.toks[Math.min(i, this.toks.length - 1)];
  };
  Parser.prototype.next = function () { return this.toks[this.pos++]; };
  Parser.prototype.at = function (v) {
    var t = this.peek();
    if (t.t === 'string' || t.t === 'tstring' || t.t === 'num' || t.t === 'comment') return false;
    return t.v === v;
  };
  Parser.prototype.atOp = function (v) { var t = this.peek(); return t.t === 'op' && t.v === v; };
  Parser.prototype.eat = function (v) {
    if (this.at(v)) { this.pos++; return true; }
    return false;
  };
  var TOKEN_TYPES = { ident: 1, num: 1, string: 1, tstring: 1 };
  Parser.prototype.expect = function (v, what) {
    var t = this.peek();
    var ok = TOKEN_TYPES[v] ? t.t === v : t.v === v;
    if (!ok) {
      throw new TranslateError('Expected ' + (TOKEN_TYPES[v] ? 'a name' : '"' + v + '"') + (what ? ' ' + what : '') + ' but found "' + (t.v || 'end of file') + '"', t.line);
    }
    return this.next();
  };
  Parser.prototype.err = function (msg) { throw new TranslateError(msg, this.peek().line); };

  var BOILERPLATE = { ios_base: 1, ios: 1 };

  Parser.prototype.parseProgram = function () {
    var body = [];
    while (this.peek().t !== 'eof') {
      var st = this.parseTopLevel();
      if (st) body.push(st);
    }
    return { k: 'Program', body: body };
  };

  Parser.prototype.parseTopLevel = function () {
    var t = this.peek();
    if (t.t === 'pp') {
      this.next();
      return null;
    }
    if (t.t === 'comment') { this.next(); return { k: 'Comment', text: t.v, block: t.block, line: t.line }; }
    if (t.t === 'ident' && (t.v === 'import' || t.v === 'package' || t.v === 'using' || t.v === 'typedef' || t.v === 'namespace' || t.v === 'include')) {
      while (this.peek().t !== 'eof' && !this.at(';')) this.next();
      this.eat(';');
      return null;
    }
    if (t.t === 'ident' && (t.v === 'class' || t.v === 'interface' || t.v === 'struct' || t.v === 'enum')) {
      if (t.v === 'interface' || t.v === 'enum') this.err('"' + t.v + '" declarations are not supported yet');
      if (t.v === 'struct') this.next();
      return this.parseClass();
    }
    if (t.t === 'ident' && t.v === 'public' && this.peek(1).v === 'class') { this.next(); return this.parseClass(); }
    if (this.looksLikeFunc()) return this.parseFuncDecl();
    if (this.looksLikeDecl()) return this.parseVarDecl(true);
    return this.parseStatement();
  };

  Parser.prototype.looksLikeDecl = function () {
    var t0 = this.peek(), t1 = this.peek(1);
    if (t0.t !== 'ident') return false;
    if (BOILERPLATE[t0.v]) return false;
    if (MODIFIERS[t0.v] && t0.v !== 'const' && t0.v !== 'final' && t0.v !== 'late') return true;
    if (t0.v === 'const' || t0.v === 'final' || t0.v === 'late') {
      return t1.t === 'ident' || t1.t === 'comment';
    }
    if (t0.v === 'var' || t0.v === 'let' || t0.v === 'auto' || t0.v === 'dynamic') return t1.t === 'ident';
    if (t0.v === 'using' || t0.v === 'typedef' || t0.v === 'return' || t0.v === 'new' || t0.v === 'delete') return false;
    if (TYPE_WORDS[t0.v]) {
      if (t1.t === 'ident') return true;
      if (t1.v === '[' || t1.v === '<' || t1.v === '::') return true;
      if ((t1.v === '*' || t1.v === '&') && this.peek(2).t === 'ident') return true;
      return false;
    }
    if (t1.t === 'ident') return true;
    if (t1.v === '[' && this.peek(2).v === ']') return true;
    if (t1.v === '::') return true;
    return false;
  };

  Parser.prototype.looksLikeFunc = function () {
    var i = this.pos;
    while (i < this.toks.length && this.toks[i].t === 'ident' && MODIFIERS[this.toks[i].v]) i++;
    var depth = 0;
    while (i < this.toks.length) {
      var v = this.toks[i].v;
      if (v === ';' || v === '=' || v === '.' || v === '[' || v === '}' || v === '{') return false;
      if (v === '<') { depth++; i++; continue; }
      if (v === '>') { depth--; i++; continue; }
      if (v === '(' && depth === 0) {
        var prev = this.toks[i - 1], prev2 = this.toks[i - 2];
        if (!prev || prev.t !== 'ident') return false;
        if (!prev2) return false;
        if (!(prev2.t === 'ident' || prev2.v === '>' || prev2.v === ']' || prev2.v === '::')) return false;
        var d = 0, j = i;
        while (j < this.toks.length) {
          if (this.toks[j].v === '(') d++;
          else if (this.toks[j].v === ')') { d--; if (d === 0) break; }
          j++;
        }
        var after = this.toks[j + 1];
        return !!after && (after.v === '{' || after.v === ':');
      }
      i++;
    }
    return false;
  };

  Parser.prototype.parseFuncDecl = function () {
    var line = this.peek().line;
    var retType;
    if (this.at('function')) {
      this.next();
      retType = makeType('dynamic');
    } else {
      retType = this.parseType();
    }
    var name = this.expect('ident', 'for the function name').v;
    var params = this.parseParams();
    var body = null;
    if (this.at('{')) body = this.parseBlock();
    else this.eat(';');
    return { k: 'Func', name: name, retType: retType, params: params, body: body, line: line };
  };

  Parser.prototype.parseType = function () {
    var mods = {}, t;
    while (this.peek().t === 'ident' && MODIFIERS[this.peek().v]) {
      mods[this.next().v] = true;
    }
    if (this.peek().t === 'ident' && (this.peek().v === 'unsigned' || this.peek().v === 'signed')) this.next();

    if (this.peek().t !== 'ident') this.err('Expected a type name');
    var base = this.next().v;

    while (this.at('::')) {
      this.next();
      if (this.peek().t === 'ident') base = this.next().v;
    }
    if (base === 'long' && this.peek().v === 'long') { this.next(); }

    var elem = null;
    if (this.at('<')) {
      var depth = 0, inner = [], started = false;
      while (this.peek().t !== 'eof') {
        var tk = this.next();
        if (tk.v === '<') { depth++; if (depth === 1) { started = true; continue; } }
        if (tk.v === '>') { depth--; if (depth === 0) break; }
        if (started && depth >= 1) inner.push(tk);
      }
      if (inner.length) {
        var sub = new Parser(inner.concat([{ t: 'eof', v: '', line: inner[inner.length - 1].line }]), { srcLang: this.srcLang });
        elem = sub.parseType();
      }
    }
    var dims = 0;
    while (this.at('[') && this.peek(1).v === ']') { this.next(); this.next(); dims++; }
    if (this.at('*')) this.err('Pointers are not supported by the built-in translator');
    if (this.at('&')) this.err('References are not supported by the built-in translator');
    if (dims > 0 && !elem) elem = makeType(base);
    if (elem) elem = normalizeType(elem);

    t = normalizeType(makeType(base, elem, dims));
    t.mods = mods;
    return t;
  };

  Parser.prototype.parseVarDecl = function (needSemi) {
    var line = this.peek().line;
    var type;
    var t0 = this.peek(), t1 = this.peek(1), t2 = this.peek(2);
    var inferred = (t0.v === 'var' || t0.v === 'let' || t0.v === 'const' || t0.v === 'auto' || t0.v === 'final' || t0.v === 'dynamic');
    if (inferred && t1.t === 'ident' && (t2.v === '=' || t2.v === ';' || t2.v === ',')) {
      this.next();
      type = makeType(t0.v === 'const' || t0.v === 'final' ? 'final' : 'var');
    } else {
      type = this.parseType();
    }
    var decls = [];

    while (true) {
      if (this.peek().t !== 'ident') this.err('Expected a variable name');
      var name = this.next().v;
      var dims = type.dims;
      var sizeExpr = null;
      while (this.at('[')) {
        this.next();
        if (this.at(']')) { dims++; this.next(); }
        else { sizeExpr = this.parseExpression(); dims++; this.expect(']'); }
      }
      var init = null;
      if (this.at('(')) {
        var cargs = this.parseArgs();
        init = { k: 'New', type: makeType(type.base, type.elem, dims), args: cargs, line: line };
      } else if (this.at('=')) {
        this.next();
        init = this.parseAssignExpr();
      }
      var declType = makeType(type.base, type.elem || (dims > 0 ? makeType(type.base) : null), dims);
      if ((type.base === 'var' || type.base === 'final') && init) declType = inferFromInit(init);
      decls.push({ name: name, type: declType, sizeExpr: sizeExpr, init: init, line: line });
      if (this.at(',')) { this.next(); continue; }
      break;
    }
    if (needSemi) this.expect(';', 'after the declaration');
    return { k: 'VarDecl', decls: decls, line: line };
  };

  Parser.prototype.parseClass = function () {
    var line = this.peek().line;
    this.expect('class');
    var name = this.expect('ident', 'after "class"').v;
    var ext = null;
    if (this.at('extends')) { this.next(); ext = this.expect('ident').v; }
    if (this.at('implements')) {
      this.next();
      while (this.peek().t === 'ident' || this.at(',')) this.next();
    }
    this.expect('{');
    var prevClass = this.className;
    this.className = name;
    var fields = [], methods = [], ctor = null;

    while (!this.at('}') && this.peek().t !== 'eof') {
      if (this.peek().t === 'comment') {
        var ct = this.next();
        fields.push({ k: 'Comment', text: ct.v, block: ct.block, line: ct.line });
        continue;
      }
      var memberStatic = false;
      while (this.peek().t === 'ident' && MODIFIERS[this.peek().v] && this.peek(1).t === 'ident' && this.peek(1).v !== '(') {
        if (this.peek().v === 'static') memberStatic = true;
        this.next();
      }
      if (this.at('@')) { this.next(); this.next(); continue; }
      if ((this.peek().v === 'public' || this.peek().v === 'private' || this.peek().v === 'protected') && this.peek(1).v === ':') {
        this.next(); this.next(); continue;
      }
      if (this.peek().t === 'ident' && this.peek().v === name && this.peek(1).v === '(') {
        var savedPos = this.pos;
        this.next();
        var params = this.parseParams();
        if (this.at('{')) {
          var body = this.parseBlock();
          ctor = { k: 'Ctor', name: name, params: params, body: body, line: line };
          continue;
        } else {
          this.pos = savedPos;
        }
      }
      if (this.peek().t === 'ident' && this.peek().v === 'constructor' && this.peek(1).v === '(') {
        this.next();
        var cparams = this.parseParams();
        var cbody = this.parseBlock();
        ctor = { k: 'Ctor', name: name, params: cparams, body: cbody, line: line };
        continue;
      }
      if (this.peek().t === 'ident' && this.peek().v === 'static' && this.peek(1).v === '{') {
        this.next(); this.parseBlock(); continue;
      }
      if (this.looksLikeDecl()) {
        var isMethod = this.isMethodAhead();
        if (isMethod) {
          var mline = this.peek().line;
          var retType = this.parseType();
          var mname = this.expect('ident', 'for the method name').v;
          var mparams = this.parseParams();
          var mbody = this.at('{') ? this.parseBlock() : null;
          if (!mbody) { this.eat(';'); }
          methods.push({ k: 'Func', name: mname, retType: retType, params: mparams, body: mbody, line: mline, isStatic: memberStatic });
        } else {
          var vd = this.parseVarDecl(true);
          fields.push(vd);
        }
        continue;
      }
      if (this.at(';')) { this.next(); continue; }
      var st = this.parseStatement();
      if (st) methods.push({ k: 'InitBlock', body: st, line: st.line });
    }
    this.expect('}');
    this.eat(';');
    this.className = prevClass;
    return { k: 'Class', name: name, ext: ext, fields: fields, methods: methods, ctor: ctor, line: line };
  };

  Parser.prototype.isMethodAhead = function () {
    var i = this.pos, depth = 0;
    while (i < this.toks.length) {
      var t = this.toks[i];
      if (t.v === '(') { depth++; }
      else if (t.v === ')') {
        depth--;
        if (depth === 0) {
          var nx = this.toks[i + 1];
          return nx && (nx.v === '{' || nx.v === ';' || nx.v === ':');
        }
      } else if (t.v === ';' || t.v === '{' || t.v === '=') {
        return false;
      }
      i++;
    }
    return false;
  };

  Parser.prototype.parseParams = function () {
    this.expect('(');
    var params = [];
    while (!this.at(')')) {
      if (this.peek().t === 'eof') this.err('Unclosed parameter list');
      if (this.at(',')) { this.next(); continue; }
      var ptype = null, pname = null;
      if (this.peek().t === 'ident' && (this.peek(1).v === '[' || this.peek(1).v === '<' || this.peek(1).v === '::')) {
        ptype = this.parseType();
        pname = this.expect('ident', 'for the parameter name').v;
      } else if (this.peek().t === 'ident' && this.peek(1).t === 'ident') {
        ptype = this.parseType();
        pname = this.next().v;
      } else if (this.peek().t === 'ident' && (this.peek(1).v === ':' || this.peek(1).v === '=')) {
        pname = this.next().v;
        if (this.at(':')) { this.next(); ptype = this.parseType(); }
      } else if (this.peek().t === 'ident') {
        pname = this.next().v;
      } else {
        this.err('Could not read a parameter');
      }
      var pdef = null;
      if (this.at('=')) { this.next(); pdef = this.parseAssignExpr(); }
      params.push({ name: pname, type: ptype, def: pdef });
      if (this.at(',')) this.next();
    }
    this.expect(')');
    return params;
  };

  Parser.prototype.parseBlock = function () {
    var line = this.peek().line;
    this.expect('{');
    var body = [];
    while (!this.at('}') && this.peek().t !== 'eof') {
      var st = this.parseStatement();
      if (st) body.push(st);
    }
    this.expect('}');
    return { k: 'Block', body: body, line: line };
  };

  Parser.prototype.parseStatement = function () {
    var t = this.peek();
    if (t.t === 'eof') this.err('Unexpected end of file');
    if (t.t === 'comment') { this.next(); return { k: 'Comment', text: t.v, block: t.block, line: t.line }; }
    if (t.t === 'pp') { this.next(); return null; }

    if (this.at('{')) return this.parseBlock();

    if (t.t === 'ident') {
      switch (t.v) {
        case 'if': return this.parseIf();
        case 'while': return this.parseWhile();
        case 'do': return this.parseDo();
        case 'for': return this.parseFor();
        case 'switch': return this.parseSwitch();
        case 'return': {
          this.next();
          var val = null;
          if (!this.at(';')) val = this.parseExpression();
          this.expect(';');
          return { k: 'Return', value: val, line: t.line };
        }
        case 'break': this.next(); this.expect(';'); return { k: 'Break', line: t.line };
        case 'continue': this.next(); this.expect(';'); return { k: 'Continue', line: t.line };
        case 'try': return this.parseTry();
        case 'throw': {
          this.next();
          var ex = this.parseExpression();
          this.expect(';');
          return { k: 'Throw', value: ex, line: t.line };
        }
        case 'class': return this.parseClass();
        case 'delete': this.next(); this.parseExpression(); this.expect(';'); return null;
        case 'cout': case 'cerr': case 'clog': return this.parseStreamOut();
        case 'cin': return this.parseStreamIn();
        case 'endl': this.next(); this.eat(';'); return null;
        case 'using': case 'typedef': case 'import': case 'package': {
          while (this.peek().t !== 'eof' && !this.at(';')) this.next();
          this.eat(';');
          return null;
        }
        case 'std': {
          if (this.peek(1).v === '::') {
            var save = this.pos;
            this.next(); this.next();
            if (this.at('cout') || this.at('cerr')) return this.parseStreamOut();
            if (this.at('cin')) return this.parseStreamIn();
            this.pos = save;
          }
          break;
        }
        default: break;
      }
      if (BOILERPLATE[t.v]) {
        while (this.peek().t !== 'eof' && !this.at(';')) this.next();
        this.eat(';');
        return null;
      }
      if (t.v === 'cin' && this.peek(1).v === '.') {
        while (this.peek().t !== 'eof' && !this.at(';')) this.next();
        this.eat(';');
        return null;
      }
    }

    if (this.looksLikeFunc()) return this.parseFuncDecl();
    if (this.looksLikeDecl()) return this.parseVarDecl(true);

    var line = this.peek().line;
    var expr = this.parseExpression();
    this.expect(';', 'at the end of the statement');
    return { k: 'ExprStmt', expr: expr, line: line };
  };

  Parser.prototype.parseIf = function () {
    var line = this.next().line;
    this.expect('(');
    var test = this.parseExpression();
    this.expect(')');
    var cons = this.parseStatement();
    var alt = null;
    if (this.at('else')) {
      this.next();
      alt = this.parseStatement();
    }
    return { k: 'If', test: test, cons: cons, alt: alt, line: line };
  };

  Parser.prototype.parseWhile = function () {
    var line = this.next().line;
    this.expect('(');
    var test = this.parseExpression();
    this.expect(')');
    var body = this.parseStatement();
    return { k: 'While', test: test, body: body, line: line };
  };

  Parser.prototype.parseDo = function () {
    var line = this.next().line;
    var body = this.parseStatement();
    this.expect('while');
    this.expect('(');
    var test = this.parseExpression();
    this.expect(')');
    this.expect(';');
    return { k: 'DoWhile', test: test, body: body, line: line };
  };

  Parser.prototype.parseFor = function () {
    var line = this.next().line;
    this.expect('(');

    var depth = 0, i = this.pos, sep = null;
    while (i < this.toks.length) {
      var tk = this.toks[i];
      if (tk.v === '(' || tk.v === '[' || tk.v === '{') depth++;
      else if (tk.v === ')' || tk.v === ']' || tk.v === '}') { if (depth === 0) break; depth--; }
      else if (depth === 0 && tk.v === ';') break;
      else if (depth === 0 && (tk.v === ':' || tk.v === 'of' || tk.v === 'in')) { sep = i; break; }
      i++;
    }

    if (sep !== null) {
      var head = [];
      while (this.pos < sep) head.push(this.next());
      var sepTok = this.next().v;
      var iter = this.parseExpression();
      this.expect(')');
      var body = this.parseStatement();
      var vType = null, vName = null;
      if (head.length >= 1 && head[head.length - 1].t === 'ident') {
        vName = head[head.length - 1].v;
        if (head.length > 1) {
          var tp = head.slice(0, head.length - 1).filter(function (x) { return x.v !== 'const' && x.v !== 'final' && x.v !== 'let' && x.v !== 'var'; });
          if (tp.length) {
            var sub = new Parser(tp.concat([{ t: 'eof', v: '', line: line }]), { srcLang: this.srcLang });
            vType = sub.parseType();
          }
        }
      } else {
        this.err('Could not read the loop variable');
      }
      return { k: 'ForIn', kind: sepTok, varName: vName, varType: vType, iter: iter, body: body, line: line };
    }

    var init = null;
    if (!this.at(';')) {
      if (this.looksLikeDecl()) init = this.parseVarDecl(false);
      else init = { k: 'ExprStmt', expr: this.parseExpression(), line: line };
    }
    this.expect(';');
    var test = this.at(';') ? null : this.parseExpression();
    this.expect(';');
    var update = this.at(')') ? null : this.parseExpression();
    this.expect(')');
    var fbody = this.parseStatement();
    return { k: 'For', init: init, test: test, update: update, body: fbody, line: line };
  };

  Parser.prototype.parseSwitch = function () {
    var line = this.next().line;
    this.expect('(');
    var disc = this.parseExpression();
    this.expect(')');
    this.expect('{');
    var cases = [];
    while (!this.at('}') && this.peek().t !== 'eof') {
      if (this.at('case')) {
        this.next();
        var test = this.parseExpression();
        this.expect(':');
        cases.push({ test: test, body: [], line: this.peek().line });
      } else if (this.at('default')) {
        this.next();
        this.expect(':');
        cases.push({ test: null, body: [], line: this.peek().line });
      } else {
        if (!cases.length) this.err('Statement before the first "case" in a switch');
        var st = this.parseStatement();
        if (st) cases[cases.length - 1].body.push(st);
      }
    }
    this.expect('}');
    return { k: 'Switch', disc: disc, cases: cases, line: line };
  };

  Parser.prototype.parseTry = function () {
    var line = this.next().line;
    var body = this.parseBlock();
    var catches = [], finalizer = null;
    while (this.at('catch')) {
      this.next();
      var name = null, ctype = null;
      if (this.at('(')) {
        this.next();
        if (this.peek().t === 'ident' && this.peek(1).t === 'ident') { ctype = this.parseType(); name = this.next().v; }
        else if (this.peek().t === 'ident') { name = this.next().v; }
        this.expect(')');
      }
      var cbody = this.parseBlock();
      catches.push({ name: name, type: ctype, body: cbody });
    }
    if (this.at('finally')) { this.next(); finalizer = this.parseBlock(); }
    return { k: 'Try', body: body, catches: catches, finalizer: finalizer, line: line };
  };

  Parser.prototype.parseStreamOut = function () {
    var line = this.peek().line;
    if (this.at('std')) { this.next(); this.expect('::'); }
    this.next();
    var parts = [];
    while (this.at('<<')) {
      this.next();
      parts.push(this.parseBinary(11));
    }
    this.expect(';');
    return { k: 'Print', parts: parts, line: line };
  };

  Parser.prototype.parseStreamIn = function () {
    var line = this.peek().line;
    if (this.at('std')) { this.next(); this.expect('::'); }
    this.next();
    var targets = [];
    while (this.at('>>')) {
      this.next();
      targets.push(this.parseUnary());
    }
    this.expect(';');
    return { k: 'Read', targets: targets, line: line };
  };

  /* ------------------------------------------------------------------ *
   * expressions
   * ------------------------------------------------------------------ */

  var BIN_PREC = {
    '??': 2,
    '||': 3,
    '&&': 4,
    '|': 5,
    '^': 6,
    '&': 7,
    '==': 8, '!=': 8, '===': 8, '!==': 8,
    '<': 9, '>': 9, '<=': 9, '>=': 9,
    '<<': 10, '>>': 10,
    '+': 11, '-': 11,
    '*': 12, '/': 12, '%': 12
  };

  var ASSIGN_OPS = { '=': 1, '+=': 1, '-=': 1, '*=': 1, '/=': 1, '%=': 1, '&=': 1, '|=': 1, '^=': 1, '<<=': 1, '>>=': 1 };

  Parser.prototype.parseExpression = function () {
    return this.parseAssignExpr();
  };

  Parser.prototype.parseAssignExpr = function () {
    var line = this.peek().line;
    var left = this.parseTernary();
    var t = this.peek();
    if (t.t === 'op' && ASSIGN_OPS[t.v]) {
      this.next();
      var value = this.parseAssignExpr();
      return { k: 'Assign', op: t.v, target: left, value: value, line: line };
    }
    return left;
  };

  Parser.prototype.parseTernary = function () {
    var line = this.peek().line;
    var test = this.parseBinary(2);
    if (this.at('?')) {
      this.next();
      var cons = this.parseAssignExpr();
      this.expect(':');
      var alt = this.parseAssignExpr();
      return { k: 'Cond', test: test, cons: cons, alt: alt, line: line };
    }
    return test;
  };

  Parser.prototype.parseBinary = function (minPrec) {
    var left = this.parseUnary();
    while (true) {
      var t = this.peek();
      if (t.t !== 'op') break;
      var prec = BIN_PREC[t.v];
      if (prec === undefined || prec < minPrec) break;
      this.next();
      var right = this.parseBinary(prec + 1);
      left = { k: 'Binary', op: t.v, left: left, right: right, line: t.line };
    }
    return left;
  };

  Parser.prototype.parseUnary = function () {
    var t = this.peek();
    var line = t.line;

    if (t.t === 'op' && (t.v === '!' || t.v === '-' || t.v === '+' || t.v === '~' || t.v === '++' || t.v === '--')) {
      this.next();
      var arg = this.parseUnary();
      if (t.v === '++' || t.v === '--') return { k: 'Update', op: t.v, arg: arg, prefix: true, line: line };
      return { k: 'Unary', op: t.v, arg: arg, line: line };
    }

    if (t.t === 'ident' && t.v === 'new') {
      this.next();
      var ntype = this.parseType();
      if (this.at('[')) {
        this.next();
        var size = null;
        if (!this.at(']')) size = this.parseExpression();
        this.expect(']');
        if (this.at('{')) {
          var lit = this.parseArrayLiteral();
          return { k: 'NewArray', type: ntype, size: size, init: lit, line: line };
        }
        return { k: 'NewArray', type: ntype, size: size, init: null, line: line };
      }
      var args = [];
      if (this.at('(')) args = this.parseArgs();
      return { k: 'New', type: ntype, args: args, line: line };
    }

    if (t.t === 'op' && t.v === '(') {
      var castType = this.tryCast();
      if (castType) {
        var inner = this.parseUnary();
        return { k: 'Cast', type: castType, expr: inner, line: line };
      }
    }

    return this.parsePostfix();
  };

  Parser.prototype.tryCast = function () {
    var save = this.pos;
    var t = this.peek();
    if (t.v !== '(') return null;
    var nx = this.peek(1), nx2 = this.peek(2), nx3 = this.peek(3);
    var isTypeLike = nx && nx.t === 'ident' && (TYPE_WORDS[nx.v] || nx.v === 'long');
    if (!isTypeLike) return null;
    if (nx2 && nx2.v === ')' && nx3 && (nx3.t === 'ident' || nx3.t === 'num' || nx3.v === '(' || nx3.v === '-')) {
      this.next(); // (
      var ty = this.parseType();
      if (!this.at(')')) { this.pos = save; return null; }
      this.next();
      return ty;
    }
    this.pos = save;
    return null;
  };

  Parser.prototype.parseArgs = function () {
    this.expect('(');
    var args = [];
    while (!this.at(')')) {
      if (this.peek().t === 'eof') this.err('Unclosed argument list');
      if (this.at(',')) { this.next(); continue; }
      args.push(this.parseAssignExpr());
      if (this.at(',')) this.next();
    }
    this.expect(')');
    return args;
  };

  Parser.prototype.parseArrayLiteral = function () {
    var line = this.peek().line;
    this.expect('{');
    var items = [];
    while (!this.at('}')) {
      if (this.peek().t === 'eof') this.err('Unclosed array initialiser');
      if (this.at(',')) { this.next(); continue; }
      if (this.at('{')) { items.push(this.parseArrayLiteral()); continue; }
      items.push(this.parseAssignExpr());
      if (this.at(',')) this.next();
    }
    this.expect('}');
    return { k: 'ArrayLit', items: items, line: line };
  };

  Parser.prototype.parsePostfix = function () {
    var node = this.parsePrimary();
    while (true) {
      if (this.at('.')) {
        var line = this.next().line;
        if (this.peek().t !== 'ident') this.err('Expected a member name after "."');
        var name = this.next().v;
        node = { k: 'Member', obj: node, name: name, line: line };
        continue;
      }
      if (this.at('[')) {
        var iline = this.next().line;
        var idx = this.parseExpression();
        this.expect(']');
        node = { k: 'Index', obj: node, index: idx, line: iline };
        continue;
      }
      if (this.at('(')) {
        var cline = this.peek().line;
        var cargs = this.parseArgs();
        node = { k: 'Call', callee: node, args: cargs, line: cline };
        continue;
      }
      if (this.at('++') || this.at('--')) {
        var op = this.next().v;
        node = { k: 'Update', op: op, arg: node, prefix: false, line: node.line };
        continue;
      }
      break;
    }
    return node;
  };

  Parser.prototype.parsePrimary = function () {
    var t = this.peek();
    var line = t.line;

    if (t.t === 'num') {
      this.next();
      var raw = t.v.replace(/_/g, '');
      var isFloat = /[.eE]/.test(raw) || /[dDfF]$/.test(raw);
      var cleaned = raw.replace(/[fFlLuUdD]$/, '');
      if (/^0[xX]/.test(cleaned)) return { k: 'Lit', kind: 'int', value: String(parseInt(cleaned, 16)), raw: t.v, line: line };
      if (/^0[bB]/.test(cleaned)) return { k: 'Lit', kind: 'int', value: String(parseInt(cleaned.slice(2), 2)), raw: t.v, line: line };
      if (isFloat) return { k: 'Lit', kind: 'double', value: String(parseFloat(cleaned)), raw: t.v, line: line };
      return { k: 'Lit', kind: 'int', value: cleaned, raw: t.v, line: line };
    }
    if (t.t === 'string') {
      this.next();
      if (t.q === "'" && t.v.length === 1) return { k: 'Lit', kind: 'char', value: t.v, raw: t.raw, line: line };
      return { k: 'Lit', kind: 'string', value: t.v, raw: t.raw, line: line };
    }
    if (t.t === 'tstring') {
      this.next();
      return { k: 'Template', parts: t.parts, line: line };
    }
    if (t.t === 'ident') {
      if (t.v === 'true' || t.v === 'false') { this.next(); return { k: 'Lit', kind: 'bool', value: t.v, line: line }; }
      if (t.v === 'null' || t.v === 'NULL' || t.v === 'nil' || t.v === 'None' || t.v === 'nullptr') { this.next(); return { k: 'Lit', kind: 'null', value: 'null', line: line }; }
      if (t.v === 'sizeof') this.err('"sizeof" is not supported by the built-in translator');
      this.next();
      return { k: 'Ident', name: t.v, line: line };
    }
    if (this.at('(')) {
      this.next();
      var e = this.parseExpression();
      this.expect(')');
      return e;
    }
    if (this.at('[')) {
      this.next();
      var items = [];
      while (!this.at(']')) {
        if (this.peek().t === 'eof') this.err('Unclosed list literal');
        if (this.at(',')) { this.next(); continue; }
        items.push(this.parseAssignExpr());
        if (this.at(',')) this.next();
      }
      this.expect(']');
      return { k: 'ArrayLit', items: items, line: line };
    }
    if (this.at('{')) return this.parseArrayLiteral();

    this.err('Unexpected "' + (t.v || 'end of file') + '"');
  };

  /* ------------------------------------------------------------------ *
   * normalisation: Java/C++ "main" becomes top-level code
   * ------------------------------------------------------------------ */

  function normalize(ast) {
    var out = { k: 'Program', body: [], line: 1 };
    var hoisted = [];

    function flattenClass(cls) {
      var keepFields = [], keepMethods = [];
      for (var i = 0; i < cls.fields.length; i++) {
        var f = cls.fields[i];
        if (f.k === 'Comment') { keepFields.push(f); continue; }
        var allStatic = f.decls.every(function (d) { return f.static; });
        keepFields.push(f);
      }
      for (var j = 0; j < cls.methods.length; j++) {
        var m = cls.methods[j];
        if (m.k !== 'Func') { keepMethods.push(m); continue; }
        if (m.name === 'main' && m.isStatic) {
          hoisted.push({ k: 'Main', body: m.body, line: m.line });
          continue;
        }
        if (m.isStatic) {
          hoisted.push({ k: 'Func', name: m.name, retType: m.retType, params: m.params, body: m.body, line: m.line });
          continue;
        }
        keepMethods.push(m);
      }
      var hasInstanceMembers = keepMethods.length > 0 || cls.ctor;
      var realFields = keepFields.filter(function (f) { return f.k !== 'Comment'; });
      if (!hasInstanceMembers && !realFields.length) {
        // class existed only to hold main(): drop it, keep the comments
        keepFields.forEach(function (f) { if (f.k === 'Comment') out.body.push(f); });
        return;
      }
      out.body.push({ k: 'Class', name: cls.name, ext: cls.ext, fields: keepFields, methods: keepMethods, ctor: cls.ctor, line: cls.line });
    }

    for (var i = 0; i < ast.body.length; i++) {
      var st = ast.body[i];
      if (st.k === 'Class') { flattenClass(st); continue; }
      if (st.k === 'Func' && st.name === 'main') { hoisted.push({ k: 'Main', body: st.body, line: st.line }); continue; }
      out.body.push(st);
    }
    for (var h = 0; h < hoisted.length; h++) {
      if (hoisted[h].k === 'Main') out.body.push(hoisted[h]);
      else out.body.push(hoisted[h]);
    }
    return out;
  }

  /* ------------------------------------------------------------------ *
   * emitter
   * ------------------------------------------------------------------ */

  function Emitter(ast, opts) {
    this.ast = normalize(ast);
    this.t = opts.target;
    this.srcLang = opts.srcLang;
    this.lines = [];
    this.ind = 0;
    this.notes = [];
    this.warnings = [];
    this.helpers = {};
    this.scopes = [];
    this.funcs = new Map();
    this.classes = new Map();
    this.classCtx = null;
    this.main = null;
    this.funcDepth = 0;
    this.bodyCtx = null;
    this.intIndexVars = {};
  }

  Emitter.prototype.note = function (line, text) {
    for (var i = 0; i < this.notes.length; i++) {
      if (this.notes[i].line === line && this.notes[i].text === text) return;
    }
    this.notes.push({ line: line, text: text });
  };
  Emitter.prototype.warn = function (line, text) {
    for (var i = 0; i < this.warnings.length; i++) {
      if (this.warnings[i].line === line && this.warnings[i].text === text) return;
    }
    this.warnings.push({ line: line, text: text });
  };

  Emitter.prototype.w = function (text) {
    this.lines.push(text === '' ? '' : new Array(this.ind + 1).join('    ') + text);
  };
  Emitter.prototype.blank = function () {
    if (this.lines.length && this.lines[this.lines.length - 1] !== '') this.lines.push('');
  };

  Emitter.prototype.pushScope = function (map) { this.scopes.push(map || new Map()); };
  Emitter.prototype.popScope = function () { this.scopes.pop(); };

  Emitter.prototype.lookup = function (name) {
    for (var i = this.scopes.length - 1; i >= 0; i--) {
      if (this.scopes[i].has(name)) return this.scopes[i].get(name);
    }
    if (this.classCtx && this.classCtx.fields.has(name)) return this.classCtx.fields.get(name);
    return null;
  };
  Emitter.prototype.lookupLocal = function (name) {
    for (var i = this.scopes.length - 1; i >= 0; i--) {
      if (this.scopes[i].has(name)) return this.scopes[i].get(name);
    }
    return null;
  };

  /* collect declarations so expressions can be typed */
  Emitter.prototype.preScan = function (body) {
    var self = this;
    var scope = this.scopes[this.scopes.length - 1];
    function walk(node) {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) { node.forEach(walk); return; }
      if (node.k === 'VarDecl') {
        node.decls.forEach(function (d) {
          if (!scope.has(d.name)) scope.set(d.name, d.type);
        });
      }
      if (node.k === 'Index' && node.index && node.index.k === 'Ident') {
        self.intIndexVars[node.index.name] = true;
      }
      if (node.k === 'ForIn' && node.varName) {
        var it = self.typeOf(node.iter);
        if (it && it.elem) scope.set(node.varName, it.elem);
      }
      Object.keys(node).forEach(function (key) {
        if (key === 'k' || key === 'line' || key === 'type' || key === 'kind' || key === 'name' || key === 'op') return;
        var v = node[key];
        if (v && typeof v === 'object') walk(v);
      });
    }
    body.forEach(walk);
  };

  Emitter.prototype.collectDecls = function () {
    var body = this.ast.body;
    for (var i = 0; i < body.length; i++) {
      var st = body[i];
      if (st.k === 'Func') this.funcs.set(st.name, st);
      if (st.k === 'Class') {
        var fields = new Map();
        st.fields.forEach(function (f) {
          if (f.k === 'VarDecl') f.decls.forEach(function (d) { fields.set(d.name, d.type); });
        });
        this.classes.set(st.name, { node: st, fields: fields });
        st.methods.forEach(function (m) { if (m.k === 'Func') m.isMethod = true; });
      }
    }
  };

  /* ---------------------------------------------------------------- *
   * statements
   * ---------------------------------------------------------------- */

  Emitter.prototype.emitProgram = function () {
    this.collectDecls();
    this.pushScope();
    var body = this.ast.body;

    for (var i = 0; i < body.length; i++) if (body[i].k === 'VarDecl') this.preScan([body[i]]);

    var py = this.t === 'python';
    var classes = body.filter(function (s) { return s.k === 'Class'; });
    var funcs = body.filter(function (s) { return s.k === 'Func'; });
    var main = body.filter(function (s) { return s.k === 'Main'; });
    var rest = body.filter(function (s) {
      return s.k !== 'Class' && s.k !== 'Func' && s.k !== 'Main';
    });

    this.hasMain = main.length > 0;
    main.forEach(function (m) { this.preScan(m.body.body); }, this);
    this.preScan(rest);

    if (py) {
      classes.forEach(function (c, idx) { this.emitClass(c); if (idx < classes.length - 1) this.blank(); }, this);
      if (classes.length) this.blank();
      funcs.forEach(function (f, idx) { this.emitFunc(f, 0); if (idx < funcs.length - 1) this.blank(); }, this);
      if (funcs.length) this.blank();
      this.emitStatements(rest, 0);
      main.forEach(function (m) { this.emitBlockBody(m.body.body, 0); }, this);
    } else {
      classes.forEach(function (c, idx) { this.emitClass(c); this.blank(); }, this);
      funcs.forEach(function (f) { this.emitFunc(f, 0); this.blank(); }, this);
      var top = rest.slice();
      var mainStatements = [];
      top.forEach(function (s) {
        if (s.k === 'VarDecl') this.preScan([s]);
      }, this);
      this.w('void main() {');
      this.ind++;
      this.emitStatements(top, 0);
      main.forEach(function (m) { this.emitBlockBody(m.body.body, 0); }, this);
      this.ind--;
      this.w('}');
    }

    return this.finish();
  };

  Emitter.prototype.emitStatements = function (list, depth) {
    var self = this;
    var prev = this.bodyCtx;
    list.forEach(function (s, i) {
      if (!s) return;
      self.bodyCtx = { list: list, index: i };
      self.emitStmt(s, depth);
    });
    this.bodyCtx = prev;
  };

  function varEvents(node, name, out) {
    if (!node || typeof node !== 'object') return out;
    if (Array.isArray(node)) { node.forEach(function (n) { varEvents(n, name, out); }); return out; }
    switch (node.k) {
      case 'Assign':
        varEvents(node.value, name, out);
        if (node.op !== '=') out.push('read');
        if (node.target.k === 'Ident' && node.target.name === name) out.push('write');
        else if (node.target.k === 'Member' && node.target.name === name) out.push('write');
        else varEvents(node.target, name, out);
        return out;
      case 'Update':
        if (node.arg.k === 'Ident' && node.arg.name === name) { out.push('read'); out.push('write'); return out; }
        varEvents(node.arg, name, out);
        return out;
      case 'Ident':
        if (node.name === name) out.push('read');
        return out;
      case 'VarDecl':
        node.decls.forEach(function (d) { if (d.name === name) out.push('write'); varEvents(d.init, name, out); });
        return out;
      case 'Read':
        node.targets.forEach(function (t) { if (t.k === 'Ident' && t.name === name) out.push('write'); });
        return out;
      case 'For':
        if (node.init) varEvents(node.init, name, out);
        if (node.test) varEvents(node.test, name, out);
        if (node.update) varEvents(node.update, name, out);
        varEvents(node.body, name, out);
        return out;
      default:
        Object.keys(node).forEach(function (k) {
          if (k === 'k' || k === 'line' || k === 'type' || k === 'kind' || k === 'name' || k === 'op') return;
          var v = node[k];
          if (v && typeof v === 'object') varEvents(v, name, out);
        });
        return out;
    }
  }

  Emitter.prototype.needsDefault = function (name) {
    var ctx = this.bodyCtx;
    if (!ctx) return true;
    var ev = [];
    for (var i = ctx.index + 1; i < ctx.list.length; i++) varEvents(ctx.list[i], name, ev);
    if (!ev.length) return false;
    return ev[0] !== 'write';
  };

  Emitter.prototype.emitBlockBody = function (list, depth) {
    this.emitStatements(list, depth);
  };

  Emitter.prototype.emitStmt = function (node, depth) {
    var py = this.t === 'python';
    switch (node.k) {
      case 'Comment': {
        if (py) {
          var text = node.text;
          if (node.block) {
            var inner = text.replace(/^\/\*+/, '').replace(/\*+\/$/, '');
            inner.split('\n').forEach(function (ln) {
              var clean = ln.replace(/^\s*\*\s?/, '').trim();
              this.w(clean ? '# ' + clean : '#');
            }, this);
          } else {
            this.w('# ' + text.replace(/^\/\/\s?/, ''));
          }
        } else {
          node.text.split('\n').forEach(function (ln) { this.w(ln.trim()); }, this);
        }
        return;
      }
      case 'Block':
        this.emitBlockBody(node.body, depth);
        return;
      case 'VarDecl':
        this.emitVarDecl(node, depth);
        return;
      case 'ExprStmt':
        this.emitExprStmt(node, depth);
        return;
      case 'Print':
        this.emitPrint(node, depth);
        return;
      case 'Read':
        this.emitRead(node, depth);
        return;
      case 'If':
        this.emitIf(node, depth);
        return;
      case 'While':
        if (py) {
          this.w('while ' + this.ex(node.test, 0) + ':');
          this.emitBody(node.body, depth);
        } else {
          this.w('while (' + this.ex(node.test, 0) + ') {');
          this.emitBody(node.body, depth);
          this.w('}');
        }
        return;
      case 'DoWhile':
        if (py) {
          this.w('while True:');
          this.emitBody(node.body, depth);
          this.ind++;
          this.w('if not ' + this.wrapNot(node.test) + ':');
          this.ind++;
          this.w('break');
          this.ind -= 2;
        } else {
          this.w('do {');
          this.emitBody(node.body, depth);
          this.w('} while (' + this.ex(node.test, 0) + ');');
        }
        return;
      case 'For':
        this.emitFor(node, depth);
        return;
      case 'ForIn':
        if (py) {
          this.w('for ' + node.varName + ' in ' + this.ex(node.iter, 0) + ':');
          if (node.varType) this.scopes[this.scopes.length - 1].set(node.varName, node.varType);
          this.emitBody(node.body, depth);
        } else {
          var vname = node.varName;
          this.w('for (final ' + vname + ' in ' + this.ex(node.iter, 0) + ') {');
          this.emitBody(node.body, depth);
          this.w('}');
        }
        return;
      case 'Switch':
        this.emitSwitch(node, depth);
        return;
      case 'Return':
        if (this.funcDepth === 0) { this.note(node.line, 'The closing "return 0;" of main was dropped: there is no main function to return from in the new file.'); return; }
        if (py) this.w(node.value ? 'return ' + this.ex(node.value, 0) : 'return');
        else this.w(node.value ? 'return ' + this.ex(node.value, 0) + ';' : 'return;');
        return;
      case 'Break': this.w('break' + (py ? '' : ';')); return;
      case 'Continue': this.w('continue' + (py ? '' : ';')); return;
      case 'Throw':
        if (py) this.w('raise ' + this.ex(node.value, 0));
        else this.w('throw ' + this.ex(node.value, 0) + ';');
        return;
      case 'Try': this.emitTry(node, depth); return;
      case 'Func': this.emitFunc(node, depth); return;
      case 'Class': this.emitClass(node); return;
      case 'Main':
        this.emitBlockBody(node.body.body, depth);
        return;
      default:
        throw new TranslateError('Cannot translate this statement', node.line);
    }
  };

  Emitter.prototype.emitBody = function (body, depth) {
    var py = this.t === 'python';
    var isBlock = body && body.k === 'Block';
    if (py) {
      this.ind++;
      if (isBlock) {
        if (!body.body.length) this.w('pass');
        this.emitBlockBody(body.body, depth + 1);
      } else {
        this.emitStmt(body, depth + 1);
      }
      this.ind--;
    } else {
      this.ind++;
      if (isBlock) {
        if (!body.body.length) this.w('// empty');
        this.emitBlockBody(body.body, depth + 1);
      } else {
        this.emitStmt(body, depth + 1);
      }
      this.ind--;
    }
  };

  Emitter.prototype.wrapNot = function (test) {
    var s = this.ex(test, 0);
    if (test.k === 'Binary' && (test.op === '==' || test.op === '!=' || test.op === '<' || test.op === '>' || test.op === '<=' || test.op === '>=')) return s;
    if (test.k === 'Call' || test.k === 'Ident' || test.k === 'Member') return s;
    return '(' + s + ')';
  };

  Emitter.prototype.emitVarDecl = function (node, depth) {
    var py = this.t === 'python';
    var self = this;
    node.decls.forEach(function (d) {
      var t = d.type;
      var scope = self.scopes[self.scopes.length - 1];
      if (self.isScannerType(t)) {
        self.note(d.line, 'The ' + self.srcLangName() + ' input reader (' + d.name + ') is not needed in ' + (py ? 'Python' : 'Dart') + ': each read is translated where it is used.');
        return;
      }
      if (d.init && d.init.k === 'New' && d.init.type && d.init.type.base === 'Scanner') {
        self.note(d.line, 'Scanner object dropped: input reads become direct read calls.');
        return;
      }
      scope.set(d.name, t);

      if (py) {
        var val;
        if (d.init) val = self.ex(d.init, 0);
        else if (d.sizeExpr) val = self.arrayFill(t, self.ex(d.sizeExpr, 0));
        else if (!self.needsDefault(d.name)) return;
        else val = defaultValue(t, 'python');
        if (d.init && d.init.k === 'NewArray' && !d.init.init) {
          val = self.arrayFill(t, self.ex(d.init.size, 0));
        }
        self.w(d.name + ' = ' + val);
      } else {
        var dType = (ACTIVE_SRC_LANG === 'js' && self.intIndexVars[d.name]) ? 'int' : dartType(t);
        var decl = dType + ' ' + d.name;
        if (d.init) {
          if (d.init.k === 'NewArray' && !d.init.init) decl += ' = ' + self.arrayFillDart(t, self.ex(d.init.size, 0));
          else decl += ' = ' + self.ex(d.init, 0);
        } else if (d.sizeExpr) {
          decl += ' = ' + self.arrayFillDart(t, self.ex(d.sizeExpr, 0));
        } else if (d.init === null && t.base !== 'var' && t.base !== 'dynamic' && self.needsDefault(d.name)) {
          decl += ' = ' + defaultValue(t, 'dart');
        }
        self.w(decl + ';');
      }
    });
  };

  Emitter.prototype.isScannerType = function (t) {
    return t && (t.base === 'Scanner');
  };

  Emitter.prototype.arrayFill = function (t, size) {
    var elem = t.elem || t;
    return '[' + defaultValue(elem, 'python') + '] * ' + size;
  };
  Emitter.prototype.arrayFillDart = function (t, size) {
    var elem = t.elem || t;
    return 'List<' + dartType(elem) + '>.filled(' + size + ', ' + defaultValue(elem, 'dart') + ')';
  };

  Emitter.prototype.srcLangName = function () {
    return { cpp: 'C++', java: 'Java', js: 'JavaScript' }[this.srcLang] || 'source';
  };

  Emitter.prototype.emitExprStmt = function (node, depth) {
    var py = this.t === 'python';
    var e = node.expr;

    if (e.k === 'Update' && e.arg.k === 'Ident') {
      if (py) this.w(e.arg.name + (e.op === '++' ? ' += 1' : ' -= 1'));
      else this.w(e.arg.name + e.op + ';');
      return;
    }
    if (e.k === 'Update' && e.arg.k === 'Member') {
      var target = this.ex(e.arg, 15);
      if (py) this.w(target + (e.op === '++' ? ' += 1' : ' -= 1'));
      else this.w(target + e.op + ';');
      return;
    }
    if (e.k === 'Call' && e.callee.k === 'Member') {
      var handled = this.tryStatementCall(e, depth);
      if (handled) return;
    }
    if (e.k === 'Assign' && e.target.k === 'Member' && e.target.name === 'length' && this.srcLang === 'java') {
      throw new TranslateError('Assigning to a string\'s length is not valid in the target language', e.line);
    }
    this.w(this.ex(e, 0) + (py ? '' : ';'));
  };

  Emitter.prototype.emitIf = function (node, depth) {
    var py = this.t === 'python';
    var cur = node;
    var first = true;
    while (cur) {
      if (py) {
        this.w((first ? 'if ' : 'elif ') + this.ex(cur.test, 0) + ':');
      } else {
        this.w((first ? 'if (' : '} else if (') + this.ex(cur.test, 0) + ') {');
      }
      this.emitBody(cur.cons, depth);
      first = false;
      if (cur.alt && cur.alt.k === 'If') { cur = cur.alt; continue; }
      if (cur.alt) {
        if (py) {
          this.w('else:');
          this.emitBody(cur.alt, depth);
        } else {
          this.w('} else {');
          this.emitBody(cur.alt, depth);
          this.w('}');
          return;
        }
      } else if (!py) {
        this.w('}');
      }
      return;
    }
  };

  /* ---------------------------------------------------------------- *
   * loops, switch, try, i/o
   * ---------------------------------------------------------------- */

  Emitter.prototype.rangeInfo = function (node) {
    var init = node.init, test = node.test, upd = node.update;
    if (!init || init.k !== 'VarDecl' || init.decls.length !== 1) return null;
    var d = init.decls[0];
    var name = d.name;
    if (!test || test.k !== 'Binary') return null;
    if (test.left.k !== 'Ident' || test.left.name !== name) return null;
    var op = test.op;
    if (['<', '<=', '>', '>='].indexOf(op) < 0) return null;
    var start = d.init ? d.init : { k: 'Lit', kind: 'int', value: '0', line: node.line };
    if (d.init && d.init.k !== 'Lit') return null;
    var step = null;
    if (upd && upd.k === 'Update' && upd.arg.k === 'Ident' && upd.arg.name === name) {
      step = upd.op === '++' ? 1 : -1;
    } else if (upd && upd.k === 'Assign' && upd.target.k === 'Ident' && upd.target.name === name && (upd.op === '+=' || upd.op === '-=')) {
      if (upd.value.k !== 'Lit' || upd.value.kind !== 'int') return null;
      step = parseInt(upd.value.value, 10) * (upd.op === '+=' ? 1 : -1);
    } else if (upd && upd.k === 'Assign' && upd.target.k === 'Ident' && upd.target.name === name && upd.op === '=' &&
               upd.value.k === 'Binary' && upd.value.op === '+' && upd.value.left.k === 'Ident' && upd.value.left.name === name &&
               upd.value.right.k === 'Lit') {
      step = parseInt(upd.value.right.value, 10);
    } else {
      return null;
    }
    if (op === '<' || op === '<=') { if (step <= 0) return null; }
    else { if (step >= 0) return null; }
    return { name: name, type: d.type, start: start, bound: test.right, op: op, step: step };
  };

  Emitter.prototype.hasContinue = function (node) {
    var found = false;
    function walk(n) {
      if (!n || typeof n !== 'object' || found) return;
      if (n.k === 'Continue') { found = true; return; }
      if (n.k === 'While' || n.k === 'DoWhile' || n.k === 'For' || n.k === 'ForIn') { walk(n.body); return; }
      if (n.k === 'Block') n.body.forEach(walk);
      if (n.k === 'If') { walk(n.cons); walk(n.alt); }
      if (n.k === 'Switch') n.cases.forEach(function (c) { c.body.forEach(walk); });
    }
    walk(node);
    return found;
  };

  Emitter.prototype.emitFor = function (node, depth) {
    var py = this.t === 'python';
    if (!py) {
      var initStr = '';
      if (node.init) {
        if (node.init.k === 'VarDecl') {
          var d = node.init.decls[0];
          var fType = (ACTIVE_SRC_LANG === 'js' && this.intIndexVars[d.name]) ? 'int' : dartType(d.type);
          initStr = fType + ' ' + d.name + (d.init ? ' = ' + this.ex(d.init, 0) : ' = ' + defaultValue(d.type, 'dart'));
        } else {
          initStr = this.ex(node.init.expr, 0);
        }
      }
      var testStr = node.test ? this.ex(node.test, 0) : '';
      var updStr = node.update ? this.ex(node.update, 0) : '';
      this.w('for (' + initStr + '; ' + testStr + '; ' + updStr + ') {');
      this.emitBody(node.body, depth);
      this.w('}');
      return;
    }

    var info = this.rangeInfo(node);
    if (info) {
      this.scopes[this.scopes.length - 1].set(info.name, info.type);
      var start = this.ex(info.start, 0);
      var bound = this.ex(info.bound, 0);
      var args;
      var startZero = info.start.k === 'Lit' && info.start.value === '0';
      if (info.op === '<') args = startZero ? bound : start + ', ' + bound;
      else if (info.op === '<=') args = startZero ? '(' + bound + ') + 1' : start + ', (' + bound + ') + 1';
      else if (info.op === '>') args = start + ', ' + bound + ', -1';
      else args = start + ', (' + bound + ') - 1, -1';
      if (Math.abs(info.step) !== 1) args += ', ' + info.step;
      this.w('for ' + info.name + ' in range(' + args + '):');
      this.note(node.line, 'The C-style counting loop became Python\'s for/range. range() stops before its upper bound, which matches the "' + info.op + '" condition.');
      this.emitBody(node.body, depth);
      return;
    }

    if (this.hasContinue(node)) {
      throw new TranslateError('This for-loop has a non-standard counter update and a "continue" inside it, which cannot be translated safely', node.line);
    }
    if (node.init) {
      if (node.init.k === 'VarDecl') this.emitVarDecl(node.init, depth);
      else this.w(this.ex(node.init.expr, 0));
    }
    this.w('while ' + (node.test ? this.ex(node.test, 0) : 'True') + ':');
    this.ind++;
    if (node.body.k === 'Block') this.emitBlockBody(node.body.body, depth + 1);
    else this.emitStmt(node.body, depth + 1);
    if (node.update) this.emitExprStmt({ k: 'ExprStmt', expr: node.update, line: node.line }, depth + 1);
    if (!node.body.k === 'Block' && !node.body) this.w('pass');
    this.ind--;
    this.note(node.line, 'The for-loop became a while loop because its counter update was not a simple step.');
  };

  Emitter.prototype.emitSwitch = function (node, depth) {
    var py = this.t === 'python';
    var self = this;
    if (py) {
      var disc = this.ex(node.disc, 0);
      var first = true;
      var pending = [];
      node.cases.forEach(function (c, idx) {
        var body = c.body.slice();
        var ended = body.length && ['Break', 'Return', 'Continue'].indexOf(body[body.length - 1].k) >= 0;
        if (body.length && body[body.length - 1].k === 'Break') body = body.slice(0, -1);
        if (!ended && idx < node.cases.length - 1 && body.length) {
          throw new TranslateError('A switch case falls through to the next case, which has no Python equivalent here', c.line);
        }
        if (!body.length) {
          if (c.test) pending.push(c.test);
          return;
        }
        if (c.test === null) {
          self.w('else:');
        } else {
          var tests = pending.concat([c.test]);
          var cond = tests.map(function (t2) { return disc + ' == ' + self.ex(t2, 0); }).join(' or ');
          self.w((first ? 'if ' : 'elif ') + cond + ':');
        }
        pending = [];
        first = false;
        self.ind++;
        body.forEach(function (s) { self.emitStmt(s, depth + 1); });
        self.ind--;
      });
      this.note(node.line, 'switch/case became an if/elif chain, because Python has no switch in older versions.');
      return;
    }
    this.w('switch (' + this.ex(node.disc, 0) + ') {');
    this.ind++;
    node.cases.forEach(function (c) {
      var body = c.body.slice();
      var ended = body.length && ['Break', 'Return', 'Continue'].indexOf(body[body.length - 1].k) >= 0;
      if (body.length && body[body.length - 1].k === 'Break') body = body.slice(0, -1);
      self.w(c.test === null ? 'default:' : 'case ' + self.ex(c.test, 0) + ':');
      if (!body.length) return;
      self.ind++;
      body.forEach(function (s) { self.emitStmt(s, depth + 1); });
      if (!ended) self.w('break;');
      self.ind--;
    });
    this.ind--;
    this.w('}');
  };

  Emitter.prototype.emitTry = function (node, depth) {
    var py = this.t === 'python';
    var self = this;
    if (py) {
      this.w('try:');
      this.ind++;
      if (!node.body.body.length) this.w('pass');
      this.emitBlockBody(node.body.body, depth + 1);
      this.ind--;
      node.catches.forEach(function (c) {
        var exc = self.pythonException(c.type);
        self.w('except ' + exc + (c.name ? ' as ' + c.name : '') + ':');
        self.ind++;
        if (!c.body.body.length) self.w('pass');
        self.emitBlockBody(c.body.body, depth + 1);
        self.ind--;
      });
      if (node.finalizer) {
        this.w('finally:');
        this.ind++;
        this.emitBlockBody(node.finalizer.body, depth + 1);
        this.ind--;
      }
      return;
    }
    this.w('try {');
    this.ind++;
    this.emitBlockBody(node.body.body, depth + 1);
    this.ind--;
    node.catches.forEach(function (c) {
      self.w('} on Exception catch (' + (c.name || 'e') + ') {');
      self.ind++;
      self.emitBlockBody(c.body.body, depth + 1);
      self.ind--;
    });
    if (node.finalizer) {
      this.w('} finally {');
      this.ind++;
      this.emitBlockBody(node.finalizer.body, depth + 1);
      this.ind--;
    }
    this.w('}');
  };

  Emitter.prototype.pythonException = function (type) {
    if (!type) return 'Exception';
    var map = {
      Exception: 'Exception', RuntimeException: 'Exception', Throwable: 'Exception',
      ArithmeticException: 'ZeroDivisionError', IndexOutOfBoundsException: 'IndexError',
      ArrayIndexOutOfBoundsException: 'IndexError', NullPointerException: 'AttributeError',
      NumberFormatException: 'ValueError', IllegalArgumentException: 'ValueError',
      IOException: 'OSError', out_of_range: 'IndexError', invalid_argument: 'ValueError'
    };
    return map[type.base] || 'Exception';
  };

  Emitter.prototype.emitRead = function (node, depth) {
    var py = this.t === 'python';
    var self = this;
    node.targets.forEach(function (target) {
      if (target.k !== 'Ident') throw new TranslateError('Only simple variables can be read into', node.line);
      var t = self.lookup(target.name) || makeType('string');
      self.helpers.tokens = true;
      if (py) {
        var conv = isIntType(t) ? 'int(_read())' : (normalizeType(t).base === 'double' ? 'float(_read())' : '_read()');
        self.w(target.name + ' = ' + conv);
      } else {
        self.helpers.io = true;
        var expr;
        if (isIntType(t)) expr = 'int.parse(_read())';
        else if (normalizeType(t).base === 'double') expr = 'double.parse(_read())';
        else expr = '_read()';
        self.w(target.name + ' = ' + expr + ';');
      }
    });
    this.note(node.line, 'Reading input: ' + (py ? 'input() returns text, so it is wrapped in int()/float() to keep the original number type.' : 'Dart reads a line as text, so it is parsed into the original number type.'));
  };

  Emitter.prototype.emitPrint = function (node, depth) {
    var self = this;
    var groups = [], cur = [], newline = [];
    node.parts.forEach(function (p) {
      if (p.k === 'Ident' && (p.name === 'endl' || p.name === 'flush')) {
        groups.push(cur); newline.push(true); cur = [];
        return;
      }
      cur.push(p);
    });
    if (cur.length) { groups.push(cur); newline.push(false); }
    if (!groups.length) { groups.push([]); newline.push(true); }
    groups.forEach(function (g, i) {
      self.emitPrintGroup(g, node.line, newline[i]);
    });
    this.note(node.line, 'Stream output (cout) became a print call; C++ concatenates without separators, and the target print is built to match.');
  };

  Emitter.prototype.emitPrintGroup = function (parts, line, newline) {
    var py = this.t === 'python';
    var nl = newline !== false;
    if (parts.length === 1 && py && this.typeOf(parts[0]).base === 'bool') {
      this.note(line, 'Python prints booleans as True and False, while the source language printed true and false.');
    }
    if (!parts.length) { this.w(py ? 'print()' : 'print(\'\');'); return; }
    if (parts.length === 1) {
      var only = parts[0];
      var one = only.k === 'Lit' && only.kind === 'string' ? (py ? this.pyString(only.value) : this.dartString(only.value)) : this.ex(only, 0);
      this.w(this.printCall(one, nl));
      return;
    }
    var built = this.buildInterpolation(parts);
    if (built === null) {
      var pieces = parts.map(function (p) {
        if (p.k === 'Lit' && p.kind === 'string') return (py ? this.pyString(p.value) : this.dartString(p.value));
        return (py ? 'str(' + this.ex(p, 0) + ')' : '(' + this.ex(p, 0) + ').toString()');
      }, this);
      this.w(this.printCall(pieces.join(' + '), nl));
      return;
    }
    this.w(this.printCall(built, nl));
  };

  Emitter.prototype.printCall = function (arg, newline) {
    if (this.t === 'python') return 'print(' + arg + (newline ? '' : ', end=\'\'') + ')';
    if (newline) return 'print(' + arg + ');';
    this.helpers.io = true;
    return 'stdout.write(' + arg + ');';
  };

  Emitter.prototype.buildInterpolation = function (parts) {
    var py = this.t === 'python';
    var out = '', safe = true;
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (p.k === 'Lit' && p.kind === 'string') {
        var txt = p.value;
        if (py) {
          txt = txt.replace(/\{/g, '{{').replace(/\}/g, '}}');
          txt = txt.replace(/"/g, '\\"');
          out += txt;
        } else {
          txt = txt.replace(/\\/g, '\\\\').replace(/\$/g, '\\$').replace(/'/g, "\\'");
          out += txt;
        }
        continue;
      }
      if (p.k === 'Lit' && (p.kind === 'int' || p.kind === 'double')) { out += p.value; continue; }
      if (p.k === 'Lit' && p.kind === 'bool') { out += py ? (p.value === 'true' ? 'True' : 'False') : p.value; continue; }
      if (p.k === 'Template') {
        var inner = this.ex(p, 0);
        if (inner.indexOf('"') >= 0 || inner.indexOf('\\') >= 0) return null;
        out += '{' + inner + '}';
        continue;
      }
      var expr = this.ex(p, 0);
      if (expr.indexOf('"') >= 0 || expr.indexOf('\\') >= 0 || expr.indexOf('\n') >= 0) { safe = false; break; }
      if (py) out += '{' + expr + '}';
      else out += (p.k === 'Ident' ? '$' + expr : '${' + expr + '}');
    }
    if (!safe) return null;
    return py ? 'f"' + out + '"' : "'" + out + "'";
  };

  Emitter.prototype.pyString = function (raw) {
    var s = raw.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    s = s.replace(/\\\\([nrt0"'])/g, '\\$1');
    return "'" + s + "'";
  };
  Emitter.prototype.dartString = function (raw) {
    var s = raw.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\$/g, '\\$');
    s = s.replace(/\\\\([nrt0"'])/g, '\\$1');
    return "'" + s + "'";
  };

  /* ---------------------------------------------------------------- *
   * functions and classes
   * ---------------------------------------------------------------- */

  Emitter.prototype.paramList = function (params, py, withTypes) {
    var self = this;
    var required = [], optional = [];
    params.forEach(function (p) {
      var base = p.name;
      if (withTypes && p.type) base = dartType(p.type) + ' ' + p.name;
      if (p.def) {
        base += ' = ' + self.ex(p.def, 0);
        optional.push(base);
      } else {
        required.push(base);
      }
    });
    if (!optional.length) return required.join(', ');
    if (!withTypes) return required.concat(optional).join(', ');
    return required.concat('[' + optional.join(', ') + ']').join(', ');
  };

  Emitter.prototype.emitFunc = function (node, depth) {
    var py = this.t === 'python';
    var name = node.name;
    if (py && name === 'toString') name = '__str__';
    var scope = new Map();
    (node.params || []).forEach(function (p) { scope.set(p.name, p.type || makeType('dynamic')); });
    this.pushScope(scope);
    this.preScan(node.body ? node.body.body : []);
    this.funcDepth++;
    this.blank();
    if (py) {
      this.w('def ' + name + '(' + this.paramList(node.params || [], true, false) + '):');
      this.ind++;
      if (!node.body || !node.body.body.length) this.w('pass');
      else this.emitBlockBody(node.body.body, depth + 1);
      this.ind--;
    } else {
      var ret = node.retType ? dartType(node.retType) : 'void';
      this.w(ret + ' ' + name + '(' + this.paramList(node.params || [], false, true) + ') {');
      this.ind++;
      if (!node.body || !node.body.body.length) this.w('// empty');
      else this.emitBlockBody(node.body.body, depth + 1);
      this.ind--;
      this.w('}');
    }
    this.funcDepth--;
    this.popScope();
  };

  Emitter.prototype.emitClass = function (node) {
    var py = this.t === 'python';
    var self = this;
    var fields = new Map();
    node.fields.forEach(function (f) {
      if (f.k === 'VarDecl') f.decls.forEach(function (d) { fields.set(d.name, d.type); });
    });
    var methods = {};
    node.methods.forEach(function (m) { if (m.k === 'Func') methods[m.name] = true; });

    var prev = this.classCtx;
    this.classCtx = { fields: fields, methods: methods, name: node.name };
    this.blank();

    if (py) {
      this.w('class ' + node.name + (node.ext ? '(' + node.ext + ')' : '') + ':');
      this.ind++;
      var ctor = node.ctor;
      var params = ctor ? ctor.params : [];
      var pstr = ['self'].concat(params.map(function (p) { return p.name + (p.def ? '=' + self.ex(p.def, 0) : ''); })).join(', ');
      this.w('def __init__(' + pstr + '):');
      this.ind++;
      var cscope = new Map();
      params.forEach(function (p) { cscope.set(p.name, p.type); });
      this.pushScope(cscope);
      var before = this.lines.length;
      var ctorEvents = {};
      if (ctor) {
        node.fields.forEach(function (f) {
          if (f.k === 'Comment') return;
          f.decls.forEach(function (d) {
            var ev = [];
            varEvents(ctor.body, d.name, ev);
            ctorEvents[d.name] = ev.length > 0 && ev[0] === 'write';
          });
        });
      }
      node.fields.forEach(function (f) {
        if (f.k === 'Comment') return;
        f.decls.forEach(function (d) {
          if (d.init === null && ctorEvents[d.name]) return;
          self.w('self.' + d.name + ' = ' + (d.init ? self.ex(d.init, 0) : defaultValue(d.type, 'python')));
        });
      });
      if (ctor) {
        this.preScan(ctor.body.body);
        this.funcDepth++;
        this.emitBlockBody(ctor.body.body, 2);
        this.funcDepth--;
      }
      if (this.lines.length === before) this.w('pass');
      this.popScope();
      this.ind--;

      node.methods.forEach(function (m) {
        if (m.k !== 'Func') return;
        var mname = m.name === 'toString' ? '__str__' : m.name;
        self.blank();
        var mscope = new Map();
        m.params.forEach(function (p) { mscope.set(p.name, p.type); });
        self.pushScope(mscope);
        self.preScan(m.body ? m.body.body : []);
        self.w('def ' + mname + '(' + ['self'].concat(m.params.map(function (p) { return p.name + (p.def ? '=' + self.ex(p.def, 0) : ''); })).join(', ') + '):');
        self.ind++;
        self.funcDepth++;
        if (!m.body || !m.body.body.length) self.w('pass');
        else self.emitBlockBody(m.body.body, 2);
        self.funcDepth--;
        self.ind--;
        self.popScope();
      });
      this.ind--;
      this.classCtx = prev;
      return;
    }

    this.w('class ' + node.name + (node.ext ? ' extends ' + node.ext : '') + ' {');
    this.ind++;
    node.fields.forEach(function (f) {
      if (f.k === 'Comment') { self.w(f.text.trim()); return; }
      f.decls.forEach(function (d) {
        var t = dartType(d.type);
        if (d.init) self.w(t + ' ' + d.name + ' = ' + self.ex(d.init, 0) + ';');
        else self.w('late ' + t + ' ' + d.name + ';');
      });
    });
    if (node.ctor) {
      var c = node.ctor;
      self.w(node.name + '(' + self.paramList(c.params, false, true) + ') {');
      self.ind++;
      self.pushScope(new Map(c.params.map(function (p) { return [p.name, p.type]; })));
      self.preScan(c.body.body);
      self.funcDepth++;
      self.emitBlockBody(c.body.body, 2);
      self.funcDepth--;
      self.popScope();
      self.ind--;
      self.w('}');
    }
    node.methods.forEach(function (m) {
      if (m.k !== 'Func') return;
      var ret = m.retType ? dartType(m.retType) : 'void';
      self.w(ret + ' ' + m.name + '(' + self.paramList(m.params, false, true) + ') {');
      self.ind++;
      self.pushScope(new Map(m.params.map(function (p) { return [p.name, p.type]; })));
      self.preScan(m.body ? m.body.body : []);
      self.funcDepth++;
      if (!m.body || !m.body.body.length) self.w('// empty');
      else self.emitBlockBody(m.body.body, 2);
      self.funcDepth--;
      self.popScope();
      self.ind--;
      self.w('}');
    });
    this.ind--;
    this.w('}');
    this.classCtx = prev;
  };

  /* ---------------------------------------------------------------- *
   * type inference
   * ---------------------------------------------------------------- */

  Emitter.prototype.typeOf = function (n) {
    if (!n) return makeType('unknown');
    var l, r;
    switch (n.k) {
      case 'Lit':
        if (n.kind === 'int') return makeType('int');
        if (n.kind === 'double') return makeType('double');
        if (n.kind === 'string') return makeType('string');
        if (n.kind === 'char') return makeType('char');
        if (n.kind === 'bool') return makeType('bool');
        return makeType('unknown');
      case 'Template': return makeType('string');
      case 'Ident': return this.lookup(n.name) || makeType('unknown');
      case 'Member':
        if (n.name === 'length' || n.name === 'size' || n.name === 'count') return makeType('int');
        return makeType('unknown');
      case 'Index': {
        var ot = this.typeOf(n.obj);
        if (ot.elem) return ot.elem;
        if (ot.base === 'list' || ot.dims > 0) return makeType('unknown');
        if (ot.base === 'string') return makeType('char');
        return makeType('unknown');
      }
      case 'Update': return this.typeOf(n.arg);
      case 'Assign': return this.typeOf(n.value);
      case 'Cast': return n.type;
      case 'Unary': return n.op === '!' ? makeType('bool') : this.typeOf(n.arg);
      case 'Cond': return this.typeOf(n.cons);
      case 'Binary': {
        l = this.typeOf(n.left); r = this.typeOf(n.right);
        if (['==', '!=', '===', '!==', '<', '>', '<=', '>=', '&&', '||'].indexOf(n.op) >= 0) return makeType('bool');
        if (n.op === '+') {
          if (l.base === 'string' || r.base === 'string') return makeType('string');
        }
        if (isIntType(l) && isIntType(r)) return makeType('int');
        if (isNumType(l) && isNumType(r)) return makeType('double');
        return makeType('unknown');
      }
      case 'Call': {
        var cname = this.dotted(n.callee);
        if (cname) {
          if (cname === 'Math.max' || cname === 'Math.min') return this.typeOf(n.args[0] || null);
          if (cname === 'Math.sqrt' || cname === 'Math.pow' || cname === 'Math.random') return makeType('double');
          if (cname === 'Math.floor' || cname === 'Math.ceil' || cname === 'Math.round') return makeType('double');
          if (/\.parseInt$|\.parseDouble$|^int$|^float$/.test(cname)) return /parseInt$|^int$/.test(cname) ? makeType('int') : makeType('double');
        }
        if (n.callee.k === 'Ident') {
          var f = this.funcs.get(n.callee.name);
          if (f) return f.retType || makeType('unknown');
          var b = { len: 'int', abs: 'int', int: 'int', float: 'double', ord: 'int', round: 'int', pow: 'double', sqrt: 'double', floor: 'int', ceil: 'int', max: 'unknown', min: 'unknown', input: 'string', str: 'string' }[n.callee.name];
          if (b) return makeType(b);
        }
        if (n.callee.k === 'Member') {
          var mn = n.callee.name;
          if (mn === 'length' || mn === 'size' || mn === 'indexOf' || mn === 'charCodeAt') return makeType('int');
          if (mn === 'toUpperCase' || mn === 'toLowerCase' || mn === 'trim' || mn === 'substring' || mn === 'substr' || mn === 'toString') return makeType('string');
          if (mn === 'equals' || mn === 'contains' || mn === 'isEmpty' || mn === 'empty' || mn === 'startsWith' || mn === 'endsWith') return makeType('bool');
          var ot2 = this.typeOf(n.callee.obj);
          if (ot2 && ot2.elem) {
            if (mn === 'get' || mn === 'at' || mn === 'front' || mn === 'back') return ot2.elem;
          }
        }
        return makeType('unknown');
      }
      default: return makeType('unknown');
    }
  };

  function isNonNegIntLit(n) {
    return n && n.k === 'Lit' && n.kind === 'int' && /^\d+$/.test(n.value);
  }

  /* ---------------------------------------------------------------- *
   * expressions
   * ---------------------------------------------------------------- */

  var P = { assign: 1, cond: 2, or: 3, and: 4, not: 5, cmp: 6, bitor: 7, bitxor: 8, bitand: 9, shift: 10, add: 11, mul: 12, unary: 13, atom: 15 };

  Emitter.prototype.ex = function (node, parentPrec) {
    var r = this.exP(node);
    if (parentPrec && r.prec < parentPrec) return '(' + r.s + ')';
    return r.s;
  };

  Emitter.prototype.exP = function (node) {
    var py = this.t === 'python';
    if (!node) return { s: '', prec: P.atom };

    switch (node.k) {
      case 'Lit': {
        if (node.kind === 'string') return { s: py ? this.pyString(node.value) : this.dartString(node.value), prec: P.atom };
        if (node.kind === 'char') return { s: py ? this.pyString(node.value) : this.dartString(node.value), prec: P.atom };
        if (node.kind === 'double') {
          var v = node.value;
          if (v.indexOf('.') < 0 && v.indexOf('e') < 0 && v.indexOf('E') < 0) v += '.0';
          return { s: v, prec: P.atom };
        }
        if (node.kind === 'bool') return { s: py ? (node.value === 'true' ? 'True' : 'False') : node.value, prec: P.atom };
        if (node.kind === 'null') return { s: py ? 'None' : 'null', prec: P.atom };
        return { s: node.value, prec: P.atom };
      }
      case 'Template': {
        var out = '';
        for (var i = 0; i < node.parts.length; i++) {
          var part = node.parts[i];
          if (part.lit !== undefined) {
            out += py ? part.lit.replace(/[{}]/g, function (c) { return c + c; }) : part.lit.replace(/\\/g, '\\\\').replace(/\$/g, '\\$');
          } else {
            var inner = this.exSub(part.expr, part.line);
            out += py ? '{' + inner + '}' : '${' + inner + '}';
          }
        }
        return { s: (py ? 'f"' : "'") + out + (py ? '"' : "'"), prec: P.atom };
      }
      case 'Ident': {
        if (py && node.name === 'this') return { s: 'self', prec: P.atom };
        if (this.classCtx && this.classCtx.fields.has(node.name) && !this.lookupLocal(node.name)) {
          if (py) return { s: 'self.' + node.name, prec: P.atom };
        }
        return { s: node.name, prec: P.atom };
      }
      case 'Member': {
        var objS = this.ex(node.obj, P.atom);
        if (py && (node.name === 'length' || node.name === 'size')) {
          return { s: 'len(' + this.ex(node.obj, 0) + ')', prec: P.atom };
        }
        if (node.obj.k === 'Ident' && node.obj.name === 'Math' && (node.name === 'PI' || node.name === 'E')) {
          this.helpers.math = true;
          return { s: 'math.' + (node.name === 'PI' ? 'pi' : 'e'), prec: P.atom };
        }
        if (py && node.name === 'MAX_VALUE') { this.note(node.line, 'Integer.MAX_VALUE became the literal 2147483647.'); return { s: '2147483647', prec: P.atom }; }
        return { s: objS + '.' + node.name, prec: P.atom };
      }
      case 'Index': return { s: this.ex(node.obj, P.atom) + '[' + this.ex(node.index, 0) + ']', prec: P.atom };
      case 'ArrayLit': {
        var items = node.items.map(function (it) { return this.ex(it, 0); }, this);
        return { s: '[' + items.join(', ') + ']', prec: P.atom };
      }
      case 'NewArray': {
        var size = node.size ? this.ex(node.size, 0) : null;
        if (node.init) return { s: this.ex(node.init, 0), prec: P.atom };
        var et = makeType(node.type.base, node.type.elem, 0);
        if (py) return { s: '[' + defaultValue(et, 'python') + '] * ' + size, prec: P.mul };
        return { s: 'List<' + dartType(et) + '>.filled(' + size + ', ' + defaultValue(et, 'dart') + ')', prec: P.atom };
      }
      case 'New': {
        var base = node.type ? node.type.base : '';
        if (py) {
          if (base === 'ArrayList' || base === 'Vector' || base === 'LinkedList' || base === 'List' || base === 'Stack') return { s: '[]', prec: P.atom };
          if (base === 'HashMap' || base === 'Map') return { s: '{}', prec: P.atom };
          if (base === 'HashSet' || base === 'Set') return { s: 'set()', prec: P.atom };
          return { s: base + '(' + node.args.map(function (a) { return this.ex(a, 0); }, this).join(', ') + ')', prec: P.atom };
        }
        if (base === 'list' || base === 'ArrayList' || base === 'Vector' || base === 'List') return { s: '[]', prec: P.atom };
        if (base === 'map' || base === 'HashMap' || base === 'Map') return { s: '{}', prec: P.atom };
        if (base === 'set' || base === 'HashSet' || base === 'Set') return { s: '<dynamic>{}', prec: P.atom };
        return { s: base + '(' + node.args.map(function (a) { return this.ex(a, 0); }, this).join(', ') + ')', prec: P.atom };
      }
      case 'Cast': {
        var inner2 = this.ex(node.expr, P.unary);
        var bt = normalizeType(node.type).base;
        if (py) {
          if (bt === 'int' || bt === 'long' || bt === 'char') return { s: 'int(' + this.ex(node.expr, 0) + ')', prec: P.atom };
          if (bt === 'double' || bt === 'float') return { s: 'float(' + this.ex(node.expr, 0) + ')', prec: P.atom };
          if (bt === 'string') return { s: 'str(' + this.ex(node.expr, 0) + ')', prec: P.atom };
          return { s: inner2, prec: P.atom };
        }
        if (bt === 'int' || bt === 'long') return { s: inner2 + '.toInt()', prec: P.atom };
        if (bt === 'double' || bt === 'float') return { s: inner2 + '.toDouble()', prec: P.atom };
        if (bt === 'string') return { s: inner2 + '.toString()', prec: P.atom };
        return { s: inner2, prec: P.atom };
      }
      case 'Unary': {
        if (node.op === '!') {
          return { s: (py ? 'not ' : '!') + this.ex(node.arg, P.unary), prec: py ? P.not : P.unary };
        }
        if (node.op === '-') return { s: '-' + this.ex(node.arg, P.unary), prec: P.unary };
        if (node.op === '+') return { s: this.ex(node.arg, P.unary), prec: P.unary };
        if (node.op === '~') return { s: '~' + this.ex(node.arg, P.unary), prec: P.unary };
        throw new TranslateError('Unsupported unary operator', node.line);
      }
      case 'Update': {
        if (py) {
          throw new TranslateError('"' + node.op + '" only works inside a loop counter or on its own line; put it in its own statement', node.line);
        }
        return { s: (node.prefix ? node.op : '') + this.ex(node.arg, P.unary) + (node.prefix ? '' : node.op), prec: P.unary };
      }
      case 'Assign': {
        if (node.target.k === 'Index' && this.typeOf(node.target.obj).base === 'string') {
          throw new TranslateError('This changes a string in place. C++ and Java allow that, but Python and Dart strings cannot be edited character by character: turn the text into a list of characters first', node.line);
        }
        if (node.target.k !== 'Ident' && node.target.k !== 'Member' && node.target.k !== 'Index') {
          throw new TranslateError('This line could not be read as an assignment. It may be a declaration the built-in translator does not handle, such as a pointer or a reference', node.line);
        }
        var tgt = this.ex(node.target, P.atom);
        if ((node.op === '/=' || node.op === '%=') && this.srcLang !== 'js') {
          var tt = this.typeOf(node.target);
          if (isIntType(tt)) {
            if (py) {
              if (node.op === '/=') { this.helpers.idiv = true; return { s: tgt + ' = _idiv(' + tgt + ', ' + this.ex(node.value, 0) + ')', prec: P.assign }; }
              this.helpers.imod = true;
              return { s: tgt + ' = _imod(' + tgt + ', ' + this.ex(node.value, 0) + ')', prec: P.assign };
            }
            if (node.op === '/=') return { s: tgt + ' ~/= ' + this.ex(node.value, 0), prec: P.assign };
            return { s: tgt + ' = ' + tgt + '.remainder(' + this.ex(node.value, 0) + ')', prec: P.assign };
          }
        }
        if (node.op === '=' ) {
          return { s: tgt + ' = ' + this.ex(node.value, P.assign), prec: P.assign };
        }
        if (node.op === '<<=' || node.op === '>>=') {
          return { s: tgt + ' ' + node.op + ' ' + this.ex(node.value, P.assign), prec: P.assign };
        }
        return { s: tgt + ' ' + node.op + ' ' + this.ex(node.value, P.assign), prec: P.assign };
      }
      case 'Cond': {
        if (py) return { s: this.ex(node.cons, P.cond) + ' if ' + this.ex(node.test, P.or) + ' else ' + this.ex(node.alt, P.cond), prec: P.cond };
        return { s: this.ex(node.test, P.cond) + ' ? ' + this.ex(node.cons, P.cond) + ' : ' + this.ex(node.alt, P.cond), prec: P.cond };
      }
      case 'Binary': return this.exBinary(node);
      case 'Call': return this.exCall(node);
      default:
        throw new TranslateError('Cannot translate this expression', node.line);
    }
  };

  Emitter.prototype.exSub = function (src, line) {
    var toks = tokenize(src);
    toks.forEach(function (t) { t.line = line; });
    var p = new Parser(toks, { srcLang: this.srcLang });
    return this.ex(p.parseExpression(), 0);
  };

  Emitter.prototype.exBinary = function (node) {
    var py = this.t === 'python';
    var op = node.op;

    if (op === '&&') return { s: this.ex(node.left, P.and) + (py ? ' and ' : ' && ') + this.ex(node.right, P.and + 1), prec: py ? P.and : P.cmp };
    if (op === '||') return { s: this.ex(node.left, P.or) + (py ? ' or ' : ' || ') + this.ex(node.right, P.or + 1), prec: py ? P.or : P.cmp };

    if (op === '/' ) {
      var lt = this.typeOf(node.left), rt = this.typeOf(node.right);
      if (this.srcLang === 'js') {
        return { s: this.ex(node.left, P.mul) + ' / ' + this.ex(node.right, P.mul + 1), prec: P.mul };
      }
      var bothInt = isIntType(lt) && isIntType(rt);
      var bothLit = isNonNegIntLit(node.left) && isNonNegIntLit(node.right);
      if (bothInt && bothLit) {
        return { s: this.ex(node.left, P.mul) + (py ? ' // ' : ' ~/ ') + this.ex(node.right, P.mul + 1), prec: P.mul };
      }
      if (bothInt) {
        this.note(node.line, 'Integer division: ' + (py
          ? 'C++ and Java truncate toward zero, while Python\'s // rounds down, so a small _idiv helper keeps the original result.'
          : 'Dart uses ~/ for integer division, which truncates like the original.'));
        if (py) { this.helpers.idiv = true; return { s: '_idiv(' + this.ex(node.left, 0) + ', ' + this.ex(node.right, 0) + ')', prec: P.atom }; }
        return { s: this.ex(node.left, P.mul) + ' ~/ ' + this.ex(node.right, P.mul + 1), prec: P.mul };
      }
      if (isNumType(lt) && isNumType(rt)) {
        return { s: this.ex(node.left, P.mul) + ' / ' + this.ex(node.right, P.mul + 1), prec: P.mul };
      }
      this.note(node.line, 'Division of values whose types were not obvious: the translator used the type-safe form so the result still matches the source language.');
      if (py) { this.helpers.idiv = true; return { s: '_idiv(' + this.ex(node.left, 0) + ', ' + this.ex(node.right, 0) + ')', prec: P.atom }; }
      this.helpers.div = true;
      return { s: '_div(' + this.ex(node.left, 0) + ', ' + this.ex(node.right, 0) + ')', prec: P.atom };
    }

    if (op === '%') {
      var lt2 = this.typeOf(node.left), rt2 = this.typeOf(node.right);
      if (isIntType(lt2) && isIntType(rt2)) {
        if (isNonNegIntLit(node.left) && isNonNegIntLit(node.right)) {
          return { s: this.ex(node.left, P.mul) + ' % ' + this.ex(node.right, P.mul + 1), prec: P.mul };
        }
        this.note(node.line, 'Remainder: with negative numbers C-style % keeps the sign of the left operand, so it is translated to match.');
        if (py) { this.helpers.imod = true; return { s: '_imod(' + this.ex(node.left, 0) + ', ' + this.ex(node.right, 0) + ')', prec: P.atom }; }
        return { s: this.ex(node.left, P.mul) + '.remainder(' + this.ex(node.right, 0) + ')', prec: P.atom };
      }
      return { s: this.ex(node.left, P.mul) + ' % ' + this.ex(node.right, P.mul + 1), prec: P.mul };
    }

    if (op === '+') {
      var l2 = this.typeOf(node.left), r2 = this.typeOf(node.right);
      if (l2.base === 'string' || r2.base === 'string') {
        var ls = this.ex(node.left, P.add);
        var rs = this.ex(node.right, P.add + 1);
        if (py) {
          if (l2.base !== 'string') ls = 'str(' + ls + ')';
          if (r2.base !== 'string') rs = 'str(' + rs + ')';
        } else {
          if (l2.base !== 'string') ls = ls + '.toString()';
          if (r2.base !== 'string') rs = rs + '.toString()';
        }
        return { s: ls + ' + ' + rs, prec: P.add };
      }
    }

    var map = { '&&': 'and', '||': 'or', '===': '==', '!==': '!=' };
    var outOp = py ? (map[op] || op) : (op === '===' ? '==' : op === '!==' ? '!=' : op);
    var prec = P.add;
    if (['==', '!=', '<', '>', '<=', '>='].indexOf(op) >= 0) prec = P.cmp;
    else if (op === '|') prec = P.bitor;
    else if (op === '^') prec = P.bitxor;
    else if (op === '&') prec = P.bitand;
    else if (op === '<<' || op === '>>') prec = P.shift;
    else if (op === '*' || op === '/' || op === '%') prec = P.mul;

    var leftP = prec;
    var rightP = prec + 1;
    if (['==', '!=', '===', '!==', '<', '>', '<=', '>='].indexOf(op) >= 0) { leftP = prec + 1; rightP = prec + 1; }
    var lstr = this.ex(node.left, leftP);
    var rstr = this.ex(node.right, rightP);
    return { s: lstr + ' ' + outOp + ' ' + rstr, prec: prec };
  };

  /* ---------------------------------------------------------------- *
   * calls
   * ---------------------------------------------------------------- */

  Emitter.prototype.dotted = function (node) {
    if (!node) return null;
    if (node.k === 'Ident') return node.name;
    if (node.k === 'Member') {
      var o = this.dotted(node.obj);
      return o ? o + '.' + node.name : null;
    }
    return null;
  };

  Emitter.prototype.exCall = function (node) {
    var py = this.t === 'python';
    var self = this;
    var callee = node.callee;
    var args = node.args;
    var dotted = this.dotted(callee);

    function all(from) {
      return args.slice(from || 0).map(function (a) { return self.ex(a, 0); }).join(', ');
    }
    function A(i) { return self.ex(args[i], 0); }

    if (dotted) {
      if (/^(System\.(out|err)\.)?(println|print|printf|log|info|warn|error|write)$/.test(dotted) ||
          dotted === 'console.log' || dotted === 'console.info' || dotted === 'console.error' ||
          dotted === 'console.warn' || dotted === 'process.stdout.write' || dotted === 'print') {
        if (/printf$/.test(dotted)) return { s: this.exPrintf(node), prec: P.atom };
        if (/^(System\.(out|err)\.)?print$/.test(dotted) || dotted === 'process.stdout.write') {
          this.helpers.io = true;
          if (py) return { s: 'print(' + all(0) + ', end=\'\')', prec: P.atom };
          return { s: 'stdout.write(' + (args.length > 1 ? "'" + args.map(function (a) { return '$' + (a.k === 'Ident' ? self.ex(a, 0) : '{' + self.ex(a, 0) + '}'); }).join('') + "'" : this.dartStringOf(args[0])) + ')', prec: P.atom };
        }
        return { s: 'print(' + all(0) + ')', prec: P.atom };
      }

      var mathMap = {
        'Math.max': ['max', 'max'], 'Math.min': ['min', 'min'],
        'Math.abs': ['abs', 'abs'], 'Math.sqrt': ['math.sqrt', 'math.sqrt'],
        'Math.pow': ['math.pow', 'math.pow'], 'Math.floor': ['math.floor', 'x.floor'],
        'Math.ceil': ['math.ceil', 'x.ceil'], 'Math.round': ['round', 'x.round'],
        'Math.random': ['random.random', 'math.Random().nextDouble']
      };
      if (mathMap[dotted]) {
        var m = mathMap[dotted];
        if (py) {
          if (dotted === 'Math.random') { this.helpers.random = true; return { s: 'random.random()', prec: P.atom }; }
          if (dotted === 'Math.sqrt' || dotted === 'Math.pow' || dotted === 'Math.floor' || dotted === 'Math.ceil') this.helpers.math = true;
          if (dotted === 'Math.pow') return { s: '(' + A(0) + ' ** ' + A(1) + ')', prec: P.atom };
          if (dotted === 'Math.floor') return { s: 'math.floor(' + all(0) + ')', prec: P.atom };
          if (dotted === 'Math.ceil') return { s: 'math.ceil(' + all(0) + ')', prec: P.atom };
          if (dotted === 'Math.sqrt') return { s: 'math.sqrt(' + all(0) + ')', prec: P.atom };
          return { s: m[0] + '(' + all(0) + ')', prec: P.atom };
        }
        if (dotted === 'Math.random') { this.helpers.math = true; return { s: 'math.Random().nextDouble()', prec: P.atom }; }
        if (dotted === 'Math.abs') return { s: A(0) + '.abs()', prec: P.atom };
        if (dotted === 'Math.sqrt') { this.helpers.math = true; return { s: 'math.sqrt(' + all(0) + ')', prec: P.atom }; }
        if (dotted === 'Math.pow') { this.helpers.math = true; return { s: 'math.pow(' + all(0) + ')', prec: P.atom }; }
        if (dotted === 'Math.floor') return { s: A(0) + '.floor()', prec: P.atom };
        if (dotted === 'Math.ceil') return { s: A(0) + '.ceil()', prec: P.atom };
        if (dotted === 'Math.round') return { s: A(0) + '.round()', prec: P.atom };
        this.helpers.math = true;
        return { s: 'math.' + dotted.split('.').pop() + '(' + all(0) + ')', prec: P.atom };
      }

      if (/^(Integer|Long|Double|Float)\.(parseInt|parseLong|parseDouble|parseFloat)$/.test(dotted)) {
        var isInt = /parseInt|parseLong/.test(dotted);
        return { s: py ? (isInt ? 'int(' + A(0) + ')' : 'float(' + A(0) + ')') : (isInt ? 'int.parse(' + A(0) + ')' : 'double.parse(' + A(0) + ')'), prec: P.atom };
      }
      if (/^(String\.valueOf|Integer\.toString|Double\.toString|String\.format)$/.test(dotted)) {
        if (dotted === 'String.format') return { s: this.exPrintf({ args: args, line: node.line }), prec: P.atom };
        return { s: py ? 'str(' + A(0) + ')' : '(' + A(0) + ').toString()', prec: P.atom };
      }
      if (dotted === 'Collections.sort' || dotted === 'Arrays.sort' || dotted === 'sort' || dotted === 'std::sort') {
        return { s: this.sortCall(node), prec: P.atom };
      }
      if (dotted === 'Collections.reverse' || dotted === 'reverse') {
        if (py) return { s: this.ex(args[0], P.atom) + '.reverse()', prec: P.atom };
        return { s: this.ex(args[0], P.atom) + '.reversed.toList()', prec: P.atom };
      }
      if (dotted === 'Character.getNumericValue') return { s: py ? 'int(' + A(0) + ')' : 'int.parse(' + A(0) + ')', prec: P.atom };
    }

    if (callee.k === 'Member') {
      var handled = this.methodCall(callee.obj, callee.name, node, py);
      if (handled) return handled;
      return { s: this.ex(callee.obj, P.atom) + '.' + callee.name + '(' + all(0) + ')', prec: P.atom };
    }

    if (callee.k === 'Ident') {
      var nm = callee.name;
      if (nm === 'printf') return { s: this.exPrintf(node), prec: P.atom };
      if (nm === 'print') {
        this.helpers.io = true;
        if (py) return { s: 'print(' + all(0) + ', end=\'\')', prec: P.atom };
        return { s: 'stdout.write(' + this.dartStringOf(args[0]) + ')', prec: P.atom };
      }
      if (nm === 'sort' && args.length >= 1) return { s: this.sortCall(node), prec: P.atom };
      if (nm === 'reverse' && args.length === 1) {
        return { s: py ? this.ex(args[0], P.atom) + '.reverse()' : this.ex(args[0], P.atom) + '.reversed.toList()', prec: P.atom };
      }
      if (nm === 'pow' || nm === 'sqrt' || nm === 'floor' || nm === 'ceil') {
        if (py) { this.helpers.math = true; return { s: 'math.' + nm + '(' + all(0) + ')', prec: P.atom }; }
        if (nm === 'pow' || nm === 'sqrt') { this.helpers.math = true; return { s: 'math.' + nm + '(' + all(0) + ')', prec: P.atom }; }
        return { s: A(0) + '.' + nm + '()', prec: P.atom };
      }
      if (nm === 'random') {
        if (py) { this.helpers.random = true; return { s: 'random.random()', prec: P.atom }; }
        this.helpers.math = true;
        return { s: 'math.Random().nextDouble()', prec: P.atom };
      }
      if (nm === 'gets') return { s: py ? 'input()' : 'stdin.readLineSync()!', prec: P.atom };
      if (this.classCtx && this.classCtx.methods[nm] && py) {
        return { s: 'self.' + nm + '(' + all(0) + ')', prec: P.atom };
      }
      if (this.funcs.has(nm) || ['input', 'len', 'int', 'float', 'str', 'abs', 'max', 'min', 'round', 'ord', 'chr', 'range', 'sorted', 'sum', 'set', 'list', 'dict', 'type'].indexOf(nm) >= 0) {
        return { s: nm + '(' + all(0) + ')', prec: P.atom };
      }
      if (nm === 'pow') return { s: py ? 'pow(' + all(0) + ')' : 'math.pow(' + all(0) + ')', prec: P.atom };
      this.note(node.line, 'The call to ' + nm + '() was kept as written. If it comes from a library, add that library to the new file.');
      return { s: nm + '(' + all(0) + ')', prec: P.atom };
    }

    return { s: this.ex(callee, P.atom) + '(' + all(0) + ')', prec: P.atom };
  };

  Emitter.prototype.sortCall = function (node) {
    var args = node.args;
    var targetNode = args[0];
    if (targetNode && targetNode.k === 'Call' && targetNode.callee.k === 'Member' &&
        (targetNode.callee.name === 'begin' || targetNode.callee.name === 'first' || targetNode.callee.name === 'end')) {
      targetNode = targetNode.callee.obj;
    }
    var obj = this.ex(targetNode, P.atom);
    var reverse = false;
    if (args.length >= 3) {
      var txt = this.srcText(args[2]);
      if (/greater/.test(txt)) reverse = true;
      else if (/less/.test(txt)) reverse = false;
      else this.note(node.line, 'The custom sort comparator was replaced by the default ordering. Check the result.');
    }
    if (this.t === 'python') return obj + '.sort(' + (reverse ? 'reverse=True' : '') + ')';
    return obj + '.sort(' + (reverse ? '(a, b) => b.compareTo(a)' : '') + ')';
  };

  Emitter.prototype.srcText = function (node) {
    try {
      if (!node) return '';
      if (node.k === 'Call') return this.srcText(node.callee) + '(' + node.args.map(function (a) { return this.srcText(a); }, this).join(',') + ')';
      if (node.k === 'Ident') return node.name;
      if (node.k === 'Member') return this.srcText(node.obj) + '.' + node.name;
      if (node.k === 'Lit') return String(node.value);
    } catch (e) { return ''; }
    return '';
  };

  Emitter.prototype.dartStringOf = function (n) {
    if (!n) return "''";
    if (n.k === 'Lit' && n.kind === 'string') return this.dartString(n.value);
    return "'${" + this.ex(n, 0) + "}'";
  };

  Emitter.prototype.methodCall = function (objNode, name, node, py) {
    var self = this;
    var args = node.args;
    function A(i) { return self.ex(args[i], 0); }
    function all() { return args.map(function (a) { return self.ex(a, 0); }).join(', '); }
    var obj = this.ex(objNode, P.atom);
    var objType = this.typeOf(objNode);
    var isStr = objType && objType.base === 'string';

    var pyMap = {
      push_back: function () { return obj + '.append(' + all() + ')'; },
      push: function () { return obj + '.append(' + all() + ')'; },
      append: function () { return obj + '.append(' + all() + ')'; },
      add: function () { return obj + '.append(' + all() + ')'; },
      pop_back: function () { return obj + '.pop()'; },
      pop: function () { return obj + '.pop(' + all() + ')'; },
      size: function () { return 'len(' + obj + ')'; },
      length: function () { return 'len(' + obj + ')'; },
      empty: function () { return 'not ' + obj; },
      isEmpty: function () { return 'not ' + obj; },
      clear: function () { return obj + '.clear()'; },
      get: function () { return obj + '[' + A(0) + ']'; },
      at: function () { return obj + '[' + A(0) + ']'; },
      remove: function () { return obj + '.pop(' + A(0) + ')'; },
      contains: function () { return A(0) + ' in ' + obj; },
      indexOf: function () { return obj + (isStr ? '.find(' : '.index(') + A(0) + ')'; },
      charAt: function () { return obj + '[' + A(0) + ']'; },
      substring: function () { return args.length > 1 ? obj + '[' + A(0) + ':' + A(1) + ']' : obj + '[' + A(0) + ':]'; },
      substr: function () { return args.length > 1 ? obj + '[' + A(0) + ':' + A(0) + ' + ' + A(1) + ']' : obj + '[' + A(0) + ':]'; },
      toUpperCase: function () { return obj + '.upper()'; },
      toLowerCase: function () { return obj + '.lower()'; },
      trim: function () { return obj + '.strip()'; },
      strip: function () { return obj + '.strip()'; },
      equals: function () { return obj + ' == ' + A(0); },
      split: function () { return obj + '.split(' + all() + ')'; },
      join: function () {
        var et = objType && objType.elem;
        if (et && et.base === 'string') return A(0) + '.join(' + obj + ')';
        return A(0) + '.join(str(x) for x in ' + obj + ')';
      },
      toString: function () { return 'str(' + obj + ')'; },
      to_string: function () { return 'str(' + obj + ')'; },
      charCodeAt: function () { return 'ord(' + obj + '[' + A(0) + '])'; },
      toCharArray: function () { return 'list(' + obj + ')'; },
      nextInt: function () { return 'int(_read())'; },
      nextLong: function () { return 'int(_read())'; },
      nextDouble: function () { return 'float(_read())'; },
      nextFloat: function () { return 'float(_read())'; },
      next: function () { return '_read()'; },
      nextLine: function () { return 'input()'; },
      parseInt: function () { return 'int(' + A(0) + ')'; },
      parseDouble: function () { return 'float(' + A(0) + ')'; },
      startsWith: function () { return obj + '.startswith(' + A(0) + ')'; },
      endsWith: function () { return obj + '.endswith(' + A(0) + ')'; },
      replace: function () { return obj + '.replace(' + all() + ')'; },
      sort: function () { return obj + '.sort()'; },
      reverse: function () { return obj + '.reverse()'; },
      insert: function () { return obj + '.insert(' + all() + ')'; },
      front: function () { return obj + '[0]'; },
      back: function () { return obj + '[-1]'; },
      first: function () { return obj + '[0]'; },
      last: function () { return obj + '[-1]'; },
      compareTo: function () { return '((' + obj + ' > ' + A(0) + ') - (' + obj + ' < ' + A(0) + '))'; },
      toLowerCase_dup: null
    };

    var dartMap = {
      push_back: function () { return obj + '.add(' + all() + ')'; },
      push: function () { return obj + '.add(' + all() + ')'; },
      append: function () { return obj + '.add(' + all() + ')'; },
      add: function () { return obj + '.add(' + all() + ')'; },
      pop_back: function () { return obj + '.removeLast()'; },
      size: function () { return obj + '.length'; },
      length: function () { return obj + '.length'; },
      empty: function () { return obj + '.isEmpty'; },
      isEmpty: function () { return obj + '.isEmpty'; },
      clear: function () { return obj + '.clear()'; },
      get: function () { return obj + '[' + A(0) + ']'; },
      at: function () { return obj + '[' + A(0) + ']'; },
      remove: function () { return obj + '.removeAt(' + A(0) + ')'; },
      contains: function () { return obj + '.contains(' + A(0) + ')'; },
      indexOf: function () { return obj + '.indexOf(' + A(0) + ')'; },
      charAt: function () { return obj + '[' + A(0) + ']'; },
      substring: function () { return obj + '.substring(' + all() + ')'; },
      substr: function () { return obj + '.substring(' + A(0) + ', ' + A(0) + ' + ' + A(1) + ')'; },
      toUpperCase: function () { return obj + '.toUpperCase()'; },
      toLowerCase: function () { return obj + '.toLowerCase()'; },
      trim: function () { return obj + '.trim()'; },
      strip: function () { return obj + '.trim()'; },
      equals: function () { return obj + ' == ' + A(0); },
      split: function () { return obj + '.split(' + all() + ')'; },
      join: function () {
        var et = objType && objType.elem;
        if (et && et.base === 'string') return obj + '.join(' + A(0) + ')';
        return obj + '.map((x) => x.toString()).join(' + A(0) + ')';
      },
      toString: function () { return obj + '.toString()'; },
      to_string: function () { return obj + '.toString()'; },
      charCodeAt: function () { return obj + '.codeUnitAt(' + A(0) + ')'; },
      toCharArray: function () { return obj + '.split(\'\')'; },
      nextInt: function () { return 'int.parse(_read())'; },
      nextLong: function () { return 'int.parse(_read())'; },
      nextDouble: function () { return 'double.parse(_read())'; },
      nextFloat: function () { return 'double.parse(_read())'; },
      next: function () { return '_read()'; },
      nextLine: function () { return 'stdin.readLineSync()!'; },
      parseInt: function () { return 'int.parse(' + A(0) + ')'; },
      parseDouble: function () { return 'double.parse(' + A(0) + ')'; },
      startsWith: function () { return obj + '.startsWith(' + A(0) + ')'; },
      endsWith: function () { return obj + '.endsWith(' + A(0) + ')'; },
      replace: function () { return obj + '.replaceAll(' + all() + ')'; },
      sort: function () { return obj + '.sort()'; },
      reverse: function () { return obj + '.reversed.toList()'; },
      insert: function () { return obj + '.insert(' + all() + ')'; },
      front: function () { return obj + '.first'; },
      back: function () { return obj + '.last'; },
      first: function () { return obj + '.first'; },
      last: function () { return obj + '.last'; },
      compareTo: function () { return obj + '.compareTo(' + A(0) + ')'; }
    };

    if (/^next(Int|Line|Double|Long|Float)?$/.test(name) || name === 'next') {
      this.helpers.io = true;
      if (name !== 'nextLine') this.helpers.tokens = true;
    }
    var table = py ? pyMap : dartMap;
    if (table[name]) {
      var code = table[name]();
      if (code === null) return null;
      this.note(node.line, 'Call ' + name + '() mapped to the ' + (py ? 'Python' : 'Dart') + ' equivalent.');
      return { s: code, prec: P.atom };
    }
    return null;
  };

  Emitter.prototype.exPrintf = function (node) {
    var py = this.t === 'python';
    var self = this;
    var fmtNode = node.args[0];
    if (!fmtNode || fmtNode.k !== 'Lit' || fmtNode.kind !== 'string') {
      throw new TranslateError('printf/String.format needs a plain string as its first argument', node.line);
    }
    var fmt = fmtNode.value;
    var args = node.args.slice(1);
    var endsWithNewline = /\\n$/.test(fmt);
    if (endsWithNewline) fmt = fmt.slice(0, -2);
    var ai = 0;
    var out = py ? 'f"' : "'";
    for (var i = 0; i < fmt.length; i++) {
      var c = fmt[i];
      if (c === '\\') { out += c + (fmt[i + 1] || ''); i++; continue; }
      if (c !== '%') {
        out += py ? (c === '{' ? '{{' : c === '}' ? '}}' : c === '"' ? '\\"' : c)
                  : (c === '$' ? '\\$' : c === "'" ? "\\'" : c);
        continue;
      }
      var j = i + 1;
      if (fmt[j] === '%') { out += '%'; i = j; continue; }
      while (j < fmt.length && /[-+ 0#]/.test(fmt[j])) j++;
      while (j < fmt.length && /[0-9]/.test(fmt[j])) j++;
      var prec = null;
      if (fmt[j] === '.') { j++; var pp = ''; while (j < fmt.length && /[0-9]/.test(fmt[j])) { pp += fmt[j]; j++; } prec = pp; }
      var conv = fmt[j];
      if (!conv) throw new TranslateError('Unfinished printf format', node.line);
      var arg = args[ai++];
      if (!arg) throw new TranslateError('printf has more format specifiers than values', node.line);
      var ex = this.ex(arg, 0);
      if (ex.indexOf('"') >= 0) throw new TranslateError('This printf mixes a quoted string with a format specifier; use print instead', node.line);
      if (py) {
        if (conv === 'd' || conv === 'i' || conv === 's' || conv === 'c') out += '{' + ex + '}';
        else if (conv === 'f') out += '{' + ex + ':' + (prec !== null ? '.' + prec : '.6') + 'f}';
        else if (conv === 'x') out += '{' + ex + ':x}';
        else throw new TranslateError('printf format "%' + conv + '" is not supported', node.line);
      } else {
        if (conv === 'd' || conv === 'i' || conv === 's' || conv === 'c') out += '${' + ex + '}';
        else if (conv === 'f') out += '${(' + ex + ').toStringAsFixed(' + (prec !== null ? prec : 6) + ')}';
        else if (conv === 'x') out += '${(' + ex + ').toRadixString(16)}';
        else throw new TranslateError('printf format "%' + conv + '" is not supported', node.line);
      }
      i = j;
    }
    out += py ? '"' : "'";
    this.note(node.line, 'printf became a formatted string.');
    if (py) return 'print(' + out + (endsWithNewline ? ')' : ", end='')");
    return 'print(' + out + ');';
  };

  Emitter.prototype.tryStatementCall = function (node, depth) {
    var py = this.t === 'python';
    var callee = node.callee;
    var name = callee.name;
    if (name === 'set' && node.args.length === 2) {
      this.w(this.ex(callee.obj, P.atom) + '[' + this.ex(node.args[0], 0) + '] = ' + this.ex(node.args[1], 0) + (py ? '' : ';'));
      this.note(node.line, 'set(i, value) became an index assignment.');
      return true;
    }
    if (name === 'add' && node.args.length === 2 && this.srcLang === 'java') {
      this.w(this.ex(callee.obj, P.atom) + '.insert(' + this.ex(node.args[0], 0) + ', ' + this.ex(node.args[1], 0) + ')' + (py ? '' : ';'));
      return true;
    }
    return false;
  };

  /* ---------------------------------------------------------------- *
   * assembly
   * ---------------------------------------------------------------- */

  Emitter.prototype.finish = function () {
    var py = this.t === 'python';
    var head = [];
    if (py) {
      var imports = [];
      if (this.helpers.math) imports.push('import math');
      if (this.helpers.random) imports.push('import random');
      if (imports.length) head = head.concat(imports, ['']);
      var helpers = [];
      if (this.helpers.tokens) {
        helpers.push('_input_tokens = []');
        helpers.push('');
        helpers.push('def _read():');
        helpers.push('    """Next whitespace-separated value, the way cin >> and Scanner.nextInt() read."""');
        helpers.push('    global _input_tokens');
        helpers.push('    while not _input_tokens:');
        helpers.push('        _input_tokens = input().split()');
        helpers.push('    return _input_tokens.pop(0)');
        helpers.push('');
      }
      if (this.helpers.idiv || this.helpers.imod) {
        helpers.push('def _idiv(a, b):');
        helpers.push('    """Integer division that truncates toward zero, like the source language."""');
        helpers.push('    q = abs(a) // abs(b)');
        helpers.push('    return q if (a < 0) == (b < 0) else -q');
        helpers.push('');
      }
      if (this.helpers.imod) {
        helpers.push('def _imod(a, b):');
        helpers.push('    """Remainder whose sign follows the left operand, like the source language."""');
        helpers.push('    return a - _idiv(a, b) * b');
        helpers.push('');
      }
      head = head.concat(helpers);
    } else {
      var dimp = [];
      if (this.helpers.io) dimp.push("import 'dart:io';");
      if (this.helpers.math) dimp.push("import 'dart:math' as math;");
      if (dimp.length) head = head.concat(dimp, ['']);
      var dh = [];
      if (this.helpers.tokens) {
        dh.push('final List<String> _inputTokens = <String>[];');
        dh.push('String _read() {');
        dh.push('  while (_inputTokens.isEmpty) {');
        dh.push('    final line = stdin.readLineSync();');
        dh.push('    if (line == null) throw Exception(\'No more input\');');
        dh.push('    _inputTokens.addAll(line.trim().split(RegExp(r\'\\s+\')).where((s) => s.isNotEmpty));');
        dh.push('  }');
        dh.push('  return _inputTokens.removeAt(0);');
        dh.push('}');
        dh.push('');
      }
      if (this.helpers.div) {
        dh.push('num _div(num a, num b) => (a is int && b is int) ? a ~/ b : a / b;');
        dh.push('');
      }
      head = head.concat(dh);
    }

    var body = this.lines.slice();
    while (body.length && body[body.length - 1] === '') body.pop();
    while (body.length && body[0] === '') body.shift();

    var all = head.concat(body);
    var text = all.join('\n');
    if (py && !body.length) text = 'pass';
    text = text.replace(/\n{3,}/g, '\n\n');
    return { code: text + '\n', notes: this.notes, warnings: this.warnings };
  };

  /* ------------------------------------------------------------------ *
   * language detection
   * ------------------------------------------------------------------ */

  var SIGNALS = {
    cpp: [
      [/#include/, 5], [/\bstd::/, 4], [/\bcout\s*<</, 5], [/\bcin\s*>>/, 5],
      [/\bvector\s*</, 4], [/\bint\s+main\s*\(/, 5], [/\busing\s+namespace\s+std/, 5],
      [/\bendl\b/, 3], [/\bstring\s+\w+\s*=/, 2], [/\bnullptr\b/, 3], [/\bcout\b/, 3], [/\bcin\b/, 3]
    ],
    java: [
      [/\bpublic\s+class\b/, 4], [/System\.out\.print/, 5], [/\bnew\s+Scanner\s*\(/, 5],
      [/\bimport\s+java\./, 5], [/public\s+static\s+void\s+main/, 5], [/\bString\[\]\s*args/, 5],
      [/\bArrayList\s*</, 3], [/\bSystem\.in\b/, 4], [/\bboolean\b/, 2], [/\bString\b/, 1]
    ],
    js: [
      [/console\.log/, 5], [/\bfunction\s+\w+\s*\(/, 3], [/\blet\s+\w+\s*=/, 4],
      [/\bconst\s+\w+\s*=/, 3], [/=>/, 4], [/\bdocument\./, 3], [/\brequire\s*\(/, 3],
      [/\bvar\s+\w+\s*=/, 3], [/\bundefined\b/, 3], [/===/, 3], [/\bmodule\.exports\b/, 4]
    ],
    python: [
      [/^\s*def\s+\w+\s*\(.*\)\s*:/m, 5], [/^\s*elif\b/m, 4], [/^\s*print\s*\(/m, 2],
      [/\bself\b/, 3], [/^\s*from\s+\w+\s+import/m, 4], [/\bTrue\b|\bFalse\b/, 3],
      [/^\s*#/m, 1], [/^\s*for\s+\w+\s+in\s+.*:\s*$/m, 4]
    ]
  };

  function detectLanguage(src) {
    var scores = { cpp: 0, java: 0, js: 0, python: 0 };
    Object.keys(SIGNALS).forEach(function (lang) {
      SIGNALS[lang].forEach(function (pair) {
        if (pair[0].test(src)) scores[lang] += pair[1];
      });
    });
    var best = 'cpp', bestScore = -1;
    Object.keys(scores).forEach(function (k) {
      if (scores[k] > bestScore) { bestScore = scores[k]; best = k; }
    });
    var total = 0;
    Object.keys(scores).forEach(function (k) { total += scores[k]; });
    var confidence = total ? bestScore / total : 0;
    return { lang: bestScore <= 0 ? 'cpp' : best, confidence: Math.min(1, confidence), scores: scores };
  }

  /* ------------------------------------------------------------------ *
   * what the code actually uses, for the explanation panel
   * ------------------------------------------------------------------ */

  function analyze(ast) {
    var f = {
      functions: [], classes: [], loops: { count: 0, range: 0, while: 0, forIn: 0 },
      collections: {}, methods: {}, strings: false, input: false, output: false,
      switch: false, tryBlock: false, division: false, modulo: false, math: false,
      recursion: false, fields: 0, params: 0, comments: 0, prints: 0, reads: 0
    };
    var self = f;

    function visit(node, parentFunc) {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) { node.forEach(function (n) { visit(n, parentFunc); }); return; }
      switch (node.k) {
        case 'Func':
          if (self.functions.indexOf(node.name) < 0) self.functions.push(node.name);
          self.params += node.params.length;
          (node.body ? node.body.body : []).forEach(function (n) { visit(n, node.name); });
          return;
        case 'Class':
          self.classes.push(node.name);
          node.fields.forEach(function (fd) { if (fd.k === 'VarDecl') self.fields += fd.decls.length; });
          if (node.ctor) visit(node.ctor.body, 'ctor');
          node.methods.forEach(function (m) { if (m.k === 'Func') visit(m, m.name); });
          return;
        case 'VarDecl':
          node.decls.forEach(function (d) {
            if (d.type) {
              var b = normalizeType(d.type).base;
              if (['list', 'map', 'set'].indexOf(b) >= 0 || d.type.dims > 0) self.collections[b === 'list' ? 'list' : b] = true;
            }
            visit(d.init, parentFunc);
          });
          return;
        case 'For': self.loops.count++; visit(node.body, parentFunc); visit(node.init, parentFunc); return;
        case 'While': self.loops.while++; visit(node.body, parentFunc); return;
        case 'DoWhile': self.loops.while++; visit(node.body, parentFunc); return;
        case 'ForIn': self.loops.forIn++; visit(node.body, parentFunc); return;
        case 'Print': self.output = true; self.prints++; return;
        case 'Read': self.input = true; self.reads++; return;
        case 'Switch': self.switch = true; node.cases.forEach(function (c) { visit(c.body, parentFunc); }); return;
        case 'Try': self.tryBlock = true; visit(node.body, parentFunc); node.catches.forEach(function (c) { visit(c.body, parentFunc); }); return;
        case 'Comment': self.comments++; return;
        case 'Binary':
          if (node.op === '/') self.division = true;
          if (node.op === '%') self.modulo = true;
          visit(node.left, parentFunc); visit(node.right, parentFunc); return;
        case 'Call':
          if (node.callee.k === 'Ident' && node.callee.name === parentFunc) self.recursion = true;
          if (node.callee.k === 'Member') self.methods[node.callee.name] = true;
          var dn = (function d(n) { if (!n) return null; if (n.k === 'Ident') return n.name; if (n.k === 'Member') { var o = d(n.obj); return o ? o + '.' + n.name : null; } return null; })(node.callee);
          if (dn && /^Math\.|^math\./.test(dn)) self.math = true;
          if (dn && /print/.test(dn)) self.output = true;
          if (dn && /next|parseInt|parseDouble/.test(dn)) self.input = true;
          visit(node.args, parentFunc); visit(node.callee, parentFunc); return;
        default:
          ['body', 'cons', 'alt', 'expr', 'value', 'test', 'init', 'update', 'iter', 'disc', 'index', 'obj', 'target', 'arg', 'left', 'right', 'callee'].forEach(function (key) {
            if (node[key] && typeof node[key] === 'object') visit(node[key], parentFunc);
          });
          if (Array.isArray(node.items)) visit(node.items, parentFunc);
          return;
      }
    }
    visit(ast.body, null);
    if (f.methods.toUpperCase || f.methods.toLowerCase || f.methods.substring || f.methods.charAt || f.methods.length) f.strings = true;
    return f;
  }

  var LANG_INFO = {
    cpp: { name: 'C++', typed: true, semi: true, indent: false, entry: 'int main()', nullSafe: false, dynamic: false },
    java: { name: 'Java', typed: true, semi: true, indent: false, entry: 'public static void main(String[] args)', nullSafe: false, dynamic: false },
    js: { name: 'JavaScript', typed: false, semi: true, indent: false, entry: 'the top of the file', nullSafe: false, dynamic: true },
    python: { name: 'Python', typed: false, semi: false, indent: true, entry: 'the top of the file', nullSafe: false, dynamic: true },
    dart: { name: 'Dart', typed: true, semi: true, indent: false, entry: 'void main()', nullSafe: true, dynamic: false }
  };

  function explainDifferences(f, srcLang, target) {
    var out = [];
    var S = LANG_INFO[srcLang] || LANG_INFO.cpp;
    var T = LANG_INFO[target] || LANG_INFO.python;

    if (f.hasMain && target === 'python') {
      out.push({
        title: 'Entry point',
        text: S.name + ' starts at ' + S.entry + '. Python has no main function, so the body of main now runs at the top level of the file, after the helper functions are defined.'
      });
    } else if (f.hasMain && target === 'dart') {
      out.push({
        title: 'Entry point',
        text: 'Both languages start at main, so the body moved across unchanged and the other functions stay outside it, exactly as in ' + S.name + '.'
      });
    } else if (!f.hasMain && target === 'dart') {
      out.push({
        title: 'Entry point',
        text: 'Dart runs a function called main, so the statements that sat at the top of the ' + S.name + ' file are now wrapped in one. The functions themselves stay outside it and keep their names.'
      });
    }

    if (S.typed && !T.typed) {
      out.push({
        title: 'Types',
        text: S.name + ' needs a type on every variable and parameter. ' + T.name + ' does not: a name simply holds a value, and the value carries its own type. All the type words were removed, which is why the ' + T.name + ' lines are shorter. The logic is unchanged.'
      });
    } else if (!S.typed && T.typed) {
      out.push({
        title: 'Types',
        text: S.name + ' lets a variable hold anything, but ' + T.name + ' wants a declared type. The translator inferred one from how each variable is used, so check anything the source never made explicit.'
      });
    } else if (S.typed && T.typed) {
      out.push({
        title: 'Types',
        text: 'Both languages are statically typed, so declarations were kept, but the type names differ: int stays int, double stays double, a C++ string becomes Dart String, and a char becomes a one-character String.'
      });
    }

    if (S.semi && T.indent) {
      out.push({
        title: 'Braces and semicolons',
        text: T.name + ' uses indentation to mark blocks instead of { } and needs no ; at the end of a line. Every brace pair became one level of indentation (4 spaces), so the nesting you see is the same nesting the ' + S.name + ' had.'
      });
    } else if (!S.semi && T.semi) {
      out.push({
        title: 'Braces and semicolons',
        text: T.name + ' needs { } and a ; on each statement, so the indentation of the source was turned back into explicit blocks.'
      });
    }

    if (f.loops.count || f.loops.range) {
      out.push({
        title: 'Counting loops',
        text: S.name + ' writes the counter by hand: start, condition, step. ' + (target === 'python'
          ? 'Python has for/range for that shape: range(n) gives 0..n-1, which matches the "i < n" test, and range(a, b, step) covers the rest.'
          : 'Dart keeps the C-style for loop, so the counter stayed as it was.')
      });
    }
    if (f.loops.forIn) {
      out.push({
        title: 'Loops over a collection',
        text: 'Looping over each element (for x : items) became ' + (target === 'python'
          ? 'for x in items, which walks the values directly instead of using an index.'
          : 'for (final x in items), which is the Dart form of the same idea.')
      });
    }
    if (f.loops.while) {
      out.push({
        title: 'while loops',
        text: 'A while loop exists in both languages with the same meaning, so the condition and body moved across unchanged. A do/while became ' + (target === 'python' ? 'while True with a break at the end of the body, because Python has no do/while.' : 'do { } while (condition); as in the source.')
      });
    }
    if (f.collections.list) {
      out.push({
        title: 'Collections',
        text: 'A C++ vector / Java ArrayList / JS array became ' + (target === 'python' ? 'a Python list' : 'a Dart List') + '. The size is no longer declared: it grows and shrinks as you add and remove items. push_back/add became ' + (target === 'python' ? 'append' : 'add') + ', size()/length became ' + (target === 'python' ? 'len(...)' : '.length') + ', and index access v[i] works the same way in both.'
      });
    }
    if (f.collections.map || f.collections.set) {
      out.push({
        title: 'Maps and sets',
        text: 'Hash-based containers keep their behaviour: a map still stores key/value pairs and a set still refuses duplicates. The class names differ (HashMap/HashSet versus ' + (target === 'python' ? 'dict/set' : 'Map/Set') + '), and both languages allow the short literal form used here.'
      });
    }
    if (f.strings) {
      out.push({
        title: 'Text',
        text: 'In ' + S.name + ' a string is an object with methods such as length() and substring(). ' + (target === 'python'
          ? 'In Python text is an immutable sequence: len(s) replaces length(), s[a:b] replaces substring, s.upper() replaces toUpperCase, and == compares the contents, so .equals() is not needed.'
          : 'In Dart String is also immutable, but the methods keep their names (length, substring, toUpperCase), so only the calling style changed.')
      });
    }
    if (f.input) {
      out.push({
        title: 'Reading input',
        text: 'Reading a value from the keyboard became a single call that returns one line of text. Because text and numbers are different types, ' + (target === 'python' ? 'the read is wrapped in int(...) or float(...) so the variable keeps the number type it had in ' + S.name + '.' : 'the line is parsed with int.parse or double.parse, which is how Dart turns text into a number.')
      });
    }
    if (f.output) {
      out.push({
        title: 'Printing',
        text: 'Chained stream output (cout << ... << endl) became one print call. ' + S.name + ' glues the pieces together with no separator; the target string is built the same way, ' + (target === 'python' ? 'using an f-string such as f"Total: {total}".' : 'using Dart string interpolation such as \'Total: $total\'.')
      });
    }
    if (f.division) {
      out.push({
        title: 'Integer division',
        text: 'This is the difference most likely to break a program quietly. In ' + S.name + ' dividing two ints throws the fraction away, and 7 / 2 is 3. ' + (target === 'python'
          ? 'In Python 7 / 2 is 3.5 and // rounds down instead of toward zero, so -7 / 2 would give -4 instead of -3. The translator therefore emits a tiny _idiv helper that reproduces the original rounding exactly.'
          : 'In Dart / always produces a double, so integer division is written ~/, which truncates exactly like the original.')
      });
    }
    if (f.modulo) {
      out.push({
        title: 'Remainder',
        text: 'The % operator agrees on positive numbers and disagrees on negatives: C++, Java and JavaScript keep the sign of the left value (-7 % 2 is -1), while Python follows the divisor (-7 % 2 is 1). ' + (target === 'python'
          ? 'The translator uses a small _imod helper so negative values still match the source.'
          : 'Dart\'s .remainder() keeps the sign of the left value, matching the source.')
      });
    }
    if (f.classes.length) {
      out.push({
        title: 'Classes and objects',
        text: 'A class keeps its fields and methods, but the plumbing differs. ' + (target === 'python'
          ? 'In Python the constructor is __init__, each field is created by assigning self.name inside it, and every method receives self as its first parameter, which is why field reads became self.field.'
          : 'In Dart fields are declared with their types inside the class, the constructor has the class name, and this. is only needed when a parameter shadows a field.')
      });
    }
    if (f.switch) {
      out.push({
        title: 'switch',
        text: target === 'python'
          ? 'Python has no classic switch, so the cases became an if/elif chain comparing the same value. Each case still stops where its break was, so no case falls into the next one.'
          : 'Dart has switch, but no implicit fall-through: each case ends with break, exactly like the source.'
      });
    }
    if (f.tryBlock) {
      out.push({
        title: 'Error handling',
        text: target === 'python'
          ? 'try/catch became try/except, and the exception class names were mapped to Python ones (for example ArithmeticException became ZeroDivisionError).'
          : 'try/catch keeps its shape; Dart writes it as try { } on Exception catch (e) { }.'
      });
    }
    if (f.math) {
      out.push({
        title: 'Math functions',
        text: 'Math.sqrt, Math.pow and friends live in a library in both languages. ' + (target === 'python'
          ? 'Python needs import math, and max/min/abs are built in, so they are called directly.'
          : 'Dart needs import \'dart:math\', and abs/floor/ceil are methods on the number itself.')
      });
    }
    if (T.nullSafe && f.classes.length) {
      out.push({
        title: 'Null safety',
        text: 'Dart 3 refuses to let a variable be null unless its type allows it. A field declared without a value therefore became "late", which promises it will be assigned before it is read, usually in the constructor.'
      });
    }
    if (f.recursion) {
      out.push({
        title: 'Recursion',
        text: 'A function that calls itself works the same way in both languages. Only the syntax around the call changed, so the call order and the result are identical.'
      });
    }
    if (f.comments) {
      out.push({
        title: 'Comments',
        text: 'Comments were carried over. ' + (target === 'python' ? 'Python marks them with # instead of //.' : 'Dart uses the same // and /* */ markers as the source.')
      });
    }
    return out;
  }

  /* ------------------------------------------------------------------ *
   * public entry point
   * ------------------------------------------------------------------ */

  var LANGS = {
    sources: [
      { id: 'cpp', label: 'C++' },
      { id: 'java', label: 'Java' },
      { id: 'js', label: 'JavaScript' }
    ],
    targets: [
      { id: 'python', label: 'Python' },
      { id: 'dart', label: 'Dart' }
    ]
  };

  function translate(source, opts) {
    opts = opts || {};
    var srcLang = opts.srcLang && opts.srcLang !== 'auto' ? opts.srcLang : detectLanguage(source).lang;
    var target = opts.target || 'python';
    if (srcLang === target) {
      throw new TranslateError('The source and target languages are the same', 1);
    }
    if (!source || !source.trim()) {
      throw new TranslateError('There is no code to translate', 1);
    }
    ACTIVE_SRC_LANG = srcLang;
    var toks = tokenize(source);
    var parser = new Parser(toks, { srcLang: srcLang });
    var ast = parser.parseProgram();
    var emitter = new Emitter(ast, { target: target, srcLang: srcLang });
    var result = emitter.emitProgram();
    var features = analyze(ast);
    result.detected = srcLang;
    result.detectedName = (LANG_INFO[srcLang] || {}).name || srcLang;
    result.targetName = (LANG_INFO[target] || {}).name || target;
    features.hasMain = !!emitter.hasMain;
    result.explanations = explainDifferences(features, srcLang, target);
    result.features = features;
    result.stats = {
      functions: features.functions.length,
      classes: features.classes.length,
      loops: features.loops.count + features.loops.while + features.loops.forIn,
      notes: result.notes.length
    };
    return result;
  }

  var api = {
    translate: translate,
    detectLanguage: detectLanguage,
    LANGS: LANGS,
    TranslateError: TranslateError,
    version: '1.0.0'
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Code97 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
