"use client";

import Link from "next/link";
import { FaComment, FaThumbsDown, FaThumbsUp } from "react-icons/fa";
import { RiTimeFill } from "react-icons/ri";
import { Card } from "@/components/ui/card";
import { TimeAgo, useHydrated } from "@/components/TimeAgo";
import { ActivityRule } from "@/models/ActivityRule";

interface RuleActivityCardProps {
  rule: ActivityRule;
  rank: number;
  animatingMetric?: string | null;
  animationEpoch?: number;
  activeSort?: string;
}

/** Pass timeZone "UTC" until hydration, so the server HTML and the first browser render show the same date. */
function formatDate(dateStr: string | null, timeZone?: string): string | null {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone });
}

function shortenCategory(title: string): string {
  const match = title.match(/^Rules to Better\s+(.+)$/i);
  return match ? match[1] : title;
}

/** Returns { key, className } for the element that should animate. key must be passed as a JSX prop directly, not spread. */
function metricAnimProps(
  metric: string,
  animatingMetric: string | null | undefined,
  animationEpoch: number,
  activeSort: string | undefined,
  baseClassName: string
) {
  const isAnimating = animatingMetric === metric && animationEpoch > 0;
  const isBold = activeSort === metric;
  return {
    key: isAnimating ? animationEpoch : undefined,
    className: [baseClassName, isAnimating ? "animate-metric-pop" : "", isBold ? "font-bold" : ""].filter(Boolean).join(" "),
  };
}

export default function RuleActivityCard({ rule, rank, animatingMetric, animationEpoch = 0, activeSort }: RuleActivityCardProps) {
  const hydrated = useHydrated();
  // The Latest Rules tab is ordered by creation date, so it shows that date
  const showCreated = activeSort === "latestRules";
  const publishDate = formatDate(showCreated ? rule.created : (rule.lastUpdated ?? rule.created), hydrated ? undefined : "UTC");

  const displayBy = (showCreated ? rule.createdBy : rule.lastUpdatedBy || rule.createdBy) || (rule.authors.length > 0 ? rule.authors.join(", ") : null);

  const categoryLabels = rule.categories.length > 0 ? rule.categories.map((cat) => shortenCategory(cat.title)).join(", ") : null;

  const dateAnim = metricAnimProps("latestRules", animatingMetric, animationEpoch, activeSort, "inline-flex font-medium text-gray-500");
  const likedAnim = metricAnimProps(
    "mostLiked",
    animatingMetric,
    animationEpoch,
    activeSort,
    "flex items-center gap-1 no-underline text-gray-500 transition-colors cursor-pointer"
  );
  const commentedAnim = metricAnimProps("mostCommented", animatingMetric, animationEpoch, activeSort, "flex items-center gap-1");
  const lastCommentedAnim = metricAnimProps("lastCommented", animatingMetric, animationEpoch, activeSort, "flex items-center gap-1 text-gray-400 ml-auto");

  return (
    <Card className="mb-4 p-4">
      <div className="flex gap-1 min-w-0">
        {/* Rank number — matches rule-list-item-header style */}
        <span className="text-sm text-gray-500 mr-2 w-6 shrink-0 mt-1">#{rank}</span>

        {/* Card body */}
        <div className="min-w-0 flex-1 flex flex-col gap-2">
          {/* Title — matches rule-list-item-header: text-2xl, no-underline link, a:hover global red */}
          <h2 className="m-0 text-2xl">
            <Link href={`/${rule.uri}`} className="no-underline">
              {rule.title}
            </Link>
          </h2>

          {/* Last updated + category */}
          {(displayBy || publishDate || categoryLabels) && (
            <p className="text-xs text-gray-400 m-0">
              {publishDate && (
                <span>
                  {showCreated ? "Created" : "Last updated"} on{" "}
                  <span key={dateAnim.key} className={dateAnim.className}>
                    {publishDate}
                  </span>
                </span>
              )}
              {publishDate && displayBy && <span> by </span>}
              {displayBy && <span className="font-medium text-gray-500">{displayBy}</span>}
              {categoryLabels && (
                <>
                  <span> under </span>
                  <span className="font-medium text-gray-500">{categoryLabels}</span>
                </>
              )}
            </p>
          )}

          {/* Short description */}
          {rule.descriptionPreview && <p className="text-sm text-gray-600 m-0 my-2 line-clamp-2">{rule.descriptionPreview}</p>}

          {/* Interaction row — only shown for rules with discussion activity */}
          {rule.discussionUrl && (
            <div className="flex items-center gap-4 text-sm text-gray-500 flex-wrap">
              {/* Thumbs up: icon + count animate together */}
              <a
                key={likedAnim.key}
                className={likedAnim.className}
                href={`${rule.discussionUrl}#top`}
                target="_blank"
                rel="noopener noreferrer"
                title="Like this rule on GitHub"
              >
                <FaThumbsUp />
                <span>{rule.thumbsUp}</span>
              </a>

              {/* Thumbs down: no metric emphasis */}
              <a
                href={`${rule.discussionUrl}#top`}
                target="_blank"
                rel="noopener noreferrer"
                title="Dislike this rule on GitHub"
                className="flex items-center gap-1 no-underline text-gray-500 transition-colors cursor-pointer"
              >
                <FaThumbsDown />
                <span>{rule.thumbsDown}</span>
              </a>

              {/* Comments: icon + count + label animate together */}
              <span key={commentedAnim.key} className={commentedAnim.className} title="Comments">
                <FaComment />
                <span>
                  {rule.commentCount} {rule.commentCount === 1 ? "comment" : "comments"}
                </span>
              </span>

              {/* Last commented: icon + label + timestamp animate together */}
              <span key={lastCommentedAnim.key} className={lastCommentedAnim.className}>
                <RiTimeFill />
                <span>
                  Last commented <TimeAgo date={rule.lastCommentAt} />
                </span>
              </span>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
