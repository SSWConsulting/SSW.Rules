import { createHash } from "node:crypto";
import { unstable_cache } from "next/cache";
import { getGitHubAppToken } from "./github.utils";

const GITHUB_GRAPHQL_URL = "https://api.github.com/graphql";
const PAGE_SIZE = 100;
// Safety stop so a pagination bug can never loop forever. 100 pages = 10,000 discussions.
const MAX_PAGES = 100;

const GUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
// giscus stamps this into the discussion body when it creates a thread, and its own strict
// mapping searches for it. The marker survives a title change, so it cannot be renamed away.
const SHA1_MARKER_PATTERN = /<!--\s*sha1:\s*([0-9a-f]{40})\s*-->/i;

/**
 * giscus normally resolves a rule to its discussion with `mapping="specific"`, which
 * *searches* for a discussion titled with the rule GUID. When GitHub's discussion
 * search index is unavailable for the content repo, that search returns nothing and
 * every rule renders an empty comment box - see SSW.Rules#2765.
 *
 * The `discussions` connection used here is not search-backed, so it keeps working.
 * We build a rule -> discussion number map from it and let giscus map by number.
 */
const GET_DISCUSSION_NUMBERS_QUERY = `
  query GetGiscusDiscussionNumbers($owner: String!, $name: String!, $categoryId: ID, $cursor: String) {
    repository(owner: $owner, name: $name) {
      discussions(first: ${PAGE_SIZE}, after: $cursor, categoryId: $categoryId) {
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          number
          title
          body
          comments {
            totalCount
          }
        }
      }
    }
  }
`;

interface DiscussionNumberNode {
  number: number;
  title: string;
  body: string | null;
  comments: { totalCount: number };
}

interface DiscussionNumbersResponse {
  data?: {
    repository?: {
      discussions?: {
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
        nodes: (DiscussionNumberNode | null)[] | null;
      } | null;
    } | null;
  };
  errors?: { message: string }[];
}

interface DiscussionCandidate {
  number: number;
  comments: number;
}

type CandidateIndex = Record<string, DiscussionCandidate[]>;

type KeyKind = "title" | "guid" | "sha";

/** Keys are written and read through here, so both sides can never drift apart. */
function keyFor(kind: KeyKind, value: string): string {
  return `${kind}:${value}`;
}

function sha1(value: string): string {
  return createHash("sha1").update(value).digest("hex");
}

/**
 * Every key one discussion should be findable by.
 *
 * The title alone is not enough: a thread created with the rule GUID has been renamed to
 * the human-readable rule title by hand at least nine times, which silently orphaned 177
 * comments because this map only looked at titles. The body keeps the term giscus was
 * given - both as a `# <guid>` header and as a `sha1(guid)` marker - and neither changes
 * when someone edits the title.
 *
 * The body keys are only trusted inside the configured category. Chewing the Fat threads
 * are created by giscus from the same rule GUIDs, so with the category filter missing
 * (GitHub also ignores an empty `categoryId`) a rule page would inherit the 56-comment
 * Chewing the Fat thread #5241 instead of its own empty thread #13522.
 */
