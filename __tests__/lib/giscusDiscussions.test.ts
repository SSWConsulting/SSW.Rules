/**
 * @jest-environment node
 */
import { createHash } from "node:crypto";
import { unstable_cache } from "next/cache";
import { getDiscussionNumberForGuid } from "@/lib/services/github/giscusDiscussions.service";

jest.mock("next/cache", () => ({ unstable_cache: jest.fn((fn: unknown) => fn) }));
jest.mock("@/lib/services/github/github.utils", () => ({ getGitHubAppToken: jest.fn(async () => "token") }));

// The module calls unstable_cache one time, when it loads
const [, , cacheOptions] = (unstable_cache as jest.Mock).mock.calls[0];

const sha1 = (value: string) => createHash("sha1").update(value).digest("hex");

type PageNode = { number: number; title: string; body?: string | null; comments: { totalCount: number } };

const discussionsPage = (nodes: PageNode[]) =>
  new Response(JSON.stringify({ data: { repository: { discussions: { pageInfo: { hasNextPage: false, endCursor: null }, nodes } } } }), { status: 200 });

// The real shape giscus writes: the term as a `# ` header, then the page description and
// backlink, then the sha1 marker its strict mapping searches for.
const giscusBody = (term: string, uri: string) => `# ${term}\n\nSome rule description\n\nhttps://www.ssw.com.au/rules/${uri}/\n\n<!-- sha1: ${sha1(term)} -->`;

describe("giscus discussion numbers", () => {
  const savedEnv = { ...process.env };
  const savedFetch = global.fetch;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_GITHUB_ORG = "SSWConsulting";
    process.env.NEXT_PUBLIC_GISCUS_REPO_NAME = "SSW.Rules.Content";
  });
  afterEach(() => {
    process.env = { ...savedEnv };
    global.fetch = savedFetch;
  });

  // Each rule page calls the cached function, so a number here makes Next.js render each rule page again after that time
  it("gives the rule pages no revalidation period", () => {
    expect(cacheOptions.revalidate).toBeUndefined();
    expect(cacheOptions.tags).toEqual(["giscus-discussion-numbers"]);
  });

  it("resolves a rule GUID to the discussion that has the most comments", async () => {
    global.fetch = jest.fn(async () =>
      discussionsPage([
        { number: 12, title: "ABC-123", comments: { totalCount: 0 } },
        { number: 7, title: "abc-123 ", comments: { totalCount: 4 } },
        { number: 9, title: "other-guid", comments: { totalCount: 1 } },
      ])
    ) as unknown as typeof fetch;

    await expect(getDiscussionNumberForGuid(" ABC-123 ")).resolves.toBe(7);
    await expect(getDiscussionNumberForGuid("no-discussion-yet")).resolves.toBeNull();
  });

  // SSW.Rules#2765 aftermath: nine threads were renamed by hand from the rule GUID to the
  // human-readable rule title, which orphaned 177 comments while this map keyed on titles.
  it("finds a thread whose title was renamed, using the sha1 marker in its body", async () => {
    const guid = "49ac441c-6882-4c4b-adef-47f4e87ea68c";

    global.fetch = jest.fn(async () =>
      discussionsPage([
        { number: 9733, title: "Do you use the best AI Powered IDE?", body: giscusBody(guid, "best-ai-powered-ide"), comments: { totalCount: 68 } },
      ])
    ) as unknown as typeof fetch;

    await expect(getDiscussionNumberForGuid(guid)).resolves.toBe(9733);
  });

  it("finds a renamed thread from the guid header alone, when the marker was edited away", async () => {
    const guid = "5ed09331-e71d-433e-90b7-4ae509ea0099";
    const body = `# ${guid}\n\nSecret Ingredients to Quality Software\n\nhttps://www.ssw.com.au/rules/use-github-discussions/`;

    global.fetch = jest.fn(async () =>
      discussionsPage([{ number: 9534, title: "Do you use GitHub Discussions?", body, comments: { totalCount: 2 } }])
    ) as unknown as typeof fetch;

    await expect(getDiscussionNumberForGuid(guid)).resolves.toBe(9534);
  });

  // A duplicate thread created during the search outage has its own marker, so both the
  // original and the duplicate resolve and the busiest one has to win.
  it("prefers the busiest thread when the original and an outage duplicate both match", async () => {
    const guid = "01cc440f-7eff-49ca-a544-acbfd93e11f1";

    global.fetch = jest.fn(async () =>
      discussionsPage([
        { number: 13528, title: guid, body: giscusBody(guid, "separate-messages"), comments: { totalCount: 2 } },
        { number: 10205, title: guid, body: giscusBody(guid, "separate-messages"), comments: { totalCount: 19 } },
      ])
    ) as unknown as typeof fetch;

    await expect(getDiscussionNumberForGuid(guid)).resolves.toBe(10205);
  });

  it("ignores threads that carry no evidence of the rule, even when the body mentions it", async () => {
    global.fetch = jest.fn(async () =>
      discussionsPage([
        {
          number: 5,
          title: "2024-06-07 - 3 steps to a PBI - Chewing the Fat",
          body: "Let's talk about [this rule](https://www.ssw.com.au/rules/3-steps-to-a-pbi)",
          comments: { totalCount: 9 },
        },
      ])
    ) as unknown as typeof fetch;

    await expect(getDiscussionNumberForGuid("3-steps-to-a-pbi")).resolves.toBeNull();
  });

  // Keep this test last: after a failure, the service does not call GitHub for some minutes
  it("returns null when GitHub fails, so the page falls back to the search mapping", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    global.fetch = jest.fn(async () => new Response("", { status: 502, statusText: "Bad Gateway" })) as unknown as typeof fetch;

    await expect(getDiscussionNumberForGuid("abc-123")).resolves.toBeNull();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
