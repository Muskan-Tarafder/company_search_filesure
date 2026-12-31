import { parseCSV } from "./modules/csv.js";
import { groupResults, highlightRanges, parseSearchQuery, searchRows, suggestCorrections } from "./modules/search.js";

const state = { rows: [], query: "", stateFilter: "", statusFilter: "", visibleCount: 25 };
const $ = (selector) => document.querySelector(selector);
const queryInput = $("#query");

function renderOptions() {
  const fill = (selector, key, label) => {
    const values = [...new Set(state.rows.map((row) => row[key]))].sort();
    $(selector).innerHTML = `<option value="">${label}</option>${values.map((value) => `<option value="${value}">${value}</option>`).join("")}`;
  };
  fill("#state-filter", "state", "All states");
  fill("#status-filter", "status", "All statuses");
}

function formatCapital(value) { return `₹${Number(value).toLocaleString("en-IN")}`; }
function esc(value) { return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[char])); }
function highlight(value, query, className = "match-highlight") {
  const source = String(value || "");
  const ranges = [];
  for (const [start, end] of highlightRanges(source, query).sort((a, b) => a[0] - b[0])) {
    const previous = ranges[ranges.length - 1];
    if (previous && start <= previous[1]) previous[1] = Math.max(previous[1], end);
    else ranges.push([start, end]);
  }
  let output = "", cursor = 0;
  for (const [start, end] of ranges) {
    if (start < cursor) continue;
    output += esc(source.slice(cursor, start)) + `<mark class="${className}">${esc(source.slice(start, end))}</mark>`;
    cursor = end;
  }
  return output + esc(source.slice(cursor));
}

