/* Code 97 - page wiring. The translation itself lives in translator.js. */
(function () {
  'use strict';

  var el = function (id) { return document.getElementById(id); };

  var sourceEl = el('source');
  var gutterEl = el('gutter');
  var sourceLangEl = el('source-lang');
  var targetLangEl = el('target-lang');
  var examplesEl = el('examples');
  var translateBtn = el('translate');
  var clearBtn = el('clear');
  var copyBtn = el('copy');
  var saveBtn = el('save');
  var outputEl = el('output');
  var outputCodeEl = el('output-code');
  var statusEl = el('status');
  var sourceMetaEl = el('source-meta');
  var resultMetaEl = el('result-meta');
  var badgeEl = el('route-badge');
  var explainPanel = el('explain-panel');
  var explainEl = el('explain');
  var explainCountEl = el('explain-count');
  var notesPanel = el('notes-panel');
  var notesEl = el('notes');
  var notesCountEl = el('notes-count');
  var themeBtn = el('theme-toggle');

  var state = {
    target: 'python',
    result: null,
    lastError: null
  };

  /* ------------------------------------------------------------------ *
   * examples
   * ------------------------------------------------------------------ */

  var EXAMPLES = [
    {
      name: 'C++ - grades report',
      lang: 'cpp',
      target: 'python',
      code: [
        '#include <iostream>',
        '#include <vector>',
        '#include <string>',
        'using namespace std;',
        '',
        'double average(vector<int> scores) {',
        '    int total = 0;',
        '    for (int i = 0; i < scores.size(); i++) {',
        '        total += scores[i];',
        '    }',
        '    return (double) total / scores.size();',
        '}',
        '',
        'int main() {',
        '    vector<int> scores = {72, 95, 88, 64};',
        '    cout << "Average: " << average(scores) << endl;',
        '    if (average(scores) >= 80) {',
        '        cout << "Good result" << endl;',
        '    } else {',
        '        cout << "Keep practicing" << endl;',
        '    }',
        '    return 0;',
        '}'
      ].join('\n')
    },
    {
      name: 'Java - student class',
      lang: 'java',
      target: 'dart',
      code: [
        'public class Student {',
        '    String name;',
        '    int[] marks;',
        '',
        '    Student(String name, int[] marks) {',
        '        this.name = name;',
        '        this.marks = marks;',
        '    }',
        '',
        '    int total() {',
        '        int sum = 0;',
        '        for (int i = 0; i < marks.length; i++) {',
        '            sum += marks[i];',
        '        }',
        '        return sum;',
        '    }',
        '',
        '    String describe() {',
        '        return name + " scored " + total();',
        '    }',
        '}'
      ].join('\n')
    },
    {
      name: 'C++ - guessing game loop',
      lang: 'cpp',
      target: 'python',
      code: [
        '#include <iostream>',
        'using namespace std;',
        '',
        'int main() {',
        '    int secret = 7;',
        '    int guess = 0;',
        '    int tries = 0;',
        '    while (guess != secret) {',
        '        cout << "Guess a number: ";',
        '        cin >> guess;',
        '        tries++;',
        '        if (guess < secret) {',
        '            cout << "Higher" << endl;',
        '        } else if (guess > secret) {',
        '            cout << "Lower" << endl;',
        '        }',
        '    }',
        '    cout << "Correct in " << tries << " tries" << endl;',
        '    return 0;',
        '}'
      ].join('\n')
    },
    {
      name: 'JavaScript - average score',
      lang: 'js',
      target: 'python',
      code: [
        'function average(numbers) {',
        '    let total = 0;',
        '    for (const n of numbers) {',
        '        total += n;',
        '    }',
        '    return total / numbers.length;',
        '}',
        '',
        'const scores = [72, 95, 88, 64];',
        'console.log("Average: " + average(scores));',
        'if (average(scores) >= 80) {',
        '    console.log("Good result");',
        '} else {',
        '    console.log("Keep practicing");',
        '}'
      ].join('\n')
    },
    {
      name: 'C++ - simple menu (switch)',
      lang: 'cpp',
      target: 'dart',
      code: [
        '#include <iostream>',
        'using namespace std;',
        '',
        'int main() {',
        '    int choice = 2;',
        '    switch (choice) {',
        '        case 1:',
        '            cout << "Add" << endl;',
        '            break;',
        '        case 2:',
        '            cout << "Remove" << endl;',
        '            break;',
        '        default:',
        '            cout << "Unknown" << endl;',
        '    }',
        '    return 0;',
        '}'
      ].join('\n')
    }
  ];

  EXAMPLES.forEach(function (ex, i) {
    var opt = document.createElement('option');
    opt.value = String(i);
    opt.textContent = ex.name;
    examplesEl.appendChild(opt);
  });

  examplesEl.addEventListener('change', function () {
    var idx = examplesEl.value;
    if (idx === '') return;
    var ex = EXAMPLES[Number(idx)];
    sourceEl.value = ex.code;
    sourceLangEl.value = ex.lang;
    setTarget(ex.target);
    examplesEl.value = '';
    refreshSourceMeta();
    translate({ scroll: true });
  });

  /* ------------------------------------------------------------------ *
   * highlighting
   * ------------------------------------------------------------------ */

  var KEYWORDS = {
    python: ('def return if elif else for while in not and or import from as class try except finally raise break continue ' +
      'True False None lambda global pass is with yield assert del nonlocal').split(' '),
    dart: ('void int double bool String List Map Set var final late const if else for while do switch case default break ' +
      'continue return class extends implements import as try catch finally throw true false null dynamic num on new ' +
      'required static get set this super').split(' '),
    cpp: ('include int long double float char bool void string vector const return if else for while do switch case default ' +
      'break continue class public private protected struct using namespace std cout cin endl new delete true false').split(' '),
    java: ('public private protected class static void int long double float char boolean String new return if else for while ' +
      'do switch case default break continue try catch finally throw import package extends implements true false null this').split(' '),
    js: ('function const let var return if else for while do switch case default break continue class new try catch finally ' +
      'throw import export from of in typeof true false null undefined async await').split(' ')
  };

  var KW_SETS = {};
  Object.keys(KEYWORDS).forEach(function (k) {
    KW_SETS[k] = {};
    KEYWORDS[k].forEach(function (w) { KW_SETS[k][w] = true; });
  });

  function esc(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function highlight(code, lang) {
    var kw = KW_SETS[lang] || {};
    var out = '';
    var i = 0;
    var n = code.length;
    var lineComments = lang === 'python' ? '#' : '//';

    function readWhile(pred) {
      var start = i;
      while (i < n && pred(code[i])) i++;
      return code.slice(start, i);
    }

    while (i < n) {
      var c = code[i];

      if (c === lineComments[0] && code.substr(i, lineComments.length) === lineComments) {
        var com = readWhile(function (ch) { return ch !== '\n'; });
        out += '<span class="tok-com">' + esc(com) + '</span>';
        continue;
      }
      if (c === '/' && code[i + 1] === '*') {
        var end = code.indexOf('*/', i + 2);
        end = end < 0 ? n : end + 2;
        out += '<span class="tok-com">' + esc(code.slice(i, end)) + '</span>';
        i = end;
        continue;
      }
      if (c === '"' || c === "'" || c === '`') {
        var q = c;
        var start = i;
        i++;
        while (i < n) {
          if (code[i] === '\\') { i += 2; continue; }
          if (code[i] === q) { i++; break; }
          if (code[i] === '\n' && q !== '`') break;
          i++;
        }
        out += '<span class="tok-str">' + esc(code.slice(start, i)) + '</span>';
        continue;
      }
      if (c >= '0' && c <= '9') {
        var num = readWhile(function (ch) { return /[0-9a-fA-FxX._]/.test(ch); });
        out += '<span class="tok-num">' + esc(num) + '</span>';
        continue;
      }
      if (/[A-Za-z_$]/.test(c)) {
        var word = readWhile(function (ch) { return /[A-Za-z0-9_$]/.test(ch); });
        var next = code[i];
        if (kw[word]) out += '<span class="tok-key">' + esc(word) + '</span>';
        else if (next === '(') out += '<span class="tok-fn">' + esc(word) + '</span>';
        else out += esc(word);
        continue;
      }
      out += esc(c);
      i++;
    }
    return out;
  }

  /* ------------------------------------------------------------------ *
   * small helpers
   * ------------------------------------------------------------------ */

  function setStatus(kind, html) {
    if (!kind) {
      statusEl.className = 'status';
      statusEl.innerHTML = '';
      return;
    }
    statusEl.className = 'status is-visible ' + kind;
    statusEl.innerHTML = html;
  }

  function setTarget(target) {
    state.target = target;
    Array.prototype.forEach.call(targetLangEl.querySelectorAll('button'), function (b) {
      var on = b.getAttribute('data-target') === target;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    try { localStorage.setItem('code97.target', target); } catch (e) {}
  }

  function refreshSourceMeta() {
    var text = sourceEl.value;
    var lines = text ? text.split('\n').length : 0;
    sourceMetaEl.textContent = lines + (lines === 1 ? ' line' : ' lines');
    var nums = [];
    for (var i = 1; i <= Math.max(lines, 1); i++) nums.push(i);
    gutterEl.textContent = nums.join('\n');
  }

  function currentLang() {
    var v = sourceLangEl.value;
    if (v !== 'auto') return v;
    return null;
  }

  function plural(n, word) {
    return n + ' ' + word + (n === 1 ? '' : 's');
  }

  function langName(id) {
    return { cpp: 'C++', java: 'Java', js: 'JavaScript', python: 'Python', dart: 'Dart' }[id] || id;
  }

  /* ------------------------------------------------------------------ *
   * translate
   * ------------------------------------------------------------------ */

  function translate(opts) {
    var code = sourceEl.value;
    if (!code.trim()) {
      setStatus('err', '<strong>Nothing to translate.</strong><span class="status-detail">Paste some code, or pick an example.</span>');
      return;
    }

    var res;
    try {
      res = window.Code97.translate(code, { srcLang: currentLang() || 'auto', target: state.target });
    } catch (e) {
      state.lastError = e;
      var line = e && e.line ? e.line : 0;
      var where = line ? 'line ' + line : 'the code';
      setStatus('err',
        '<strong>Stopped at ' + esc(where) + '.</strong>' +
        '<span class="status-detail">' + esc(e && e.message ? e.message : 'That code could not be parsed.') +
        '<br>The built-in translator refuses to guess: it stopped instead of writing code that looks right and is not. ' +
        'Rewriting that line, or using the AI option below, will get you past it.</span>');
      explainPanel.hidden = true;
      notesPanel.hidden = true;
      badgeEl.hidden = true;
      resultMetaEl.textContent = '';
      copyBtn.disabled = true;
      saveBtn.disabled = true;
      return;
    }

    state.lastError = null;
    state.result = res;

    var lang = state.target === 'python' ? 'python' : 'dart';
    outputCodeEl.className = '';
    outputCodeEl.innerHTML = highlight(res.code, lang);

    badgeEl.hidden = false;
    badgeEl.textContent = langName(res.detected) + ' \u2192 ' + langName(state.target);

    var lines = res.code.split('\n').length - 1;
    resultMetaEl.textContent = lines + ' lines';

    copyBtn.disabled = false;
    saveBtn.disabled = false;

    var detectedNote = '';
    if (sourceLangEl.value === 'auto') {
      detectedNote = ' Detected ' + langName(res.detected) + '.';
    }
    setStatus('ok',
      '<strong>Translated ' + langName(res.detected) + ' to ' + langName(state.target) + '.</strong>' +
      '<span class="status-detail">' + plural(res.explanations.length, 'difference') + ' explained below.' +
      detectedNote + (res.notes.length ? ' ' + plural(res.notes.length, 'line note') + '.' : '') + '</span>');

    explainEl.innerHTML = '';
    res.explanations.forEach(function (item) {
      var div = document.createElement('div');
      div.className = 'explain-item';
      var h = document.createElement('h3');
      h.textContent = item.title;
      var p = document.createElement('p');
      p.textContent = item.text;
      div.appendChild(h);
      div.appendChild(p);
      explainEl.appendChild(div);
    });
    explainPanel.hidden = res.explanations.length === 0;
    explainCountEl.textContent = plural(res.explanations.length, 'point');

    notesEl.innerHTML = '';
    res.notes.forEach(function (note) {
      var li = document.createElement('li');
      var span = document.createElement('span');
      span.className = 'note-line';
      span.textContent = note.line ? 'line ' + note.line : 'note';
      var txt = document.createElement('span');
      txt.textContent = note.text;
      li.appendChild(span);
      li.appendChild(txt);
      notesEl.appendChild(li);
    });
    notesPanel.hidden = res.notes.length === 0;
    notesCountEl.textContent = plural(res.notes.length, 'note');

    if (opts && opts.scroll && window.innerWidth < 900) {
      var panel = outputEl.closest('.panel');
      if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    try {
      localStorage.setItem('code97.source', code);
      localStorage.setItem('code97.lang', sourceLangEl.value);
    } catch (e) {}
  }

  /* ------------------------------------------------------------------ *
   * copy / save
   * ------------------------------------------------------------------ */

  function copyOut() {
    if (!state.result) return;
    var text = state.result.code;
    var done = function () {
      copyBtn.textContent = 'Copied';
      setTimeout(function () { copyBtn.textContent = 'Copy'; }, 1400);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text, done); });
    } else {
      fallbackCopy(text, done);
    }
  }

  function fallbackCopy(text, done) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch (e) {}
    document.body.removeChild(ta);
  }

  function saveOut() {
    if (!state.result) return;
    var ext = state.target === 'python' ? 'py' : 'dart';
    var blob = new Blob([state.result.code], { type: 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'code97.' + ext;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  /* ------------------------------------------------------------------ *
   * optional AI translation
   * ------------------------------------------------------------------ */

  var PROVIDERS = {
    gemini: {
      label: 'Google Gemini',
      defaultModel: 'gemini-2.5-flash',
      endpoint: function (model, key) {
        return 'https://generativelanguage.googleapis.com/v1beta/models/' +
          encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key);
      },
      request: function (model, key, system, user) {
        return fetch(this.endpoint(model, key), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: 'user', parts: [{ text: user }] }],
            generationConfig: { temperature: 0.1, responseMimeType: 'application/json' }
          })
        });
      },
      read: function (data) {
        var parts = data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
        if (!parts || !parts.length) throw new Error('The model returned no text.');
        return parts.map(function (p) { return p.text || ''; }).join('');
      }
    },
    openai: {
      label: 'OpenAI',
      defaultModel: 'gpt-4o-mini',
      endpoint: function () { return 'https://api.openai.com/v1/chat/completions'; },
      request: function (model, key, system, user) {
        return fetch(this.endpoint(), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + key
          },
          body: JSON.stringify({
            model: model,
            temperature: 0.1,
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: system },
              { role: 'user', content: user }
            ]
          })
        });
      },
      read: function (data) {
        var txt = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
        if (!txt) throw new Error('The model returned no text.');
        return txt;
      }
    }
  };

  var aiKeyEl = el('ai-key');
  var aiModelEl = el('ai-model');
  var aiProviderEl = el('ai-provider');
  var aiHintEl = el('ai-hint');

  function loadAiSettings() {
    var provider = 'gemini', model = '', key = '';
    try {
      provider = localStorage.getItem('code97.ai.provider') || 'gemini';
      model = localStorage.getItem('code97.ai.model') || '';
      key = localStorage.getItem('code97.ai.key') || '';
    } catch (e) {}
    aiProviderEl.value = provider;
    aiModelEl.value = model || PROVIDERS[provider].defaultModel;
    aiKeyEl.value = key;
    updateAiHint();
  }

  function updateAiHint() {
    var provider = aiProviderEl.value;
    var key = aiKeyEl.value.trim();
    if (!key) {
      aiHintEl.textContent = provider === 'gemini'
        ? 'Get a free key from Google AI Studio, then paste it here.'
        : 'Create a key on the OpenAI platform, then paste it here.';
    } else {
      aiHintEl.textContent = 'Key saved in this browser only. Requests go directly to ' + PROVIDERS[provider].label + '.';
    }
  }

  function aiSystemPrompt() {
    return [
      'You translate source code between programming languages for students.',
      'Return JSON only, matching this shape:',
      '{"detected_language":"C++|Java|JavaScript|Python|Dart","code":"the translated program",',
      ' "notes":[{"line":<number>,"note":"what changed on that source line"}],',
      ' "explanations":[{"title":"short title","text":"2-3 sentences comparing the two languages for this program"}]}',
      'Rules: preserve behaviour exactly, keep the same variable and function names, keep comments,',
      'do not invent features, do not add dependencies, and if something cannot be translated faithfully,',
      'put it in notes instead of silently changing the logic.'
    ].join(' ');
  }

  function aiUserPrompt(code, target) {
    return 'Translate this program to ' + langName(target) + '.\n\n```\n' + code + '\n```';
  }

  function parseModelJson(text) {
    var t = String(text || '').trim();
    var fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fence) t = fence[1].trim();
    var start = t.indexOf('{');
    var end = t.lastIndexOf('}');
    if (start >= 0 && end > start) t = t.slice(start, end + 1);
    return JSON.parse(t);
  }

  function translateWithAI() {
    var code = sourceEl.value;
    var provider = aiProviderEl.value;
    var model = (aiModelEl.value || PROVIDERS[provider].defaultModel).trim();
    var key = aiKeyEl.value.trim();

    if (!code.trim()) {
      setStatus('err', '<strong>Nothing to translate.</strong><span class="status-detail">Paste some code first.</span>');
      return;
    }
    if (!key) {
      setStatus('err', '<strong>No API key yet.</strong><span class="status-detail">Open the AI section, paste your ' +
        esc(PROVIDERS[provider].label) + ' key, and try again.</span>');
      return;
    }

    try {
      localStorage.setItem('code97.ai.provider', provider);
      localStorage.setItem('code97.ai.model', model);
      localStorage.setItem('code97.ai.key', key);
    } catch (e) {}

    var btn = el('ai-run');
    btn.disabled = true;
    btn.textContent = 'Working...';
    setStatus('busy', '<strong>Asking ' + esc(PROVIDERS[provider].label) + '.</strong><span class="status-detail">This can take a few seconds.</span>');

    PROVIDERS[provider].request(model, key, aiSystemPrompt(), aiUserPrompt(code, state.target))
      .then(function (res) {
        return res.text().then(function (body) {
          if (!res.ok) {
            var detail = body;
            try {
              var parsed = JSON.parse(body);
              detail = (parsed.error && (parsed.error.message || parsed.error.status)) || body;
            } catch (e) {}
            throw new Error('The provider answered ' + res.status + ': ' + String(detail).slice(0, 300));
          }
          var data = JSON.parse(body);
          return PROVIDERS[provider].read(data);
        });
      })
      .then(function (text) {
        var data = parseModelJson(text);
        if (!data.code) throw new Error('The answer had no code field.');

        var lang = state.target === 'python' ? 'python' : 'dart';
        state.result = { code: data.code, notes: data.notes || [], explanations: data.explanations || [], detected: data.detected_language || 'source' };
        outputCodeEl.className = '';
        outputCodeEl.innerHTML = highlight(data.code, lang);
        badgeEl.hidden = false;
        badgeEl.textContent = (data.detected_language || 'AI') + ' \u2192 ' + langName(state.target);
        resultMetaEl.textContent = (data.code.split('\n').length - 1) + ' lines, by ' + PROVIDERS[provider].label;
        copyBtn.disabled = false;
        saveBtn.disabled = false;

        explainEl.innerHTML = '';
        (data.explanations || []).forEach(function (item) {
          var div = document.createElement('div');
          div.className = 'explain-item';
          var h = document.createElement('h3');
          h.textContent = item.title || 'Difference';
          var p = document.createElement('p');
          p.textContent = item.text || '';
          div.appendChild(h);
          div.appendChild(p);
          explainEl.appendChild(div);
        });
        explainPanel.hidden = !(data.explanations && data.explanations.length);
        explainCountEl.textContent = plural((data.explanations || []).length, 'point');

        notesEl.innerHTML = '';
        (data.notes || []).forEach(function (note) {
          var li = document.createElement('li');
          var span = document.createElement('span');
          span.className = 'note-line';
          span.textContent = note.line ? 'line ' + note.line : 'note';
          var txt = document.createElement('span');
          txt.textContent = note.note || '';
          li.appendChild(span);
          li.appendChild(txt);
          notesEl.appendChild(li);
        });
        notesPanel.hidden = !(data.notes && data.notes.length);
        notesCountEl.textContent = plural((data.notes || []).length, 'note');

        setStatus('ok', '<strong>Translated by ' + esc(PROVIDERS[provider].label) + '.</strong>' +
          '<span class="status-detail">AI output is a suggestion: run it before you rely on it.</span>');
      })
      .catch(function (err) {
        var msg = err && err.message ? err.message : String(err);
        var hint = /Failed to fetch|NetworkError|Load failed/i.test(msg)
          ? ' The browser could not reach the provider. That usually means the network blocked the request, or the key is not allowed from a browser.'
          : '';
        setStatus('err', '<strong>AI translation failed.</strong><span class="status-detail">' + esc(msg) + esc(hint) + '</span>');
      })
      .then(function () {
        btn.disabled = false;
        btn.textContent = 'Translate with AI';
      });
  }

  /* ------------------------------------------------------------------ *
   * theme
   * ------------------------------------------------------------------ */

  function setTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    themeBtn.querySelector('.theme-label').textContent = theme === 'dark' ? 'Light' : 'Dark';
    try { localStorage.setItem('code97.theme', theme); } catch (e) {}
  }

  /* ------------------------------------------------------------------ *
   * wiring
   * ------------------------------------------------------------------ */

  translateBtn.addEventListener('click', function () { translate({ scroll: true }); });
  copyBtn.addEventListener('click', copyOut);
  saveBtn.addEventListener('click', saveOut);

  clearBtn.addEventListener('click', function () {
    sourceEl.value = '';
    refreshSourceMeta();
    state.result = null;
    outputCodeEl.className = 'placeholder';
    outputCodeEl.textContent = 'Your translated code appears here.';
    copyBtn.disabled = true;
    saveBtn.disabled = true;
    badgeEl.hidden = true;
    resultMetaEl.textContent = '';
    explainPanel.hidden = true;
    notesPanel.hidden = true;
    setStatus(null);
    sourceEl.focus();
  });

  targetLangEl.addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-target]');
    if (!btn) return;
    setTarget(btn.getAttribute('data-target'));
    if (sourceEl.value.trim()) translate({ scroll: true });
  });

  sourceEl.addEventListener('input', refreshSourceMeta);
  sourceEl.addEventListener('scroll', function () { gutterEl.scrollTop = sourceEl.scrollTop; });

  sourceEl.addEventListener('keydown', function (e) {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      translate();
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      var start = sourceEl.selectionStart;
      var end = sourceEl.selectionEnd;
      sourceEl.value = sourceEl.value.slice(0, start) + '    ' + sourceEl.value.slice(end);
      sourceEl.selectionStart = sourceEl.selectionEnd = start + 4;
      refreshSourceMeta();
    }
  });

  themeBtn.addEventListener('click', function () {
    var cur = document.documentElement.getAttribute('data-theme');
    setTheme(cur === 'dark' ? 'light' : 'dark');
  });

  aiProviderEl.addEventListener('change', function () {
    aiModelEl.value = PROVIDERS[aiProviderEl.value].defaultModel;
    updateAiHint();
  });
  aiKeyEl.addEventListener('input', updateAiHint);
  el('ai-run').addEventListener('click', translateWithAI);
  el('ai-forget').addEventListener('click', function () {
    aiKeyEl.value = '';
    try { localStorage.removeItem('code97.ai.key'); } catch (e) {}
    updateAiHint();
    setStatus('ok', '<strong>Key removed from this browser.</strong>');
  });

  /* ------------------------------------------------------------------ *
   * start
   * ------------------------------------------------------------------ */

  (function start() {
    var theme = 'dark';
    var savedSource = '';
    var savedLang = 'auto';
    var savedTarget = 'python';
    try {
      theme = localStorage.getItem('code97.theme') || 'dark';
      savedSource = localStorage.getItem('code97.source') || '';
      savedLang = localStorage.getItem('code97.lang') || 'auto';
      savedTarget = localStorage.getItem('code97.target') || 'python';
    } catch (e) {}

    setTheme(theme);
    setTarget(savedTarget);
    sourceLangEl.value = savedLang;
    if (savedSource) {
      sourceEl.value = savedSource;
    } else {
      sourceEl.value = EXAMPLES[0].code;
    }
    refreshSourceMeta();
    loadAiSettings();

    if (sourceEl.value.trim()) translate();
  })();
})();
