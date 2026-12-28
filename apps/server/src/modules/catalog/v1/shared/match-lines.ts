import {
  type IngredientMatchCandidate,
  type ParsedIngredientMatch,
  RECIPE_LIMITS,
} from "@forkcast/core/contracts";
import {
  type CatalogIndex,
  ingredientRequiresReview,
  limitText,
  matchCatalogIngredients,
  normalizeIngredientAlias,
  parseIngredientLine,
  resolveIngredientIds,
} from "@forkcast/core/domain";
import type { Database } from "../../../../infra/db/port";
import {
  findTrgmCandidatesBatch,
  type TrgmCandidateRow,
} from "../routes/match-ingredients/db-access";
import { loadCatalogSnapshot } from "./catalog-index";

const toCandidate = (
  catalog: CatalogIndex,
  id: string,
  score: number,
  exact: boolean,
): IngredientMatchCandidate | null => {
  const entry = catalog.byId.get(id);
  if (entry === undefined) return null;
  return {
    id: entry.id,
    key: entry.key,
    label: entry.primaryName,
    categoryKey: entry.categoryKey,
    score: Math.min(1, Math.max(0, Math.round(score * 10000) / 10000)),
    exact,
  };
};

interface LocalResolution {
  readonly resolved: boolean;
  readonly candidates: IngredientMatchCandidate[];
  readonly bestMatchId: string | null;
  readonly matchStatus: ParsedIngredientMatch["matchStatus"];
}

const resolveLocally = (normName: string, catalog: CatalogIndex): LocalResolution => {
  if (normName === "") {
    return { resolved: true, candidates: [], bestMatchId: null, matchStatus: "unmatched" };
  }

  const directIds = resolveIngredientIds(normName, (form) => catalog.aliasToIds.get(form));
  if (directIds.length > 0) {
    const exact = catalog.aliasToIds.has(normName);
    const candidates = directIds
      .slice(0, 3)
      .map((id) => toCandidate(catalog, id, exact ? 1 : 0.97, exact))
      .filter((c): c is IngredientMatchCandidate => c !== null);
    if (directIds.length === 1 && candidates[0] !== undefined) {
      return {
        resolved: true,
        candidates,
        bestMatchId: candidates[0].id,
        matchStatus: "matched",
      };
    }
    return {
      resolved: true,
      candidates,
      bestMatchId: null,
      matchStatus: "ambiguous",
    };
  }

  const tokens = normName.match(/[\p{L}\p{N}]+/gu) ?? [];
  const { matches, unmatchedTokens } = matchCatalogIngredients(tokens, catalog);
  if (matches.length === 0) {
    return { resolved: false, candidates: [], bestMatchId: null, matchStatus: "unmatched" };
  }

  const distinctIds = new Set<string>();
  const mergedCandidates: IngredientMatchCandidate[] = [];
  for (const match of matches) {
    const candidateIds = match.candidateIds.length > 0 ? match.candidateIds : [match.ingredientId];
    for (const id of candidateIds) {
      if (distinctIds.has(id)) continue;
      distinctIds.add(id);
      const score = match.exact ? (unmatchedTokens.length === 0 ? 1 : 0.92) : 0.85;
      const cand = toCandidate(catalog, id, score, match.exact && unmatchedTokens.length === 0);
      if (cand !== null) mergedCandidates.push(cand);
    }
  }

  const top3 = mergedCandidates.slice(0, 3);
  if (matches.length === 1) {
    const only = matches[0];
    if (only !== undefined) {
      if (unmatchedTokens.length > 0 || only.ambiguous || only.candidateIds.length > 1) {
        return { resolved: true, candidates: top3, bestMatchId: null, matchStatus: "ambiguous" };
      }
      if (only.exact && tokens.join(" ") === normName) {
        return {
          resolved: true,
          candidates: top3,
          bestMatchId: only.ingredientId,
          matchStatus: "matched",
        };
      }
      return { resolved: false, candidates: top3, bestMatchId: null, matchStatus: "unmatched" };
    }
  }

  return { resolved: true, candidates: top3, bestMatchId: null, matchStatus: "ambiguous" };
};