function syncUrl() {
  const params = new URLSearchParams();
  if (state.query.trim()) params.set("q", state.query.trim());
  if (state.stateFilter) params.set("state", state.stateFilter);
  if (state.statusFilter) params.set("status", state.statusFilter);
  const query = params.toString();
  window.history.replaceState({}, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
}

function render() {
  const query = state.query.trim();
  const parsed = parseSearchQuery(query, [...new Set(state.rows.map((row) => row.state))], [...new Set(state.rows.map((row) => row.status))]);
  const filters = { state: state.stateFilter || parsed.state, status: state.statusFilter || parsed.status, year: parsed.year };
  const results = searchRows(state.rows, parsed.textQuery, filters);
  const groups = groupResults(results);
  const total = results.length;
  const hasFilters = Boolean(filters.state || filters.status || filters.year);
  $("#result-summary").textContent = query ? `${total} ${total === 1 ? "result" : "results"}${hasFilters ? " with current filters" : ""}` : hasFilters ? `${total} ${total === 1 ? "company" : "companies"} with current filters` : `${state.rows.length} companies in the register`;
  if (!total) {
    const suggestions = parsed.invalid ? [] : suggestCorrections(state.rows, parsed.textQuery || query, filters);
    const suggestionButtons = suggestions.map(({ row }) => `<button class="suggestion" data-suggestion="${esc(row.name)}">${esc(row.name)}</button>`).join("");
    const noResultMessage = parsed.invalid ? "Use letters, numbers, and spaces only." : "Try a shorter part of the name, check the spelling, or search using the company number. You can also clear a filter and try again.";
    $("#results").innerHTML = `<div class="empty"><h2>No companies found</h2><p>${noResultMessage}</p>${suggestionButtons ? `<p class="suggestion-label">Possible spelling suggestions</p><div class="empty-suggestions">${suggestionButtons}</div>` : ""}<div class="empty-suggestions"><button class="suggestion" data-suggestion="">Show all companies</button><button class="suggestion" data-suggestion="private limited">Try “private limited”</button></div></div>`;
    return;
  }
  const copyButton = (value) => `<sl-copy-button value="${esc(value)}" copy-label="" success-label=""></sl-copy-button>`;
  const renderGroup = (group) => {
    const groupClass = group.items.length > 1 ? " grouped-card-multiple" : "";
    return `<article class="company-card grouped-card${groupClass}"><div class="group-heading"><div class="copy-target"><div class="copy-line"><h2 class="company-name">${highlight(group.name, parsed.textQuery)}</h2>${copyButton(group.name)}</div><p class="group-count">${group.items.length} registered ${group.items.length === 1 ? "company" : "companies"} with this name</p></div></div><div class="group-rows">${group.items.map(({ row }) => `<div class="group-row"><div class="group-row-main"><div class="copy-target number-target"><div class="copy-line"><p class="company-number">${highlight(row.company_number, parsed.textQuery)}</p>${copyButton(row.company_number)}</div></div><span class="status" data-status="${esc(row.status)}">${esc(row.status)}</span></div>${row.old_name ? `<p class="former-name"><strong>Former name:</strong> ${highlight(row.old_name, parsed.textQuery)}</p>` : ""}<div class="card-details"><div class="detail"><span class="detail-label">State</span><span class="detail-value">${highlight(row.state, parsed.stateTerm, "filter-highlight")}</span></div><div class="detail"><span class="detail-label">Incorporated</span><span class="detail-value">${highlight(row.incorporated, parsed.year, "filter-highlight")}</span></div><div class="detail"><span class="detail-label">Paid-up capital</span><span class="detail-value">${formatCapital(row.paid_up_capital_inr)}</span></div></div></div>`).join("")}</div></article>`;
  };
  const exactGroups = groups.filter((group) => group.items.some((item) => item.matchType !== "Possible spelling match"));
  const possibleGroups = groups.filter((group) => group.items.every((item) => item.matchType === "Possible spelling match"));
  const visibleGroups = [...exactGroups, ...possibleGroups].slice(0, state.visibleCount);
  const visibleExact = visibleGroups.filter((group) => exactGroups.includes(group));
  const visiblePossible = visibleGroups.filter((group) => possibleGroups.includes(group));
  const exactCards = visibleExact.map(renderGroup).join("");
  const possibleCards = visiblePossible.map(renderGroup).join("");
  $("#results").innerHTML = `${visibleExact.length ? `<div class="result-section"><h2 class="result-section-title">Matching companies</h2>${exactCards}</div>` : ""}${visiblePossible.length ? `<div class="result-section possible-section"><h2 class="result-section-title">Related to your search</h2>${possibleCards}</div>` : ""}${visibleGroups.length < groups.length ? `<button class="show-more-button" type="button" data-show-more>Show more</button>` : ""}`;
}

async function init() {
  try {
    const response = await fetch("data/companies.csv");
    if (!response.ok) throw new Error(`CSV request failed (${response.status})`);
    state.rows = parseCSV(await response.text());
    renderOptions();
    $("#state-filter").value = state.stateFilter;
    $("#status-filter").value = state.statusFilter;
    $("#clear-query").hidden = !state.query;
    render();
  } catch (error) {
    $("#result-summary").textContent = "Could not load the register";
    $("#results").innerHTML = `<div class="empty"><h2>Register unavailable</h2><p>Start the page through a local web server so it can read <code>data/companies.csv</code>.</p></div>`;
    console.error(error);
  }
}

function runSearch() { state.query = queryInput.value; state.visibleCount = 25; $("#clear-query").hidden = !state.query; syncUrl(); render(); }
$("#search-button").addEventListener("click", runSearch);
queryInput.addEventListener("input", runSearch);
queryInput.addEventListener("keydown", (event) => { if (event.key === "Enter") runSearch(); });
$("#clear-query").addEventListener("click", () => { queryInput.value = ""; runSearch(); queryInput.focus(); });
$("#state-filter").addEventListener("change", (event) => { state.stateFilter = event.target.value; state.visibleCount = 25; syncUrl(); render(); });
$("#status-filter").addEventListener("change", (event) => { state.statusFilter = event.target.value; state.visibleCount = 25; syncUrl(); render(); });
$("#reset-filters").addEventListener("click", () => { state.stateFilter = ""; state.statusFilter = ""; state.visibleCount = 25; $("#state-filter").value = ""; $("#status-filter").value = ""; syncUrl(); render(); });
$("#results").addEventListener("click", (event) => {
  const suggestion = event.target.closest("[data-suggestion]");
  if (suggestion) { queryInput.value = suggestion.dataset.suggestion; runSearch(); return; }
  const showMore = event.target.closest("[data-show-more]");
  if (showMore) { state.visibleCount += 25; render(); }
});

const urlParams = new URLSearchParams(window.location.search);
state.query = urlParams.get("q") || "";
state.stateFilter = urlParams.get("state") || "";
state.statusFilter = urlParams.get("status") || "";
queryInput.value = state.query;
init();
