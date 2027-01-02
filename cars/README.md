# Adding a make or a guide

Everything the app knows about a make is in one JSON file here. No code is needed.

1. Copy `toyota.json` (or `subaru.json`, which only has values from OBDb) to `yourmake.json` and change it.
2. Add it to `index.json`: the `maker` shown to the user, and how its VINs start (`vin`), which is how
   the app recognises the car. The make's own file is downloaded only for such a car.
3. Add its texts to each language: `fr/yourmake.json`, `guides/fr/yourmake.json` for its guides, and so on (see [lang/README.md](../lang/README.md)).
4. Name the make in [README.md](../README.md), and in [CREDITS.md](../CREDITS.md) and `credits.json` if it has values from OBDb.
5. Run `npm test`. It says in plain words what is wrong or missing.

Never include data that identifies a car, such as a full VIN. Write explanations in your own
words and name the source; do not copy text from a repair manual.

**Module addresses:** `700`-`7FF` for modules that reply at their address + 8, or `DA10` for the long
(29-bit) address `18DA10F1`. `7E0` is the engine in every car.

**Reading and clearing codes:** codes are read with service 13, or 19 if a module does not know 13. They are
cleared with service 14, or with `14FFFFFF` in modules that use service 19. A make that does this
differently needs a change in `scan.js` and `clear.js` first.

## The file

| Field | Meaning |
|---|---|
| `modules` | By address: `name`; `clearWait` = seconds with the ignition on that the maker requires before clearing (without it, the app waits 60 as its own precaution); `sameAs` = this is a second address of that module |
| `values` | What can be read and how to decode it |
| `codes` | What codes without a guide mean, in your own words: `"B1800": "…"`, or a list `["…", "…"]` when a code means different things on different models. A code is in a guide, `codes`, or `moduleCodes`. A make's own code meaning replaces any generic OBDex explanation |
| `moduleCodes` | Like `codes`, grouped by module address or name (such as `"ABS / stability"` or `"Power steering"`), for codes whose meaning depends on which module reports them |
| `guides` | The file with the guides for its codes, such as `guides/toyota` (a file in `guides/`), or `[]` |
| `about` | Where the data comes from; not shown |
| `more` | A second file with more `modules` and `values`, for data under another license |

`common.json` has the standard values that every make shares.

### Values

| Field | Meaning |
|---|---|
| `id`, `name` | Unique; guides use the `id` |
| `module`, `read` | Which module, and the request (`01xx`, `21xx` or `22xxxx`) |
| `size` | Bytes in the reply after the request is echoed. Another size counts as no reading. A list if several are right |
| `bits`, `on`, `off` | For a state: it is on if any of these bits is set. Bit 0 is the highest bit of the first byte |
| `byte`, `length`, `scale`, `offset`, `unit`, `decimals` | For a number: raw × scale + offset |
| `signed` | The raw number can be negative (two's complement) |
| `ignore` | Raw numbers that mean "not known", such as `[65535]` |
| `some` | Only some model years have it: hidden until the car answers. The same value of other years may have the same name |
| `alert` | The state `on` is a warning |
| `panel`, `record`, `often` | Show it live; record it on a drive; read it more often than the rest |

### Values from OBDb

[OBDb](https://github.com/OBDb) lists what many cars can report. Its data is CC BY-SA 4.0, so what we
take goes in `obdb/yourmake.json`, named by `more`, and never into our own files. Do not copy a whole
list: choose what helps an owner, and check it against the replies OBDb members recorded.

1. Clone the OBDb repositories of the make into one folder.
2. Write the values. The same request can have another layout on another model, so give `size` for each.
3. Run `node tools/check-obdb.js yourmake FOLDER`. It shows how many cars confirm each value and the
   range it gives. Look for ranges that make no sense: units and "not known" numbers are sometimes wrong.

This shows that the replies fit, not that a workshop tool shows the same number.

### Guides

A guide is a decision tree with an `id`, a `title`, its `codes`, its `steps` and the step to `start` with. Every step asks a yes/no question:

```json
"wiggle": {
  "ask": "Does the reading change when you gently move the wire?",
  "help": "Hold each position for a second or two.",
  "warn": "Car in Park, engine off.",
  "watch": "wheel.fault.{wheel}",
  "yes": "bad-contact", "no": "tools", "unknown": "tools"
}
```

- `yes`, `no` and `unknown` name the next step. All three are required: nobody gets stuck.
- `read` lets the app answer: on = yes, off = no. `watch` answers yes if the value changes.
  A number needs `above`: yes if the value is higher. The user can always answer instead.
- `codes` lists the trouble codes. Each has a `meaning` in plain words, and its own words for
  `{wheel}` and the like, so that one guide serves several codes.

- A guide of the **fast diagnostic** has `"codes": {}` and a `symptom`: the words on its button, such as
  “It does not start”. It must also work for someone without the adapter, beside a road.

A result ends the guide:

```json
"bad-contact": {
  "result": "The reading changed with the wire, which points to a bad contact.",
  "next": "Whether clean plugs or a new wire solve it, before a sensor is bought.",
  "shop": "Could the wire be the cause? Can you show me the reading?",
  "others": "the sensor itself, its supply, or the ABS unit.",
  "source": "The change that the app saw."
}
```

A result can have a `link` to the source. The app says that no mechanic has reviewed the guides yet.

A result must not look more certain than it is, so the app shows it as “One possibility, not a diagnosis”, and:

- `others` (each result) names other causes, and `othersFrom` (the guide) where they come from;
- `unchecked` (the guide) says what its questions do not cover;
- the app counts the answers, and shows no result when most of them are “I do not know”.

**Do not recommend or judge.** A `result` says what the answers point to, not what is broken. `next` is shown
after “To discuss with an expert:”, and `shop` is a question the owner could ask. The user decides what is
best or safe, together with an expert who has examined the car.

**Never say or suggest that the car is safe to drive**, not even with “then drive and check again”.
Only an expert who has examined the car can say that, and the app adds this to every result.

**Good guides** put free and cheap checks before parts, warn about real dangers without
forbidding anything, admit doubt, and ask the workshop for evidence without
accusing anyone.

## Open task: Toyota replies with bytes left out

Some Toyota modules leave out of a `21xx` reply the bytes that the car does not have, and do not say
which. The reply is then shorter than the full layout, and the app must not guess: it shows such
replies only as raw answers.

The modules can probably say which bytes are there. **This has never been tried with this app on a real car.**

- **Request:** `A801` and the item, such as `A80104` for `2104`. **Expected reply:** `E801` and one
  byte per place in the full layout (the reply may repeat the item first: check this). Zero means the byte is left
  out of the `21xx` reply; anything else means it is there.
- **Source:** [ghidra_rh850](https://github.com/kaikozlov/ghidra_rh850), `tools/techstream/gts/legacy_pid.py`.

Steps:

1. Allow only `A801` and one item in `READ_SERVICES` (`obd-ble.js`). It reads; nothing else of `A8` may pass.
2. In a full scan, ask it for each `21xx` item that answered, in the airbag module (`780`) first. Stop
   asking a module that refuses. Save the replies like any other.
3. Run a full scan on a real car, ignition on and engine off. Then compare: the number of bytes that
   are not zero must equal the length of the `21xx` reply. If it does not, do not use it.
4. Only then add values. `2104` of the airbag module has five places: driver seat position, kind of
   passenger, passenger detected, and two for the seat belt buckles. To tell them apart, scan once with the passenger seat
   empty and once with the passenger belt fastened.
5. After that the engine (`7E0`), for what the standard values lack, such as knock correction and valve timing.
