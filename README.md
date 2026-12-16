# Code 97

A website that turns a program written in **C++, Java or JavaScript** into **Python or Dart**, keeps the logic,
and explains what changed between the two languages.

**Live version:** [fadysamehlotfi-gif.github.io/code-97](https://fadysamehlotfi-gif.github.io/code-97/)

No build step, no server, no dependencies. Four files: `index.html`, `styles.css`, `app.js`, `translator.js`.

## Open it

Double-click `index.html`, or from a terminal in this folder:

```
python3 -m http.server 8000
```

then open http://localhost:8000

## Put it on GitHub Pages

1. Create a repository named `code-97` on GitHub.
2. Upload the four files (`index.html`, `styles.css`, `app.js`, `translator.js`) to the top level of the repository.
3. Repository **Settings → Pages → Build and deployment**: source *Deploy from a branch*, branch `main`, folder `/ (root)`, Save.
4. After a minute the site is at `https://<your-username>.github.io/code-97/`.

Everything is relative-path, so it works from a project subfolder without changes.

## How the translation works

The page does not pattern-match text and it does not call a server. `translator.js`:

1. **Tokenises** the source (strings, numbers, comments, operators, identifiers).
2. **Parses** it into a syntax tree with a recursive-descent parser: declarations, expressions with the full C
   operator precedence, every statement form, functions and classes.
3. **Generates** the target from that tree, with a type pass so that things like `7 / 2` and `-7 % 2` keep the
   meaning they had in the original language.

If it meets something it cannot parse (a pointer, a template, a lambda) it stops and names the line.
It never prints code that merely looks plausible.

### Why integer division gets special care

`7 / 2` is `3` in C++ and Java, `3.5` in JavaScript, and `3.5` in Python 3. `-7 / 2` is `-3` in C++ and Java,
but `-4` in Python, because `//` rounds down while C truncates toward zero. `-7 % 2` is `-1` in C++ and `1` in
Python. The translator therefore emits small `_idiv` / `_imod` helpers when it needs them, so the numbers come
out the same as in the original program.

## Tests

`tests/` (not needed on the website) holds 33 sample programs. Each one is translated, then **executed** and its
output compared with what the original program prints.

```
node run.js        # 25 programs, translated to Python, run with python3
node run-dart.js   # the same 25, translated to Dart, run with the Dart SDK
node run2.js       # 8 more programs, both targets
node examples-test.js   # the 5 examples built into the page, both targets
```

Last run: 33/33 in Python, 33/33 in Dart, and all 5 page examples compile and run.

## Optional: AI mode

The built-in translator covers the constructs listed in the page. For anything outside them you can paste your
own API key (Google AI Studio or OpenAI) in the *Optional: translate with an AI model* section.
The key is stored in this browser only and the request goes from the browser straight to the provider.
Nothing is sent anywhere else.

## Known limits

- Pointers, references, `#define` macros, templates with type parameters, lambdas, `async`/`await`, and
  inheritance beyond a single `extends` are refused with a message, not guessed.
- Library imports are dropped: the code that used them keeps the call names, with a note.
- JavaScript objects used as dictionaries behave differently from Python dicts (a missing key is `undefined`
  in JavaScript, an error in Python). The translator does not paper over that.

## Files

| File | What it does |
| --- | --- |
| `index.html` | the page |
| `styles.css` | layout and both themes |
| `app.js` | editor, output, explanation panel, history of the last input, AI mode |
| `translator.js` | the translator itself (tokeniser, parser, Python and Dart generators) |
