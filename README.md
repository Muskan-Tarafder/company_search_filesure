# Company Search

## Deployed: https://companysearchfilesure.vercel.app/
A responsive company-register search page backed by `data/companies.csv`.
The application is data-driven: company names and records are read from the CSV at runtime and are not hardcoded into the page or matching logic.

## Tech stack

- HTML5 for structure and accessible form controls.
- CSS3 for responsive layout, cards, highlights, and mobile behavior.
- Native browser JavaScript using ES modules.
- CSV data source: `data/companies.csv`.
- Shoelace 2.20.1 CDN for the `<sl-copy-button>` web component.
- Browser Clipboard API through Shoelace copy buttons.
- Node.js built-in test runner for data-driven tests.
- No frontend framework or build step is required.

## Run locally

Serve the project through HTTP because the browser loads the CSV with `fetch`:

```powershell
python -m http.server 8000
```

Open `http://localhost:8000`.

Run the automated tests with:

```powershell
npm test
```

## Project structure

- `index.html` — page shell, search form, filter controls, and Shoelace CDN import.
- `styles.css` — responsive layout, colors, cards, highlights, pagination, mobile spacing, and copy-button styling.
- `app.js` — UI controller, URL synchronization, rendering, pagination, suggestions, and event handling.
- `modules/csv.js` — CSV parser.
- `modules/search.js` — normalization, query parsing, scoring, filtering, grouping, and highlighting ranges.
- `data/companies.csv` — company-register data.
- `tests/search.test.mjs` — full-dataset regression tests.
- `package.json` — ES module configuration and test command.

## User-facing functionality

- Search by current company name, former name, or company number.
- Search by any company-number substring from the beginning, middle, or end.
- Search with spelling mistakes and close word variations.
- Use abbreviations such as `pvt ltd` to match `Private Limited`.
- Use combined searches such as:
  - `aarohan gujarat`
  - `aarohan gu`
  - `gu aarohan`
  - `gu arhan`
  - `aarohan 2020`
  - `aarohan gujarat active`
- Filter by state and company status.
- Detect state and status terms inside the query, including state prefixes.
- Treat a four-digit year as an incorporation-year constraint.
- Group companies with the same normalized current name into one card.
- Show each grouped company’s number, state, status, incorporation date, capital, and former name where available.
- Separate direct matches from `Related to your search` results.
- Show close spelling suggestions only when every query term is sufficiently close.
- Show an actionable empty state when nothing matches.
- Highlight matching name and company-number characters.
- Highlight state and year matches with a lighter shade.
- Copy a company name or number using a static Shoelace copy icon.
- Display 25 grouped cards initially, with `Show more` loading another 25.
- Preserve search and manual filter state in the URL.
- Support phone and laptop layouts.

## Matching and ranking approach

### CSV parsing

`parseCSV()` handles headers, comma-separated fields, quoted fields, escaped quotes, Windows/Unix line endings, and field trimming.

### Normalization

Search values are lowercased, Unicode-normalized, stripped of diacritics, converted from `&` to `and`, and normalized for punctuation-independent comparison. Names are also split into words for token matching.

### Abbreviation expansion

Common terms are canonicalized:

- `pvt` → `private`
- `ltd` → `limited`
- `co` → `company`
- `corp` → `corporation`
- `inc` → `incorporated`

This lets `pvt ltd` match `Private Limited` without changing the CSV.

### Query parsing

`parseSearchQuery()` separates a query into company-name text, state, status, incorporation year, and invalid-character state.

- State and status prefixes of at least two characters are accepted.
- Multi-word states work from their complete phrase or the beginning of the first word.
- Query order does not matter: `gu aarohan` and `aarohan gu` produce the same constraints.
- Four-digit values such as `2020` become year filters.

### Ranking

Results are ranked by:

1. Exact company-number match.
2. Company-number prefix match.
3. Company-number substring match.
4. Exact current-name match.
5. Exact former-name match.
6. Name prefix and contains matches.
7. Token-level fuzzy matches using Levenshtein similarity.

Fuzzy matching requires every meaningful query term to match a company-name or former-name term. This prevents an unrelated term such as `motors` from being replaced with `foods`.

### Exact versus related results

Direct and exact-style matches are rendered under `Matching companies`. Lower-confidence spelling matches are rendered under `Related to your search`, so exact results are not mixed visually with approximate results.

### Grouping

`groupResults()` groups rows by normalized current company name. Every original CSV row remains inside its group, so duplicates are not lost and company numbers continue to distinguish separate registrations.

### Highlighting

`highlightRanges()` calculates character ranges rather than highlighting an entire candidate word. It supports exact spans, prefix spans, company-number substrings, fuzzy common-character spans, and separate lighter highlighting for state/year constraints.

## URL behavior

Search and manual filter constraints are persisted with query parameters:

```text
/?q=aarohan+gu&state=Gujarat&status=Active
```

Supported parameters:

- `q` — search text.
- `state` — manually selected state.
- `status` — manually selected status.

Four-digit years and automatically detected state/status terms remain in `q`; manual dropdown selections are stored separately.

## UI and responsive behavior

- Search and filters share one horizontal row on laptop layouts.
- The search card receives extra left/right margin on mobile.
- Search button dimensions are fixed so filters cannot compress it.
- Company cards use a flat, hover-neutral design.
- Multi-company exact-name groups indent each company’s detail block and use darker separators.
- Compact Shoelace copy controls sit beside names and numbers.
- The company-name header uses a light green background; the rest of the card remains white.
- Empty results explain what to try next and reject unsupported special characters clearly.

## Data notes

The current CSV contains:

- 600 rows.
- 10 states.
- 4 statuses.
- 600 unique company numbers.
- 90 rows with a former name.
- 510 rows without a former name.

Many current names repeat, so company number, state, status, incorporation date, and paid-up capital are intentionally shown to distinguish records.

## Edge cases tested

The test suite reads the complete CSV and verifies:

- The CSV loads successfully.
- Every company number is unique.
- Every company number can be found using a start, middle, or end substring.
- Company-number substrings are highlighted.
- Every state can be found using a two-character prefix.
- State and company-name terms work in either order.
- Multi-word states are handled.
- Four-digit incorporation-year searches return only rows from that year.
- Duplicate company names group without losing any rows.
- `pvt ltd` abbreviation matching works.
- Misspelled names return close matches.
- Unrelated terms such as `Bluepeak motors` do not return `Bluepeak Foods`.
- Partial unrelated queries such as `Bluepeak mo` do not return false positives.
- Special-character searches return no results.
- Exact company-number matching remains unique.

The automated suite currently contains five full-dataset tests and runs with `npm test`.
