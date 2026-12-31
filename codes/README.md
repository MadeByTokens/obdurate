# Explanations of the generic trouble codes

From [OBDex](https://github.com/foerbsnavi/OBDex) (CC0), in English. Made by `tools/import-codes.js`; do not edit by hand.
Report a wrong text to OBDex, or write a guide in [cars/](../cars/README.md), which is shown first.

OBDex writes its texts from regulations, bulletins of car makers and service documents, and names them for each code. The app links
to them. Do not add data that names no source.

- `short`: the title of each code and its causes. A file holds the codes that start with its name.
  How likely a cause is, is OBDex's own rating. The app never rates that itself, so it names OBDex beside each one.
- `details`: the description and the links to the sources, without what it says about the car still
  driving or braking well (`tools/judgement.js`): nobody can know that from a code.
- `index.json`: which files exist.

To update them, download `https://foerbsnavi.github.io/OBDex/generic.min.json`, then run:

    node tools/import-codes.js <generic.min.json>

Last import: the version downloaded on 2026-12-30. These are general meanings: a make can use a code differently.
