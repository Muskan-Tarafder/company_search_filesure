import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { parseCSV } from "../modules/csv.js";
import { groupResults, highlightRanges, parseSearchQuery, searchRows } from "../modules/search.js";

const rows = parseCSV(fs.readFileSync(new URL("../data/companies.csv", import.meta.url), "utf8"));
const states = [...new Set(rows.map((row) => row.state))];
const statuses = [...new Set(rows.map((row) => row.status))];

test("the full CSV loads with unique company numbers", () => {
  assert.ok(rows.length > 0);
  assert.equal(new Set(rows.map((row) => row.company_number)).size, rows.length);
});

test("every company number can be searched from its start, middle, or end", () => {
  for (const row of rows) {
    for (const part of [row.company_number.slice(0, 5), row.company_number.slice(5, 10), row.company_number.slice(-5)]) {
      const results = searchRows(rows, part);
      assert.ok(results.some(({ row: result }) => result.company_number === row.company_number), `${part} did not find ${row.company_number}`);
      assert.ok(highlightRanges(row.company_number, part).length > 0, `${part} was not highlighted`);
    }
  }
});

test("every state can be found from a two-character prefix in either query order", () => {
  for (const row of rows) {
    const prefix = row.state.slice(0, 2).toLowerCase();
    const nameTerm = row.name.split(/\s+/)[0].slice(0, 4);
    for (const query of [`${nameTerm} ${prefix}`, `${prefix} ${nameTerm}`]) {
      const parsed = parseSearchQuery(query, states, statuses);
      assert.equal(parsed.state, row.state, `${query} did not parse ${row.state}`);
      assert.ok(searchRows(rows, parsed.textQuery, { state: parsed.state }).some(({ row: result }) => result.state === row.state), `${query} returned no state result`);
    }
  }
});

test("every incorporation year filters the full CSV correctly", () => {
  for (const row of rows) {
    const parsed = parseSearchQuery(`${row.incorporated.slice(0, 4)}`, states, statuses);
    const results = searchRows(rows, parsed.textQuery, { year: parsed.year });
    assert.equal(parsed.year, row.incorporated.slice(0, 4));
    assert.ok(results.length > 0);
    assert.ok(results.every(({ row: result }) => result.incorporated.startsWith(parsed.year)));
  }
});

test("duplicate names group without losing company details", () => {
  const grouped = groupResults(searchRows(rows, ""));
  assert.ok(grouped.length < rows.length);
  assert.equal(grouped.reduce((sum, group) => sum + group.items.length, 0), rows.length);
});
