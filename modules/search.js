const TERM_ALIASES = new Map([
  ["pvt", "private"], ["ltd", "limited"], ["co", "company"],
  ["corp", "corporation"], ["inc", "incorporated"]
]);

export function normalize(value) {
  return String(value || "").toLowerCase().normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]/g, "");
}

export function hasInvalidSearchCharacters(value) {
  return /[^a-zA-Z0-9\s]/.test(String(value || ""));
}

function tokens(value) {
  return String(value || "").toLowerCase().normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim()
    .split(/\s+/).filter(Boolean).map((token) => TERM_ALIASES.get(token) || token);
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a) return b.length; if (!b) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    previous = current;
  }
  return previous[b.length];
}

function tokenSimilarity(queryToken, candidateToken) {
  if (queryToken === candidateToken) return 1;
  if (queryToken.length >= 2 && candidateToken.startsWith(queryToken)) return 0.92;
  if (candidateToken.length >= 3 && queryToken.startsWith(candidateToken)) return 0.88;
  if (queryToken.length < 3) return 0;
  return 1 - levenshtein(queryToken, candidateToken) / Math.max(queryToken.length, candidateToken.length);
}

export function fieldScore(query, value) {
  const qTokens = tokens(query), vTokens = tokens(value);
  if (!qTokens.length || !vTokens.length) return 0;
  const q = qTokens.join(""), v = vTokens.join("");
  if (v === q) return 1000;
  if (v.startsWith(q)) return 850 + Math.min(q.length, 80);
  if (v.includes(q)) return 700 + Math.min(q.length, 80);
  const tokenScores = qTokens.map((token) => Math.max(...vTokens.map((candidate) => tokenSimilarity(token, candidate)), 0));
  if (tokenScores.some((score) => score < 0.68)) return 0;
  const average = tokenScores.reduce((sum, score) => sum + score, 0) / tokenScores.length;
  return 430 + Math.round(average * 260) + Math.min(qTokens.length, 4) * 20;
}

export function scoreRow(row, query) {
  if (!query.trim()) return 1;
  const number = normalize(row.company_number), q = normalize(query);
  if (number === q) return 3000;
  if (number.startsWith(q)) return 2400 + q.length;
  if (number.includes(q)) return 2200 + q.length;
  return Math.max(fieldScore(query, row.name), fieldScore(query, row.old_name) - 30);
}

export function parseSearchQuery(query, states = [], statuses = []) {
  const words = String(query || "").trim().split(/\s+/).filter(Boolean);
  const lower = words.map((word) => word.toLowerCase());
  const findPhrase = (values) => {
    const candidates = values.flatMap((value) => {
      const phrase = value.toLowerCase().split(/\s+/);
      return [{ value, phrase }, ...(phrase.length > 1 ? [{ value, phrase: [phrase[0]] }] : [])];
    });
    const matches = [];
    for (const { value, phrase } of candidates) {
      for (let start = 0; start <= lower.length - phrase.length; start += 1) {
        const exact = phrase.every((word, offset) => lower[start + offset] === word);
        const prefix = phrase.every((word, offset) => word.startsWith(lower[start + offset]) && lower[start + offset].length >= 2);
        if (exact || prefix) {
          const score = phrase.length > 1 ? (exact ? 4 : 3) : (prefix && !exact ? 2 : 1);
          matches.push({ value, start, length: phrase.length, score });
        }
      }
    }
    return matches.sort((a, b) => b.score - a.score || b.length - a.length)[0] || null;
  };
  const stateMatch = findPhrase(states);
  const statusMatch = findPhrase(statuses);
  const yearIndex = lower.findIndex((word) => /^(19|20)\d{2}$/.test(word));
  const consumed = new Set();
  if (stateMatch) for (let i = 0; i < stateMatch.length; i += 1) consumed.add(stateMatch.start + i);
  if (statusMatch) for (let i = 0; i < statusMatch.length; i += 1) consumed.add(statusMatch.start + i);
  if (yearIndex >= 0) consumed.add(yearIndex);
  const remaining = [];
  words.forEach((word, index) => { if (!consumed.has(index)) remaining.push(word); });
  return { textQuery: remaining.join(" "), state: stateMatch?.value || "", stateTerm: stateMatch ? words.slice(stateMatch.start, stateMatch.start + stateMatch.length).join(" ") : "", status: statusMatch?.value || "", year: yearIndex >= 0 ? lower[yearIndex] : "", invalid: hasInvalidSearchCharacters(query) };
}

