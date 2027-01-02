# The saved file

One session (a scan or a drive, with its checks and notes) is one JSON file. Texts in it are always
in English. The app opens files of every version; it adds what an older one lacks. Unknown fields
must be ignored. The current `version` is 2.

**A file can contain the VIN**, in `vin` and inside the raw answers in `entries`. The app leaves it
out unless the user decides otherwise; that file has `"vin": "removed"` and `*` (2A) where the VIN was. In the same way it
leaves out the serial numbers of modules (requests `1A8C` and `22F18C`): their `lines` are then `["(removed)"]`.

| Field | Meaning |
|---|---|
| `app`, `version` | `"obdurate"`, 2 |
| `id`, `started`, `saved` | The session, when it began (UTC), and when the file was made |
| `name`, `notes` | Written by the user |
| `vin`, `maker` | The car. An opened file without any VIN counts as an unknown car. `maker` only in files without the VIN |
| `adapter` | What the adapter says about itself: `{command: [lines]}` |
| `entries` | Every question of the full scan with its raw answer: `{t, target, cmd, lines, error}` |
| `car` | What the user calls the car: `{make, model, year}`, as typed. It stays in files without the VIN |
| `codes` | Standard engine codes of the full scan: `{stored, pending, permanent}` |
| `pids`, `modules`, `finished` | Standard values and modules that were found; when the scan was complete |
| `checks` | Every reading of trouble codes, and every clearing; see below |
| `values` | Other single readings: `{t, name, raw: {cmd: [bytes]}}` |
| `live` | Recorded values: `[time in ms, item, data as hex]` |
| `recordings` | When recordings began and ended, with their name |
| `guides` | Guides that were followed: `{guide, title, codes, path, result}` |
| `note` | Why the full scan skipped the modules, if it did |
| `events`, `userAgent`, `demo` | What happened, for finding faults in the app; the browser; whether it is the demo car |

`target` is the address asked, such as `7E0`, `7DF` for all standard modules, `750/40` with a
sub-address, or `DA10` for the long address `18DA10F1`. `cmd` is the request in hex, and `lines` are the CAN frames as the adapter printed them.
An item in `live` is the last two digits of a standard request (`0C` = `010C`), or a module and request (`7B0 2103`).

A check is `{t, codes, active, unknown, raw, kinds}`: `codes` lists them by module, `active` those
present now (`null` if the module does not say), `unknown` the modules that gave no list, and `kinds`
splits the standard engine codes. `bodySkipped` means that the search for modules left out the body modules. A clearing also has `clear` (the module), `warnings` (what the
user was told and accepted), `reply`, and `accepted` or `error`. Checks of earlier sessions of the same car are carried along.

Version 1 files have no `id`, `vin`, `notes`, `values` or `kinds`; the first ones have no `checks`.
