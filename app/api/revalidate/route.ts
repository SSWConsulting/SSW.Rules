import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { GLOBAL_SETTINGS_TAG } from "@/lib/services/global";
import { HOMEPAGE_TAG } from "@/lib/services/rules/cacheTags";

enum TINA_CONTENT_CHANGE_TYPE {
  Modified = "content.modified",
  Added = "content.added",
}

export async function POST(req: Request) {
  try {
    const secret = req.headers.get("x-revalidate-secret");
    if (secret !== process.env.TINA_WEBHOOK_SECRET) {
      return NextResponse.json({ message: "Invalid secret" }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const eventType = body?.type;
    if (eventType !== TINA_CONTENT_CHANGE_TYPE.Modified && eventType !== TINA_CONTENT_CHANGE_TYPE.Added) {
      return NextResponse.json({ revalidated: false, ignored: true, reason: `Unhandled type: ${eventType}` }, { status: 200 });
    }

    const changedPaths: string[] = Array.isArray(body?.paths) ? body.paths : [];
    if (changedPaths.length === 0) {
      return NextResponse.json({ revalidated: false, reason: "No paths in payload" }, { status: 200 });
    }

    const routesToRevalidate = new Set<string>();
    let shouldRevalidateCategoryTitles = false;
    let shouldRevalidateLatestRules = false;
    let shouldRevalidateRuleCount = false;
    let shouldRevalidateGlobalSettings = false;
    let shouldRevalidateHomepage = false;

    for (const changedPath of changedPaths) {
      if (typeof changedPath !== "string") continue;

      // Example: global/index.json
      if (changedPath.startsWith("global/")) {
        shouldRevalidateGlobalSettings = true;
      }

      // Example: homepage/index.json (quick links and the Help improve quote)
      if (changedPath.startsWith("homepage/")) {
        shouldRevalidateHomepage = true;
      }

      // Example: public/uploads/rules/3-steps-to-a-pbi/rule.mdx => /3-steps-to-a-pbi
      if (changedPath.startsWith("public/uploads/rules/")) {
        const slug = changedPath.replace("public/uploads/rules/", "").replace("/rule.mdx", "").replace(/\/+$/, "");
        if (slug) {
          routesToRevalidate.add(`/${slug}`);
          // Separate route from the page, so it needs purging explicitly or the card
          // keeps a stale title / author list until its 24h revalidate expires
          routesToRevalidate.add(`/${slug}/opengraph-image`);
        }
        // If change type is add then we also need to revalidate the /api/rules route
        if (eventType === TINA_CONTENT_CHANGE_TYPE.Added) {
          // Mark that we need to revalidate latest-rules tag when any rule is added
          shouldRevalidateLatestRules = true;
          shouldRevalidateRuleCount = true;
          routesToRevalidate.add("/api/rules");
        }
      }

      // Example: categories/communication/rules-to-better-email.mdx -> /rules-to-better-email
      if (changedPath.startsWith("categories/")) {
        const rel = changedPath.replace("categories/", "");
        routesToRevalidate.add("/");
        // Card titles come from a cached map, so purging the image path is not enough
        shouldRevalidateCategoryTitles = true;
        // Ignore main/top index files like categories/index.mdx or categories/<top>/index.mdx
        if (!rel.endsWith("/index.mdx") && rel.endsWith(".mdx")) {
          const filename = rel
            .replace(/\.mdx$/, "")
            .split("/")
            .pop();
          if (filename) {
            routesToRevalidate.add(`/${filename}`);
            routesToRevalidate.add(`/${filename}/opengraph-image`);
          }
        }
        // If change type is add then we also need to revalidate the /api/categories route
        if (eventType === TINA_CONTENT_CHANGE_TYPE.Added) {
          routesToRevalidate.add("/api/categories");
        }
      }
    }

    // Revalidate latest-rules tag if any rule was modified or added
    if (shouldRevalidateLatestRules) {
      revalidateTag("latest-rules", { expire: 0 });
    }

    // Revalidate rule-count tag if any rule was added
    if (shouldRevalidateRuleCount) {
      revalidateTag("rule-count", { expire: 0 });
    }

    if (shouldRevalidateCategoryTitles) {
      revalidateTag("category-rule-data", { expire: 0 });
      // The root card carries the site-wide rule total
      revalidatePath("/opengraph-image");
    }

    if (shouldRevalidateGlobalSettings) {
      // The tag is on each page. "max" marks the pages stale: a visitor gets the current page and Next.js
      // renders the new one in the background. With `expire: 0`, the next visitor of each page waits for the
      // render, and gets an error page if that render fails.
      revalidateTag(GLOBAL_SETTINGS_TAG, "max");
    }

    if (shouldRevalidateHomepage) {
      revalidateTag(HOMEPAGE_TAG, { expire: 0 });
    }

    for (const route of routesToRevalidate) {
      revalidatePath(route);
    }

    return NextResponse.json({ revalidated: true, routes: Array.from(routesToRevalidate) });
  } catch (err) {
    console.error("Error during revalidation", err);
    return NextResponse.json({ message: "Error revalidating" }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json({ message: "Method Not Allowed" }, { status: 405 });
}
