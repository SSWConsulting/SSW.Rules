import { unstable_cache } from "next/cache";
import { cache } from "react";
import { extractBodyPreview } from "@/lib/bodyUtils";
import { classifyTinaError, tinaResponseErrorMessages, tinaRetryOptions, withTinaRetry, withTinaRetryAllowingErrors } from "@/lib/tina/tinaRequest";
import { toSlug } from "@/lib/utils";
import { ActivityRule } from "@/models/ActivityRule";
import { PaginationResult, PaginationVars } from "@/models/Pagination";
import { QueryResult } from "@/models/QueryResult";
import { Rule } from "@/models/Rule";
import client from "@/tina/__generated__/client";
import { CategoryRuleCountsQueryDocument } from "@/tina/__generated__/types";
import { QuickLink } from "@/types/quickLink";
import { HOMEPAGE_TAG } from "./cacheTags";

type RuleSearchField = "title" | "uri";

type RuleQueryVars = PaginationVars & {
  q?: string;
  field?: RuleSearchField;
  sort?: string;
};

type LatestSort = "lastUpdated" | "created";

// Only a Tina save writes lastUpdated, so a rule merged through Git has none and Tina's lastUpdated sort leaves it out.
// Merging the newest rules by lastUpdated with the newest by created, ranked on lastUpdated ?? created, brings those rules back.
function mergeNewestFirst<T extends { lastUpdated?: string | null; created?: string | null }>(
  byUpdated: T[],
  byCreated: T[],
  keyOf: (rule: T) => string,
  size: number
): T[] {
  const unique = new Map<string, T>();
  for (const rule of [...byUpdated, ...byCreated]) {
    if (!unique.has(keyOf(rule))) unique.set(keyOf(rule), rule);
  }
  const time = (rule: T) => Date.parse(rule.lastUpdated || rule.created || "") || 0;
  return [...unique.values()].sort((a, b) => time(b) - time(a)).slice(0, size);
}

async function fetchActivityLatestRulesData(size: number = 200): Promise<ActivityRule[]> {
  try {
    const res = await withTinaRetry("activityLatestRulesQuery", (attempt) => client.queries.activityLatestRulesQuery({ size }, tinaRetryOptions(attempt)));

    const rules = res?.data?.ruleConnection?.edges?.filter((edge: any) => edge?.node?.guid).map((edge: any) => edge.node) || [];

    return rules.map(
      (r: any): ActivityRule => ({
        guid: r.guid,
        title: r.title,
        uri: r.uri,
        lastCommentAt: "",
        commentCount: 0,
        authors: r.authors?.map((a: any) => a.title).filter(Boolean) || [],
        created: r.created || null,
        createdBy: r.createdBy || null,
        lastUpdated: r.lastUpdated || null,
        lastUpdatedBy: r.lastUpdatedBy || null,
        descriptionPreview: extractBodyPreview(r.body),
        categories: (r.categories || [])
          .map((c: any) => c?.category)
          .filter((c: any) => c?.title && c?.uri)
          .map((c: any) => ({ title: c.title, uri: c.uri })),
        thumbsUp: 0,
        thumbsDown: 0,
        discussionUrl: "",
      })
    );
  } catch (error) {
    console.error("Failed to fetch activity latest rules:", error);
    return [];
  }
}

export async function fetchActivityLatestRules(size: number = 200): Promise<ActivityRule[]> {
  const getCached = unstable_cache(fetchActivityLatestRulesData, [`activity-latest-rules-${size}`], { tags: ["activity-latest-rules", "latest-rules"] });
  return getCached(size);
}

async function queryLatestRules(size: number, sortOption: LatestSort, includeBody: boolean) {
  const res = await withTinaRetry("latestRulesQuery", (attempt) =>
    client.queries.latestRulesQuery(
      {
        size,
        sortOption,
        includeBody,
      },
      tinaRetryOptions(attempt)
    )
  );

  const results = res?.data?.ruleConnection?.edges?.filter((edge: any) => edge && edge.node).map((edge: any) => edge.node) || [];

  const enhanced = results.map((r: any) => {
    const displayName = r.lastUpdatedBy || r.createdBy;
    const authorUrl = displayName ? `https://ssw.com.au/people/${toSlug(displayName)}/` : null;
    return {
      ...r,
      authorUrl,
    };
  });

  return enhanced;
}

