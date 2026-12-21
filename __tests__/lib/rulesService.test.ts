/**
 * @jest-environment node
 */
const request = jest.fn();
const activityLatestRulesQuery = jest.fn();
const latestRulesQuery = jest.fn();

jest.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));
// The factory runs before the mock above is initialized, so it reads it only when a request is sent
jest.mock("@/tina/__generated__/client", () => ({
  __esModule: true,
  default: {
    request: (...args: unknown[]) => request(...args),
    queries: {
      activityLatestRulesQuery: (...args: unknown[]) => activityLatestRulesQuery(...args),
      latestRulesQuery: (...args: unknown[]) => latestRulesQuery(...args),
    },
  },
}));
jest.mock("@/tina/__generated__/types", () => ({ CategoryRuleCountsQueryDocument: "query categoryRuleCountsQuery" }));

import { fetchActivityLatestRules, fetchCategoryRuleCounts, fetchLatestRules, fetchRuleCount } from "@/lib/services/rules/rules.service";

const THROTTLED = "Error retrieving data from DynamoDB: Throughput exceeds the current capacity of your table or index.";

const rule = (path: string) => ({ rule: { __typename: "Rule", isArchived: false, _sys: { relativePath: path } } });
const page = (errors: { message: string }[] | null, data: unknown = null) => ({ data, errors });
const counts = {
  categoryConnection: {
    edges: [{ node: { __typename: "CategoryCategory", _sys: { filename: "rules-to-better-email" }, index: [rule("a/rule.mdx"), rule("b/rule.mdx")] } }],
    pageInfo: { hasNextPage: false, endCursor: null },
  },
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, "warn").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
  // Run the retry delays at once
  jest.spyOn(global, "setTimeout").mockImplementation(((callback: () => void) => {
    callback();
    return 0;
  }) as unknown as typeof setTimeout);
});

afterEach(() => jest.restoreAllMocks());

describe("category rule counts", () => {
  it("counts the rules of each category", async () => {
    request.mockResolvedValue(page(null, counts));

    await expect(fetchCategoryRuleCounts()).resolves.toEqual({ "rules-to-better-email": 2 });
    await expect(fetchRuleCount()).resolves.toBe(2);
  });

  it("keeps the counts when some rules are missing", async () => {
    request.mockResolvedValue(page([{ message: "Unable to find record public/uploads/rules/gone/rule.mdx" }], counts));

    await expect(fetchCategoryRuleCounts()).resolves.toEqual({ "rules-to-better-email": 2 });
  });

  it("retries a throttled page of categories", async () => {
    request.mockResolvedValueOnce(page([{ message: THROTTLED }])).mockResolvedValue(page(null, counts));

    await expect(fetchCategoryRuleCounts()).resolves.toEqual({ "rules-to-better-email": 2 });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("does not return empty counts as a success after a fatal error", async () => {
    request.mockResolvedValue(page([{ message: "Internal resolver error" }]));

    // The callers keep their old fallback (an empty result) after the error, but only after it is logged
    await expect(fetchCategoryRuleCounts()).resolves.toEqual({});
    expect(console.error).toHaveBeenCalledWith(
      "Failed to fetch category rule counts:",
      expect.objectContaining({ message: expect.stringContaining("Internal resolver error") })
    );
    expect(request).toHaveBeenCalledTimes(1);
  });
});

describe("latest rules", () => {
  // A rule merged through Git has no lastUpdated, so only the created sort returns it
  const edited = { id: "edited", guid: "edited", uri: "edited", created: "2026-01-01T00:00:00.000Z", lastUpdated: "2026-12-02T00:00:00.000Z" };
  const mergedThroughGit = { id: "git", guid: "git", uri: "git", created: "2026-12-03T00:00:00.000Z", lastUpdated: null };
  const older = { id: "older", guid: "older", uri: "older", created: "2026-11-01T00:00:00.000Z", lastUpdated: "2026-11-02T00:00:00.000Z" };
  const connection = (...nodes: object[]) => ({ data: { ruleConnection: { edges: nodes.map((node) => ({ node })) } } });
  const bySort = (query: jest.Mock) =>
    query.mockImplementation(({ sortOption }: { sortOption: string }) =>
      Promise.resolve(sortOption === "created" ? connection(mergedThroughGit, edited) : connection(edited, older))
    );

  it("lists the homepage latest rules in Tina's created order with one query", async () => {
    activityLatestRulesQuery.mockResolvedValue(connection(mergedThroughGit, edited));

    const rules = await fetchActivityLatestRules(2);

    expect(rules.map((r) => r.guid)).toEqual(["git", "edited"]);
    expect(activityLatestRulesQuery).toHaveBeenCalledTimes(1);
  });

  it("ranks a rule with no lastUpdated by its created date in the latest rules list", async () => {
    bySort(latestRulesQuery);

    const rules = await fetchLatestRules(3, "lastUpdated");

    expect(rules.map((r: { id: string }) => r.id)).toEqual(["git", "edited", "older"]);
  });

  it("keeps the created sort to one query", async () => {
    bySort(latestRulesQuery);

    const rules = await fetchLatestRules(2, "created");

    expect(rules.map((r: { id: string }) => r.id)).toEqual(["git", "edited"]);
    expect(latestRulesQuery).toHaveBeenCalledTimes(1);
  });

  it("falls back to the lastUpdated list when the created query fails", async () => {
    latestRulesQuery.mockImplementation(({ sortOption }: { sortOption: string }) =>
      sortOption === "created" ? Promise.reject(new Error("Internal resolver error")) : Promise.resolve(connection(edited, older))
    );

    const rules = await fetchLatestRules(3, "lastUpdated");

    expect(rules.map((r: { id: string }) => r.id)).toEqual(["edited", "older"]);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("by created"), expect.any(Error));
  });

  it("falls back to the created list when the lastUpdated query fails", async () => {
    latestRulesQuery.mockImplementation(({ sortOption }: { sortOption: string }) =>
      sortOption === "created" ? Promise.resolve(connection(mergedThroughGit, edited)) : Promise.reject(new Error("Internal resolver error"))
    );

    const rules = await fetchLatestRules(3, "lastUpdated");

    expect(rules.map((r: { id: string }) => r.id)).toEqual(["git", "edited"]);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("by lastUpdated"), expect.any(Error));
  });

  it("fails when both latest rules queries fail", async () => {
    latestRulesQuery.mockRejectedValue(new Error("Internal resolver error"));

    await expect(fetchLatestRules(3, "lastUpdated")).rejects.toThrow("Internal resolver error");
  });
});
