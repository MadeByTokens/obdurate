# Adding or correcting a language

The English text is the key, so there is no English file. A text without a translation is shown
in English. Saved files are always in English, so anyone can read them.
The explanations of the codes are in English too, because their source is.

1. Add the language to `index.json`: its two-letter code and its own name.
2. Copy `fr.json`, and the folders `../cars/fr` and `../cars/guides/fr`, to the code of the new language, and translate
   the right-hand side of each line.
3. Run `npm test`. `node test/texts.js fr` lists what French still lacks.

Keep `{words in braces}` and anything in `<angle brackets>` as they are. When you change an
English text, change its key in every language too; the tests say where.

| Language | Checked by a native speaker |
|---|---|
| French (Canada) | not yet |
| Portuguese (Brazil) | not yet |

Corrections are welcome, above all to the warnings: they must say exactly what the English says.