async function fetchLatestRulesData(size: number = 5, sortOption: LatestSort = "lastUpdated", includeBody: boolean = false) {
  if (sortOption === "created") return queryLatestRules(size, "created", includeBody);

  const [byUpdated, byCreated] = await Promise.allSettled([queryLatestRules(size, "lastUpdated", includeBody), queryLatestRules(size, "created", includeBody)]);
  if (byUpdated.status === "rejected" && byCreated.status === "rejected") throw byUpdated.reason;
  // One list beats failing the page, though it stays cached until the latest-rules tag is revalidated
  if (byUpdated.status === "rejected") console.error("Failed to fetch latest rules by lastUpdated, showing them by created only:", byUpdated.reason);
  if (byCreated.status === "rejected") console.error("Failed to fetch latest rules by created, showing them by lastUpdated only:", byCreated.reason);

  return mergeNewestFirst(
    byUpdated.status === "fulfilled" ? byUpdated.value : [],
    byCreated.status === "fulfilled" ? byCreated.value : [],
    (rule: any) => rule.id,
    size
  );
}

export async function fetchLatestRules(size: number = 5, sortOption: LatestSort = "lastUpdated", includeBody: boolean = false) {
  // Create a cached function with tags for revalidation
  const getCachedLatestRules = unstable_cache(
    fetchLatestRulesData,
    [`latest-rules-${size}-${sortOption}-${includeBody}`], // Cache key includes all parameters
    {
      tags: ["latest-rules"], // Tag for revalidation
    }
  );

  return await getCachedLatestRules(size, sortOption, includeBody);
}

// Shared function that fetches category rule data and computes both total unique rules and per-category counts
async function fetchCategoryRuleData(): Promise<{
  totalUniqueRules: number;
  categoryRuleCounts: Record<string, number>;
}> {
  const uniqueRulePaths = new Set<string>();
  const counts: Record<string, number> = {};

  let after: string | null = null;
  let hasNextPage = true;

  while (hasNextPage) {
    const variables = { first: 50, after };
    const res: any = await withTinaRetryAllowingErrors(`categoryRuleCountsQuery after=${after}`, String(CategoryRuleCountsQueryDocument), (query) =>
      (client as any).request({ query, variables, errorPolicy: "all" })
    );

    const errorMessages = tinaResponseErrorMessages(res);
    // A missing rule only lowers a count. Any other error could drop whole categories from the result.
    const otherErrors = errorMessages.filter((m) => classifyTinaError(m) !== "not-found");
    if (otherErrors.length > 0) {
      throw new Error(`[fetchCategoryRuleData] categoryRuleCountsQuery failed after=${after}:\n${otherErrors.join("\n")}`);
    }

    const missingRecordErrors = errorMessages.filter((m) => m.includes("Unable to find record"));
    if (missingRecordErrors.length > 0) {
      console.warn(`[fetchCategoryRuleData] Missing rule references detected while computing counts:\n${missingRecordErrors.join("\n")}`);
    }

    const conn: any = res?.data?.categoryConnection;
    const edges = conn?.edges ?? [];

    for (const edge of edges) {
      const categoryNode: any = edge?.node;
      if (!categoryNode || categoryNode.__typename !== "CategoryCategory") continue;

      const filename = categoryNode._sys?.filename;
      let categoryRuleCount = 0;

      for (const indexItem of categoryNode.index ?? []) {
        const rule: any = indexItem?.rule;
        if (!rule || rule.__typename !== "Rule") continue;
        if (rule.isArchived) continue;

        categoryRuleCount++;

        const relativePath = rule?._sys?.relativePath;
        if (typeof relativePath === "string" && relativePath) {
          uniqueRulePaths.add(relativePath);
        }
      }

      if (filename) {
        counts[filename] = categoryRuleCount;
      }
    }

    hasNextPage = !!conn?.pageInfo?.hasNextPage;
    after = conn?.pageInfo?.endCursor ?? null;
  }

  return {
    totalUniqueRules: uniqueRulePaths.size,
    categoryRuleCounts: counts,
  };
}