export function getMatchType(row, query) {
  if (!query.trim()) return "browse";
  const number = normalize(row.company_number), q = normalize(query);
  if (number === q) return "Exact company number";
  if (number.startsWith(q)) return "Company number prefix";
  const current = normalize(row.name), old = normalize(row.old_name);
  if (current === q) return "Exact company name";
  if (old && old === q) return "Exact former name";
  const queryTokens = tokens(query);
  if (queryTokens.every((token) => tokens(row.name).includes(token) || tokens(row.old_name).includes(token))) return "Direct name match";
  if (current.startsWith(q) || (old && old.startsWith(q))) return "Name starts with search";
  if (current.includes(q) || (old && old.includes(q))) return "Name contains search";
  return "Possible spelling match";
}

export function searchRows(rows, query, filters = {}) {
  if (hasInvalidSearchCharacters(query)) return [];
  return rows.filter((row) => (!filters.state || row.state === filters.state) && (!filters.status || row.status === filters.status) && (!filters.year || row.incorporated.startsWith(String(filters.year))))
    .map((row) => ({ row, score: scoreRow(row, query), matchType: getMatchType(row, query) }))
    .filter((item) => !query.trim() || item.score >= 300)
    .sort((a, b) => b.score - a.score || a.row.name.localeCompare(b.row.name));
}

function commonCharacterIndexes(queryToken, candidateToken) {
  const table = Array.from({ length: queryToken.length + 1 }, () => Array(candidateToken.length + 1).fill(0));
  for (let i = 1; i <= queryToken.length; i += 1) {
    for (let j = 1; j <= candidateToken.length; j += 1) {
      table[i][j] = queryToken[i - 1] === candidateToken[j - 1]
        ? table[i - 1][j - 1] + 1
        : Math.max(table[i - 1][j], table[i][j - 1]);
    }
  }
  const indexes = [];
  let i = queryToken.length, j = candidateToken.length;
  while (i && j) {
    if (queryToken[i - 1] === candidateToken[j - 1]) { indexes.push(j - 1); i -= 1; j -= 1; }
    else if (table[i - 1][j] >= table[i][j - 1]) i -= 1;
    else j -= 1;
  }
  return indexes.reverse();
}

export function highlightRanges(value, query) {
  const ranges = [];
  const queryTerms = tokens(query);
  const rawPattern = /[A-Za-z0-9]+/g;
  let match;
  while ((match = rawPattern.exec(String(value || "")))) {
    const rawToken = match[0];
    const candidateToken = tokens(rawToken)[0] || "";
    const directTerm = queryTerms.find((queryTerm) => queryTerm.length >= 2 && candidateToken.includes(queryTerm));
    if (directTerm) {
      const start = candidateToken.indexOf(directTerm);
      ranges.push([match.index + start, match.index + start + directTerm.length]);
      continue;
    }
    let best = { queryToken: "", score: 0 };
    for (const queryToken of queryTerms) {
      const score = tokenSimilarity(queryToken, candidateToken);
      if (score > best.score) best = { queryToken, score };
    }
    if (best.score < 0.65) continue;
    if (candidateToken === best.queryToken || candidateToken.startsWith(best.queryToken)) {
      ranges.push([match.index, match.index + Math.min(rawToken.length, best.queryToken.length)]);
    } else if (best.queryToken.startsWith(candidateToken)) {
      ranges.push([match.index, match.index + rawToken.length]);
    } else {
      for (const index of commonCharacterIndexes(best.queryToken, candidateToken)) ranges.push([match.index + index, match.index + index + 1]);
    }
  }
  return ranges;
}

export function groupResults(results) {
  const groups = new Map();
  for (const result of results) {
    const key = normalize(result.row.name);
    if (!groups.has(key)) groups.set(key, { name: result.row.name, items: [] });
    groups.get(key).items.push(result);
  }
  return [...groups.values()];
}

export function suggestCorrections(rows, query, filters = {}) {
  const queryTokens = tokens(query);
  if (!queryTokens.length) return [];
  return rows.filter((row) => (!filters.state || row.state === filters.state) && (!filters.status || row.status === filters.status))
    .map((row) => {
      const candidates = [...tokens(row.name), ...tokens(row.old_name)];
      const scores = queryTokens.map((queryToken) => Math.max(...candidates.map((candidate) => tokenSimilarity(queryToken, candidate)), 0));
      return { row, score: scores.reduce((sum, score) => sum + score, 0) / scores.length, allTermsClose: scores.every((score) => score >= 0.72) };
    })
    .filter((item) => item.allTermsClose)
    .sort((a, b) => b.score - a.score || a.row.name.localeCompare(b.row.name))
    .filter((item, index, all) => all.findIndex((candidate) => normalize(candidate.row.name) === normalize(item.row.name)) === index)
    .slice(0, 3);
}
