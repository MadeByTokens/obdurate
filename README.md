![obdurate](img/header.svg)

# obdurate

*Obdurate: stubbornly persistent.* A web page that reads everything your car will
tell it through a Bluetooth LE OBD-II adapter, and saves it to one file.

**This is an unfinished personal project for people who can read its source code. It is not offered for general use**, and
comes without any warranty: see [Risks](#risks) and [License and responsibility](#license-and-responsibility). The first screen of the
page asks for words that are in the source code. Whoever types them has seen what the app can send to a car, and decides
to use it at their own risk. It asks once per browser. This is not a lock: it hides nothing.

The page is in English, French and Portuguese.

- **iPhone:** use [WebBLE](https://apps.apple.com/app/webble/id1193531073); Safari has no Web Bluetooth.
- **Android / desktop:** Chrome or Edge.

Written for a vLinker MC+. Any OBD-II car can answer the standard questions; about Toyota-family, Honda, Acura,
Subaru and Mazda cars the app knows more. Cars differ: yours may not react as expected, and what the app shows can be wrong. You decide.

No adapter yet? The page has a demo car: add `?demo` to its address.

## Use

1. Park. Plug in the adapter. Ignition on, engine off. Close other OBD apps.
2. **Check codes** reads the trouble codes and explains those it knows. See
   [Before you pay for a repair](#before-you-pay-for-a-repair) and [Clearing codes](#clearing-codes).
3. **Show warnings and sensors** for a live view of the warning lights, parking brake, brake
   fluid switch, wheel sensors and battery (Toyota-family cars). If the car has them, also
   misfires per cylinder, the 12 V and hybrid batteries, transmission temperature, and how far it
   was driven since the 12 V battery was disconnected or the oil change reminder was reset.
   For Honda and Acura: misfires, 12 V battery, transmission temperature, tire pressures, and the
   distance stored in the engine computer, to compare with the dashboard.
   For Subaru: the same, plus wheel speeds; newer models count misfires as roughness.
   For Mazda: misfires, oil and transmission temperature, oil pressure, wheel speeds, 12 V battery, tire
   pressures and temperatures, and the stored distance. The tires have numbers: which is which differs by model.
4. **Start scan.** If it stops, tap **Continue scan**; finished questions are not repeated.
5. **Record live values**, parked or for a drive: engine values and, where
   available, wheel speeds, misfires, temperatures and oil pressure. Start it before you set off and leave the phone alone until
   you have parked. It reconnects by itself if the connection drops.
6. **Share file** or **Download file**. It contains your VIN, and can contain serial numbers of modules;
   both identify your car: do not give them to strangers or post them. Two boxes, ticked every time, leave them out; you decide.

**Start a new session** keeps the old one in the list on the phone; you can open it again, add notes,
or open a saved file. The browser can delete them when space runs low: save what matters as a file.

## Risks

The app warns, and you decide, at your own risk. The warnings do not depend on what the app thinks of
your car: they appear at every start, beside the codes, with every guide result, and before every clear,
full scan and recording. While the car moves, the warning is a text on the page, so that nobody has to tap.

- **Driving:** a device in the diagnostic port adds traffic to the car's network. In 2018 the US
  National Automotive Service Task Force passed on information from Kia that such devices can
  cause drivability problems, and its director described transmissions shifting wrongly
  ([article](https://www.repairerdrivennews.com/2018/10/22/nastf-having-issues-with-a-vehicle-check-for-third-party-obd-ii-dongles/)).
  Record a drive only if you know what you are doing. If the car behaves strangely, park safely
  and unplug the adapter.
- **Clearing codes** erases the evidence of a fault, not the fault. The car's self-tests may start over, so
  an inspection can fail until they finish, and learned values of the engine or gearbox may be lost.
- **A full scan** asks every module thousands of questions. A module could freeze, restart or turn on a
  warning light. Then unplug the adapter, and switch the ignition off and on.
- **Damage:** reading, scanning or clearing through the diagnostic port could disturb or damage the car's
  electronics. The app has no commands to rewrite, unlock or reset a control unit. A poor adapter or a
  weak 12 V battery adds risk.
- **No code tells you that a car is safe to drive,** and neither does this app. Only an expert who has
  examined the car can say that.
- **A result is one possibility, not a diagnosis.** Each one names other causes, what was not checked and what
  it is based on. If most answers are “I do not know”, no result is shown.
- **Nothing here is a recommendation.** The app shows what the car reports, what the sources say and questions
  you could ask. You decide what is best or safe, together with an expert who has examined the car.

## If the car breaks down

**My car broke down: fast diagnostic**, at the top of the page, begins with what road safety organizations say, and then
asks what happened. *It does not start* and *It is too hot* lead through a few questions, which also
work without the adapter, to possible causes and what to discuss with an expert. *A warning light is on* reads the
codes at once, so that you have a record before the car is towed. All other controls stay on the page.

The app cannot see a flat tire, a leak or most mechanical damage, and never says that a car is safe
to drive. With an empty battery the adapter may have no power either. Prepare for places without
signal first: see [Without internet](#without-internet).

## Before you pay for a repair

The app is meant to help you ask good questions; it does not recommend a repair or rate how urgent a code is. **Check codes** explains the codes it knows,
and tells whether one came back after it was cleared. The app does not rate how likely a cause is either.
The explanations are from OBDex, in English, with links to the original sources; OBDex does rate causes, and its ratings are marked as its own.
**What could be checked?** leads from a code through possible checks to points to discuss with an expert
and a question for the workshop. There are guides for the catalytic converter
(P0420), a lean mixture (P0171), misfires, fuel vapour leaks and Toyota wheel sensors. These
are hints with a source, not proof, and no mechanic has reviewed them yet.

**Were they cleared recently?** shows how far the car was driven since the engine codes were last
cleared, and which self-tests have not finished. It can help when you buy a used car, or after a
repair. It is about the engine only.

**Copy for an AI** puts everything that was read on the clipboard, with your notes and a short question: codes, values,
the course of a recording and the raw answers of a full scan. Two boxes, ticked at every start, leave out what
identifies your car: the VIN, except its first 11 characters, which tell the model and year, and the serial numbers of modules. Untick
them if you want the AI to have those too. You choose the AI and paste it yourself; it can be wrong, and its company
receives what you paste.

**AI agents** can use the site too. [llms.txt](llms.txt) tells them where the code explanations and
guides are, as plain JSON. In browsers with [WebMCP](https://developer.chrome.com/docs/ai/webmcp) (a Chrome
trial for now) the page offers two tools that only read: the report above and the
explanation of a code. There is no tool to clear codes: that stays with you.

**Write a note for the workshop** puts the codes, what you checked and what to ask for (the cause,
the measurements, a written estimate) into a text you can change, then share, email or copy. It
can be in another language than the page, and has no VIN unless you add it.

## What it reads

- Standard OBD-II: trouble codes, current data, freeze frame, self-test results, vehicle information.
- Every module that answers on the diagnostic CAN addresses `700`-`7F7`, plus Toyota body
  modules behind `750`, or on the long (29-bit) addresses that Honda and others use: trouble codes, identification and data (services 13, 19, 1A, 21, 22).

`obd-ble.js` refuses any command that is not on its list of reads, and keeps the connection to itself, so no other file can go around that list. Nothing is uploaded.

## Clearing codes

**Check codes** reads every module's trouble codes in a few seconds. The list has one line per module (a part of the car
with its own computer): first those with a problem, then the others. Tap one for its codes, and a code's explanation for more. Each code is a link that searches Google for it with the make, model and year, which the app
asks for once and you can change or skip. Modules without codes, and those that could not be read, are listed too. After a full scan each module also opens to its values, part numbers and raw answers. An opened file shows the same list. **Clear** erases the
stored codes of one module, so you can see which faults come back. It is the only
command the app has for changing something, and:

- the codes are saved to your file first, and read again afterwards;
- it always warns you first, and asks again if the car moves, the engine runs, the car does not look
  like the make the app expects, the app does not know the make, or any of this cannot be confirmed;
- it sends only the clear request: service 14 to that one module (`14FFFFFF` if it lists its codes with service 19), or service 04 for the
  standard engine codes, which every OBD-II car understands;
- it first waits 60 seconds with a countdown, so that the car's modules have time to start. Toyota requires this for
  its airbag module; everywhere else it is our own precaution, because we do not know what the maker requires. You can skip it, after a warning;
- for the engine it warns that the emissions self-tests and the saved data about the fault are
  reset too. Permanent codes cannot be cleared: the car removes them after its own tests.

Clearing does not repair anything. Do not clear a warning and then ignore it.

The app warns, and you decide. While the car moves it shows a message instead of a question,
so that nobody has to touch the phone.

## Checking a fault with a drive

This order keeps the time with the engine off, which drains the battery, short.
**Check codes** and **Record live values** also work with the engine running; **Clear** is meant for
the engine off, and warns you otherwise.

1. Parked, ignition on, engine off: **Check codes**, then **Clear** the module you want to test.
   If a code comes straight back, the module still reports the fault.
2. Start the engine, outdoors. Tap **Record live values** and check that the numbers change.
3. Drive only if an expert has confirmed that the car is safe to drive, and do not touch the phone.
4. Park and tap **Stop**. Switch the engine off and the ignition back on, then **Check codes**.
5. Repeat for any other module. After clearing the airbag module of a Toyota-family car, also wait 60 seconds with the ignition on
   before **Check codes**.
6. **Share file** or **Download file**.

## Without internet

Tap **Get ready for no internet** (under **Car make, name, notes, and use without internet**) before you go to the car. It downloads all makes and what is
known about the codes (3 MB, less over the air); only the longer details of the codes still need internet.

- **Browsers that can keep a copy**, such as Chrome on Android: the app then opens without internet.
  A new version is downloaded beside it, and used the next time you open the page.
- **Most iPhone apps that open web pages** cannot keep one. There
  the app works without internet until the page is closed or reloaded. The app tells you which case you have.

You can also choose the make of your car before connecting; that loads what the app knows about it.

## Develop

Plain HTML and JavaScript modules (`import`/`export`), no build step and no libraries.
`index.html` lists every file, so that they are downloaded at the same time; a test compares that list with the imports. Run the tests with `npm test`; the page
tests need Chrome or Chromium. `npm run lint` looks for common mistakes (run `npm ci` once before).
It also keeps the design: only `obd-ble.js` talks to the adapter, only `clear.js` clears codes, only `page/offline.js`
and `sw.js` download files, the files outside `page/` work without a page, and functions stay small.

**To check that nothing is sent elsewhere:** the first lines of `index.html` have a Content Security Policy. The
browser enforces it: only files of this site run, and the page cannot load from, or send data to, another site.
What you share, email or copy yourself, and links you open, are not covered by it.

- [`obd-ble.js`](obd-ble.js): Bluetooth connection and the list of commands that may be sent.
- [`messages.js`](messages.js): reads the raw frames that come back: messages, codes, VIN. [`scan.js`](scan.js): finds the modules and
  reads their data and codes. [`live.js`](live.js): shows and records live values.
- [`clear.js`](clear.js): clears codes. **To check what the app can change in a car, read this file and `obd-ble.js`.**
- [`demo-car.js`](demo-car.js): a simulated adapter and car, for the demo and the tests.
- [`cars/`](cars): what is known about each make, as data: modules, values and guides. **To add a make
  or a guide, see [cars/README.md](cars/README.md)**; no code is needed for that.
  `cars/guides/` holds the guides, which load after the page. `cars/obdb/` holds values from OBDb under their own license. `cars/codes/` holds English-only make-specific trouble code texts.
- [`cars.js`](cars.js), [`guides.js`](guides.js): turn that data into decoded values and step-by-step guides.
- [`codes/`](codes): explanations of the generic codes; [codes/README.md](codes/README.md) tells where they come from and how to update them.
  [`code-texts.js`](code-texts.js) reads them.
- [`cleared.js`](cleared.js): when the engine's codes were last cleared.
- [`ai.js`](ai.js): the text of **Copy for an AI**. [`page/agent.js`](page/agent.js) offers it to agents; [llms.txt](llms.txt) is their way in.
- [`note.js`](note.js): the text of the note for the workshop.
- [`lang.js`](lang.js), [`lang/`](lang): the languages. **To add or correct one, see [lang/README.md](lang/README.md).**
- [`session.js`](session.js): what a session is, opening files, and local times. The file is described in [FORMAT.md](FORMAT.md).
  [`vin.js`](vin.js): takes the VIN out of a copy of the data.
- [`sw.js`](sw.js), [`page/offline.js`](page/offline.js): the copy for use without internet.
- [`index.html`](index.html): the page. Its code is in [`page/`](page):
  - `app.js` connects the buttons to everything else, and `car.js` connects to the car, finds out which one it is, and runs one job at a time.
  - `fast.js` (fast diagnostic), `codes.js`, `panel.js` and `live-table.js` (the three tables), `now.js` (its button),
    `guide.js` (guides), `note.js` (the note), `cleared.js`.
  - `clear.js` and `record.js`: the questions before a clear and a recording.
  - `gate.js` (the first screen), `store.js` (what the phone keeps), `archive.js` and `sessions.js` (earlier sessions), `sharing.js` (Share, Download, Copy), `summary.js`.
  - `language.js` and `make.js` (the two lists), `my-car.js` (make, model and year for the searches), `inside.js` (what a full scan saved about a module), `translate.js`, `credits.js`, `element.js` (puts elements on the page).
- [`test/`](test): the tests. [`tools/`](tools): `import-codes.js` makes `codes/`, with `judgement.js`; `import-toyota-codes.js` makes `cars/codes/toyota.json`; `check-obdb.js` checks `cars/obdb/`. [`eslint.config.js`](eslint.config.js): the rules of `npm run lint`.

A test follows the links from this file: every document and every script has to be reachable from here.

## Credits

The explanations of the generic codes come from [OBDex](https://github.com/foerbsnavi/OBDex) (CC0). More values for Toyota-family, Honda, Subaru and Mazda cars come from
[OBDb](https://github.com/OBDb) (CC BY-SA 4.0). Everything we use is listed in [CREDITS.md](CREDITS.md).

## License and responsibility

Copyright (C) 2026 MadeByTokens. Free software under the [GNU AGPL 3.0](LICENSE) (version 3 only):
if you distribute a changed version, or let people use one over a network, offer them its source.

It is provided as is, without any warranty. It can be wrong or miss faults, it does not tell you
that a car is safe to drive, and it does not replace a qualified mechanic. You decide what to do
with your car, and you are responsible for it. To the extent the law allows, the authors are not
liable for any damage or loss.