// Cached version of the shared fetch function
// Both fetchRuleCount() and fetchCategoryRuleCounts() use this same cache to avoid duplicate API calls
const getCachedCategoryRuleData = unstable_cache(fetchCategoryRuleData, ["category-rule-data"], {
  tags: ["category-rule-data", "rule-count"],
});

export async function fetchRuleCount(): Promise<number> {
  try {
    const data = await getCachedCategoryRuleData();
    return data.totalUniqueRules;
  } catch (error) {
    console.error("Failed to fetch rule count:", error);
    return 0;
  }
}

export async function fetchCategoryRuleCounts(): Promise<Record<string, number>> {
  try {
    const data = await getCachedCategoryRuleData();
    return data.categoryRuleCounts;
  } catch (error) {
    console.error("Failed to fetch category rule counts:", error);
    return {};
  }
}

export async function fetchArchivedRules(variables: { first?: number; after?: string } = {}): Promise<QueryResult<Rule>> {
  const result = await withTinaRetry("archivedRulesQuery", (attempt) => client.queries.archivedRulesQuery(variables, tinaRetryOptions(attempt)));

  const archivedRules = result.data.ruleConnection?.edges ? result.data.ruleConnection.edges.map((edge: any) => edge.node) : [];

  return {
    data: archivedRules as Rule[],
    pageInfo: result.data.ruleConnection?.pageInfo || { hasNextPage: false, endCursor: "" },
  };
}

export async function fetchAllArchivedRules(firstPerPage = 50): Promise<Rule[]> {
  const all: Rule[] = [];
  let after: string | undefined = undefined;
  let hasNextPage = true;

  while (hasNextPage) {
    const { data, pageInfo } = await fetchArchivedRules({
      first: firstPerPage,
      after,
    });

    all.push(...data);

    hasNextPage = pageInfo.hasNextPage;
    after = pageInfo.endCursor || undefined;
  }

  return all;
}

// Latest Rules renders on each request. Without this cache each view waits on TinaCloud, and a throttled request can
// hold the page for about 15 seconds of retries. A failed fetch throws, so nothing is cached for it. Next applies this
// revalidate time to every static page that calls it, so it matches Home and Categories (6 hours). The revalidate
// webhook clears the tag when the homepage file changes, so an edit still shows at once.
const fetchHomepage = unstable_cache(
  () => withTinaRetry("homepage", (attempt) => client.queries.homepage({ relativePath: "index.json" }, tinaRetryOptions(attempt))),
  ["homepage"],
  { revalidate: 21600, tags: [HOMEPAGE_TAG] }
);

export async function fetchQuickLinks(): Promise<QuickLink[]> {
  const res = await fetchHomepage();
  return Array.isArray(res.data.homepage.quickLinks?.links) ? (res.data.homepage.quickLinks.links as QuickLink[]) : [];
}

export const fetchHomepageData = cache(async () => {
  try {
    const res = await fetchHomepage();
    return { data: res.data, query: res.query, variables: res.variables };
  } catch (error) {
    console.error("Failed to fetch homepage data from Tina CMS:", error);
    return null;
  }
});

export async function fetchPaginatedRules(variables: RuleQueryVars = {}): Promise<PaginationResult<Rule>> {
  const { first, last, after, before, q, field = "title", sort } = variables;

  const filter = q && q.trim() ? { [field]: { startsWith: q.trim() } } : undefined;

  // Only the paginated rules API calls this, while a visitor waits, so it retries once (about 1 s) instead of four times
  const res = await withTinaRetry(
    "paginatedRulesQuery",
    (attempt) =>
      client.queries.paginatedRulesQuery(
        {
          first,
          last,
          after,
          before,
          sort,
          filter,
        },
        tinaRetryOptions(attempt)
      ),
    { attempts: 2 }
  );

  const conn = res?.data?.ruleConnection;
  const nodes = (conn?.edges ?? []).map((e: any) => e?.node).filter(Boolean);

  return {
    items: nodes as Rule[],
    pageInfo: {
      hasNextPage: !!conn?.pageInfo?.hasNextPage,
      hasPreviousPage: !!conn?.pageInfo?.hasPreviousPage,
      startCursor: conn?.pageInfo?.startCursor ?? null,
      endCursor: conn?.pageInfo?.endCursor ?? null,
    },
    totalCount: conn?.totalCount ?? 0,
  };
}