const mergeWithTrgm = (
  local: LocalResolution,
  trgmRows: readonly TrgmCandidateRow[],
  catalog: CatalogIndex,
): {
  readonly candidates: IngredientMatchCandidate[];
  readonly bestMatchId: string | null;
  readonly matchStatus: ParsedIngredientMatch["matchStatus"];
} => {
  const byId = new Map<string, IngredientMatchCandidate>();
  for (const cand of local.candidates) {
    byId.set(cand.id, cand);
  }
  for (const row of trgmRows) {
    const cand = toCandidate(catalog, row.id, row.score, false);
    if (cand === null) continue;
    const prev = byId.get(cand.id);
    if (prev === undefined || cand.score > prev.score) {
      byId.set(cand.id, cand);
    }
  }

  const ranked = [...byId.values()]
    .sort((a, b) => {
      if (a.exact !== b.exact) return a.exact ? -1 : 1;
      if (b.score !== a.score) return b.score - a.score;
      return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    })
    .slice(0, 3);

  const first = ranked[0];
  const second = ranked[1];
  if (first === undefined) {
    return { candidates: [], bestMatchId: null, matchStatus: "unmatched" };
  }
  // word_similarity can score a single word of a different ingredient almost perfectly.
  if (
    first.score >= 0.85 &&
    local.candidates.some((candidate) => candidate.id === first.id) &&
    (second === undefined || first.score - second.score >= 0.08)
  ) {
    return { candidates: ranked, bestMatchId: first.id, matchStatus: "matched" };
  }
  if (first.score >= 0.45) {
    return { candidates: ranked, bestMatchId: null, matchStatus: "ambiguous" };
  }
  return { candidates: ranked, bestMatchId: null, matchStatus: "unmatched" };
};

export interface MatchIngredientLinesInput {
  readonly lines: readonly string[];
  readonly language?: string | undefined;
}

export const matchIngredientLines = async (
  db: Database,
  input: MatchIngredientLinesInput,
): Promise<ParsedIngredientMatch[]> => {
  if (input.lines.length === 0) return [];
  const { index, unitLookup } = await loadCatalogSnapshot(db);
  const catalog = index(input.language);

  const parsedItems = input.lines.map((rawLine) => {
    const parsed = parseIngredientLine(rawLine, {
      language: input.language,
      unitLookup,
    });
    const normName =
      parsed.nameText.length > RECIPE_LIMITS.nameText
        ? ""
        : normalizeIngredientAlias(parsed.nameText);
    const local = resolveLocally(normName, catalog);
    return { parsed, normName, local };
  });

  const unresolvedNames = parsedItems
    .filter((item) => !item.local.resolved && item.normName.length >= 2)
    .map((item) => item.normName);

  const trgmMap = await findTrgmCandidatesBatch(db, unresolvedNames);

  return parsedItems.map(({ parsed, normName, local }) => {
    const resolved = local.resolved
      ? {
          candidates: local.candidates,
          bestMatchId: local.bestMatchId,
          matchStatus: local.matchStatus,
        }
      : mergeWithTrgm(local, trgmMap.get(normName) ?? [], catalog);

    const requireReview =
      resolved.bestMatchId !== null &&
      (ingredientRequiresReview(parsed.note) ||
        (/[/+&]/.test(normName) && !catalog.aliasToIds.has(normName)));
    return {
      rawText: parsed.rawText,
      nameText: limitText(parsed.nameText, RECIPE_LIMITS.nameText),
      note: parsed.note,
      quantityMin: parsed.quantityMin,
      quantityMax: parsed.quantityMax,
      unitId: parsed.unitId,
      unitRaw: parsed.unitRaw,
      packSize: parsed.packSize,
      packUnitId: parsed.packUnitId,
      qtyOrigin: parsed.qtyOrigin,
      optional: parsed.optional,
      candidates: resolved.candidates,
      bestMatchId: requireReview ? null : resolved.bestMatchId,
      matchStatus: requireReview ? "ambiguous" : resolved.matchStatus,
    };
  });
};
