# Changelog

**English** · [Русский](CHANGELOG.ru.md)

All notable changes to JoinSheets are documented here. Dates are release dates (UTC).

## Planned next

The "Export improvements" milestone -- export/import capability work:

- **Single-click Export**: replace the Export panel with one button that
  exports immediately; export settings move into the Settings panel. See
  issue [#18](https://github.com/JoinSheets/JoinSheets/issues/18).
- **More export options**: additional parameters (CSV delimiter, line
  endings, header row) and support for more formats beyond xls/csv --
  exact scope still open. See issue
  [#19](https://github.com/JoinSheets/JoinSheets/issues/19).
- **Library-based Excel export**: use the optional SheetJS library (the
  same one `JoinSheetsImport` already vendors) for Excel export when it's
  available, falling back to the current hand-rolled generator otherwise.
  See issue [#20](https://github.com/JoinSheets/JoinSheets/issues/20).

## [0.6.0b1] - 2027-01-01

### Added

Per-type display format settings, from the "Typing features" milestone -- see
issues [#3](https://github.com/JoinSheets/JoinSheets/issues/3),
[#4](https://github.com/JoinSheets/JoinSheets/issues/4).

- A new Settings-panel section: global defaults for number display (decimal
  separator -- comma by default, replacing the previous unconfigurable "."
  -- and a thousands/grouping separator, a space by default), date output
  format, and the boolean display pair (`true`/`false`, `yes`/`no`, or
  `1`/`0`).
- A field's own display-format setting (`decimal_out`, `date_out`) still
  wins when it's explicitly set; the new global default is just the next
  fallback level down, the same three-level chain (per-field -> global
  default -> hardcoded literal) that already existed for `decimal_out`. The
  per-field decimal-separator dropdown on the Fields screen gained a
  "default" option to make that explicit.
- Like every per-field display setting, these are baked into the table at
  build time -- changing a global default takes effect on the next "Apply
  and open table", not retroactively on an already-open one.

## [0.5.0b1] - 2026-12-15

### Fixed

Known bugs in `entities.js`'s number/date/boolean parsing, all from the
"Typing bugfix" milestone -- see issues
[#2](https://github.com/JoinSheets/JoinSheets/issues/2),
[#9](https://github.com/JoinSheets/JoinSheets/issues/9),
[#10](https://github.com/JoinSheets/JoinSheets/issues/10),
[#11](https://github.com/JoinSheets/JoinSheets/issues/11),
[#16](https://github.com/JoinSheets/JoinSheets/issues/16).

- `parseNum` no longer fabricates numbers out of arbitrary text -- values like
  `"ID-5"` or `"SKU 1,234"` are rejected instead of being stripped down to
  whatever digits survive and silently feeding into sums/averages or
  overwriting the original text on export.
- Fixed two sign-loss bugs in `parseNum`: accounting-style negatives like
  `"(1234.56)"`, and non-ASCII minus-sign look-alikes (`U+2212`, `U+2013`,
  `U+FF0D`) that Excel or pasted text can produce -- both used to be stripped
  like noise.
- `_excelSerialToMs` no longer loses a day for any date serial before
  1900-03-01 (Excel's calendar wrongly treats 1900 as a leap year).
- Auto date detection for slash-separated D/M/YYYY dates now decides the
  day/month order once per column, instead of guessing per value -- it could
  previously mix DD/MM and MM/DD within a single column.
- Boolean parsing now supports a configurable `parse.false` token list
  (mirroring the existing `parse.true`), with the entity editor UI updated to
  match; token lists split only on commas, so multi-word tokens like
  `"in stock"` work; a token present in both lists is now unresolvable
  instead of silently resolving to `true`.

### Added

- Number parsing's `decimal` option is split into `decimal_in` (reading raw
  text, same behavior as before) and `decimal_out` (displaying an already
  parsed number) -- mirroring the existing `date_in`/`date_out` split.
  Forcing the old combined option away from `"auto"` just to get a comma in
  the display used to silently corrupt parsing when the data's real
  separator didn't match.

## [0.4.0b1] - 2026-12-01

### Fixed

Eight formula-evaluation correctness bugs, all from the "Formulas bugfix"
milestone -- see issues
[#5](https://github.com/JoinSheets/JoinSheets/issues/5),
[#6](https://github.com/JoinSheets/JoinSheets/issues/6),
[#7](https://github.com/JoinSheets/JoinSheets/issues/7),
[#8](https://github.com/JoinSheets/JoinSheets/issues/8),
[#12](https://github.com/JoinSheets/JoinSheets/issues/12),
[#13](https://github.com/JoinSheets/JoinSheets/issues/13),
[#14](https://github.com/JoinSheets/JoinSheets/issues/14),
[#15](https://github.com/JoinSheets/JoinSheets/issues/15) for the full
analysis behind each one.

- `IF(A, ...)`/the `?:` ternary now evaluate a bare, non-comparison condition
  correctly -- a `"true"` value or a nonzero number takes the "then" branch,
  instead of always silently falling through to "else".
- Comparing against a missing value (`null`/`""`, not just `undefined`) now
  always evaluates to `false`, instead of occasionally matching against the
  literal text `"null"`.
- A malformed number literal like `1.2.3` is now a clear parse error instead
  of silently evaluating to the text `NaN`.
- Arithmetic and `SUM`/`AVG` no longer silently produce the literal text
  `Infinity`/`-Infinity` on overflow; `AVG` no longer overflows
  mid-computation when the true average is representable.
- `MIN`/`MAX` no longer crash on a large group of values, and a
  pathologically deep or long formula now fails with a clear error instead
  of crashing the Fields screen.
- Number parsing inside formulas no longer reads a blank/whitespace-only
  value as `0`, and no longer reads hex/binary/octal literals (`0x10`, etc.)
  differently than the same text is read in a typed `number` column.
- `[Source.Field]` references now ignore surrounding whitespace, and an
  unrecognized reference is treated as missing rather than potentially
  resolving to an internal JavaScript value.
- String literals support a real set of escapes (`\n`, `\t`, `\\`, `\"`,
  `\'`); any other backslash sequence is now a clear error instead of
  silently losing the backslash.
- Calling a function with the wrong number of arguments (e.g. `CONCAT()`) is
  now a clear error for every function, the same way `IF()`'s argument count
  was already checked.

## [0.3.0b1] - 2026-11-15

### Added

- Multi-language UI support (English/Russian): every screen, button, tooltip,
  and error message -- including formula-parse errors -- is now translated.
  Settings → Language switches it live across every open tab, the same way
  the theme switcher already worked. Closes the placeholder noted in
  0.2.0b1.
- An "About" section in Settings: the running version (read from index.html's
  own version tag, so it can't drift out of sync) and a link to
  joinsheets.github.io.

### Changed

- The top nav row is now two flex blocks -- logo + "JoinSheets" brand, then
  the action buttons -- that wrap as whole units on a narrow screen, instead
  of wrapping wherever it happened to run out of width. The current preset's
  description moved to its own row below the buttons (omitted, not blank,
  when there is no description).

## [0.2.0b1] - 2026-11-01

### Added

- A settings screen (gear icon, top right, on every screen): currently holds a
  theme switcher; the language section is a placeholder for the next release.
  The chosen theme is saved and applied live across every open tab.
- Modular theming: the app's palette (~15 CSS custom properties) now lives in
  swappable `themes/*.css` files instead of being baked into `styles.css`. Four
  themes ship: Compose (matches joinsheets.github.io's own look -- the
  default), Auto (follows the OS/browser setting), Light, and Dark.
- A logo button in the nav header, linking to joinsheets.github.io.

### Changed

- The Export/Filter/Fields/Data nav buttons dropped their icons -- Filter's
  funnel icon was also the per-column quick-filter's own icon, so the same
  pictogram read as two different things. "Advanced filter" is now labeled
  "Filter".

## [0.1.0b1] - 2026-10-27

First release under the JoinSheets organization: ported from `ds-webui`
(DS-Pipeline org, last alpha `0.33.0a1`) -- code, comments, and the UI
translated to English, screens renamed (Data/Fields/Table), license switched to
Apache-2.0.