function keysForDiscussion({ title, body }: { title: string; body: string | null }, options: { trustBody: boolean }): string[] {
  const trimmedTitle = title.trim();
  const lowerTitle = trimmedTitle.toLowerCase();
  const keys = [keyFor("title", lowerTitle)];

  if (!options.trustBody) return keys;

  if (GUID_PATTERN.exec(lowerTitle)?.[0] === lowerTitle) {
    keys.push(keyFor("guid", lowerTitle));
  }

  if (body) {
    const [firstLine = ""] = body.split("\n");
    const header = firstLine.trim().replace(/^#\s*/, "").trim().toLowerCase();

    if (GUID_PATTERN.exec(header)?.[0] === header) {
      keys.push(keyFor("guid", header));
    }

    const marker = SHA1_MARKER_PATTERN.exec(body)?.[1];
    if (marker) {
      keys.push(keyFor("sha", marker.toLowerCase()));
    }
  }

  return keys;
}

async function fetchDiscussionCandidates(): Promise<CandidateIndex> {
  const org = process.env.NEXT_PUBLIC_GITHUB_ORG;
  // Must be the same repo the widget points at (components/Discussion.tsx), since a
  // discussion number only means anything within one repo. Deliberately does not honour
  // GISCUS_ACTIVITY_REPO_NAME, which overrides the repo for the activity feed only.
  const repoName = process.env.NEXT_PUBLIC_GISCUS_REPO_NAME;
  const categoryId = process.env.NEXT_PUBLIC_GISCUS_CATEGORY_ID || null;

  if (!org || !repoName) {
    throw new Error("Missing NEXT_PUBLIC_GITHUB_ORG or NEXT_PUBLIC_GISCUS_REPO_NAME environment variables.");
  }

  const token = await getGitHubAppToken();
  // While discussion search was down, giscus could not find existing discussions and
  // created empty duplicates under the same GUID, so one key can point at several
  // discussions. Callers pick the busiest one, falling back to the lowest number (the
  // original) when comment counts tie, so a rule never maps to an empty duplicate that
  // shadows its real conversation.
  const candidates: CandidateIndex = {};
  let cursor: string | null = null;

  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await fetch(GITHUB_GRAPHQL_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "User-Agent": "Rules.V3",
      },
      body: JSON.stringify({
        query: GET_DISCUSSION_NUMBERS_QUERY,
        variables: { owner: org, name: repoName, categoryId, cursor },
      }),
    });

    if (!res.ok) {
      throw new Error(`GitHub Discussions API error: ${res.status} ${res.statusText}`);
    }

    const json: DiscussionNumbersResponse = await res.json();

    if (json.errors?.length) {
      throw new Error(`GitHub GraphQL errors: ${JSON.stringify(json.errors)}`);
    }

    const connection = json.data?.repository?.discussions;
    if (!connection) break;

    for (const node of connection.nodes ?? []) {
      if (!node) continue;

      const candidate: DiscussionCandidate = { number: node.number, comments: node.comments?.totalCount ?? 0 };

      for (const key of keysForDiscussion(node, { trustBody: Boolean(categoryId) })) {
        const existing = candidates[key] ?? [];
        if (!existing.some((entry) => entry.number === candidate.number)) {
          existing.push(candidate);
        }
        candidates[key] = existing;
      }
    }

    if (!connection.pageInfo?.hasNextPage) break;
    cursor = connection.pageInfo.endCursor;
  }

  return candidates;
}

// No `revalidate`: Next.js copies a number to each page that calls this function and renders the page again
// after that time. Each rule page calls it, and a rule page must stay static until its rule changes.
// The numbers are read again in each build, and when the Tina webhook revalidates a rule page: that render
// does not use a cache entry that is older than the revalidation.
const getCachedDiscussionCandidates = unstable_cache(fetchDiscussionCandidates, ["giscus-discussion-numbers-v2"], {
  tags: ["giscus-discussion-numbers"],
});

// unstable_cache doesn't cache failures, so after one failed lookup skip GitHub for
// a few minutes. Otherwise every rule page in a build retries during an outage.
const RETRY_AFTER_MS = 5 * 60 * 1000;
let lastFailureAt = 0;

/**
 * Returns the discussion number for a rule GUID, or null when there is no discussion
 * yet or the lookup fails. Callers fall back to `mapping="specific"` on null, so a
 * failure here degrades to today's behaviour rather than breaking the page.
 */
export async function getDiscussionNumberForGuid(guid?: string | null): Promise<number | null> {
  if (!guid || Date.now() - lastFailureAt < RETRY_AFTER_MS) return null;

  try {
    const index = await getCachedDiscussionCandidates();
    const normalised = guid.trim().toLowerCase();

    // giscus hashes the term exactly as it was given, and rule GUIDs have been written in both
    // cases - avoid-automation-bias was uppercase when #11391 was created and has been
    // lowercased since. A digest cannot be normalised after the fact, so look up both casings.
    const keys = [keyFor("title", normalised), keyFor("guid", normalised), keyFor("sha", sha1(normalised)), keyFor("sha", sha1(normalised.toUpperCase()))];

    const found = keys.flatMap((key) => index[key] ?? []);
    if (!found.length) return null;

    const unique = [...new Map(found.map((candidate) => [candidate.number, candidate])).values()];
    const best = unique.reduce((incumbent, candidate) =>
      candidate.comments > incumbent.comments || (candidate.comments === incumbent.comments && candidate.number < incumbent.number) ? candidate : incumbent
    );

    return best.number;
  } catch (error) {
    lastFailureAt = Date.now();
    console.warn(`[giscusDiscussions] Could not resolve a discussion number for guid="${guid}":`, error);
    return null;
  }
}
