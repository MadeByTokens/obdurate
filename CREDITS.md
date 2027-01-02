# Credits

We name everything we use. Thank you to the people who share their work.
`credits.json` is the list that the app shows; `npm test` fails if a data folder is missing there.

| Project | License | What we use it for |
|---|---|---|
| [OBDex](https://github.com/foerbsnavi/OBDex) | [CC0 1.0](codes/licenses/OBDex-CC0.txt) | `codes/short` and `codes/details`: titles, causes and descriptions of the generic codes, with links to the original sources, such as regulations and bulletins of car makers. How likely each cause is, is OBDex's own rating, and the app shows it as theirs. English only, without what it says about the car still driving or braking well (`tools/judgement.js`) |
| [OBDb](https://github.com/OBDb) | [CC BY-SA 4.0](cars/obdb/LICENSE-CC-BY-SA-4.0.txt) | `cars/obdb`: how to read more values from Toyota-family, Honda, Subaru and Mazda cars. We chose a few, renamed them, changed the format, and kept only reply lengths confirmed by the replies its members recorded (`tools/check-obdb.js`). These files stay under CC BY-SA 4.0 |
| [ghidra_rh850](https://github.com/kaikozlov/ghidra_rh850) | MIT | `cars/toyota.json`: what some airbag codes mean, and where the brake pedal, power steering and air conditioning values are in a reply, and their scale. `cars/codes/toyota.json`: English-only Toyota trouble code texts for codes missing from OBDex or with a Toyota-specific meaning (`tools/import-toyota-codes.js`). It took them from Toyota's own diagnostic software. In `cars/toyota.json` the names and explanations are ours, and the power steering and air conditioning values were compared with replies of a real car |

**Inspiration:** [Caruspex](https://github.com/SenseiIssei/Caruspex), another free tool that explains codes. No data or text of it is used here.

We go to the original source: explanations that name no source are not used.

The app's own code, texts and guides are © 2026 MadeByTokens, [GNU AGPL 3.0](LICENSE).
The data above keeps its own license.
