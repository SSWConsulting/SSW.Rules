import React from "react";
import { Components } from "tinacms/dist/rich-text";

import { embedComponents } from "@/components/embeds";
import { getTypographyComponents } from "@/components/typography-components";

export function renderTextWithHighlight(content: string): React.ReactNode {
  if (typeof content !== "string") return content;

  // Match patterns like ==yellow:Something== or ==Something==
  const parts = content.split(/(==[^=]+==)/g);

  return parts.map((part, index) => {
    const match = part.match(/^==([^=]+)==$/);
    if (!match) return <span key={index}>{part}</span>;

    const inner = match[1].trim();
    const [maybeColor, ...rest] = inner.split(":");
    const text = rest.length > 0 ? rest.join(":").trim() : maybeColor;
    const color = rest.length > 0 ? maybeColor.toLowerCase() : "yellow";

    const colorClasses: Record<string, string> = {
      yellow: "bg-yellow-200",
      red: "bg-ssw-red text-white",
    };

    const bgClass = colorClasses[color] || colorClasses["yellow"];

    return (
      <mark key={index} className={`${bgClass} px-1 py-0.5 rounded-xs`}>
        {text}
      </mark>
    );
  });
}

// Helper to extract text from TinaCMS content structure and check for highlights
function getTextFromContent(props: any): string | null {
  const content = props?.children?.props?.content;

  if (Array.isArray(content)) {
    const fullText = content.map((node: any) => (typeof node.text === "string" ? node.text : "")).join("");

    if (fullText.includes("==")) {
      return fullText;
    }
  }

  return null;
}

// Text without letters or numbers (a space, or an emoji before the bold) doesn't count against it
const isAllBold = (nodes: any[]): boolean =>
  nodes.every((node) =>
    Array.isArray(node.children) ? isAllBold(node.children) : node.bold || (typeof node.text === "string" && !/[\p{L}\p{N}]/u.test(node.text))
  );

// A caption is a paragraph that is entirely bold, or that starts with "Figure:" (optionally after an emoji such as ✅ or ❌).
// This reads the content rather than the DOM, because inline code and links split one bold caption into several elements.
export function isCaption(props: any): boolean {
  const content = props?.children?.props?.content;
  if (!Array.isArray(content) || content.length === 0) return false;

  const text = content.map((node: any) => (typeof node.text === "string" ? node.text : "")).join("");
  if (!/[\p{L}\p{N}]/u.test(text) && !content.some((node: any) => node.children)) return false;

  return /^[^\p{L}\p{N}]*Figure\s*:/iu.test(text) || isAllBold(content);
}

// Helper to create a component that processes highlights
type TagOrComponent = React.ElementType;

export const withHighlightProcessing = (TagOrComp: TagOrComponent) => (props: any) => {
  const textWithHighlight = getTextFromContent(props);
  const children = textWithHighlight ? renderTextWithHighlight(textWithHighlight) : props.children;

  const Comp: any = TagOrComp;
  return <Comp {...props}>{children}</Comp>;
};

const Paragraph = withHighlightProcessing("p");

export const getMarkdownComponentMapping = (enableAnchors = false): Components<any> => {
  const typography = getTypographyComponents(enableAnchors);

  return {
    ...embedComponents,
    ...typography,

    p: (props: any) => <Paragraph {...props} className={isCaption(props) ? "caption" : undefined} />,
    li: withHighlightProcessing("li"),

    h1: withHighlightProcessing("h1"),
    h2: withHighlightProcessing(typography.h2),
    h3: withHighlightProcessing(typography.h3),
    h4: withHighlightProcessing(typography.h4),
    h5: withHighlightProcessing("h5"),
    h6: withHighlightProcessing("h6"),

    html_inline: ({ value }: { value: string }) => {
      if (typeof value !== "string") return <></>;
      const trimmed = value.trim();
      if (!trimmed.startsWith("<svg")) return <></>;

      const lower = trimmed.toLowerCase();
      // Reject scripts, foreignObject (embeds arbitrary HTML), and event handler attributes
      if (
        lower.includes("<script") ||
        lower.includes("<foreignobject") ||
        /\bon\w+\s*=/.test(lower) ||
        /\bhref\s*=\s*["']?\s*javascript:/i.test(trimmed)
      ) {
        return <></>;
      }
      // Reject trailing content after the closing </svg>
      const svgCloseIndex = trimmed.lastIndexOf("</svg>");
      if (svgCloseIndex === -1 || trimmed.slice(svgCloseIndex + 6).trim() !== "") {
        return <></>;
      }

      return <span dangerouslySetInnerHTML={{ __html: trimmed }} />;
    },

    // th/td are deliberately NOT overridden - Tina's defaults carry the per-column
    // `align` from the markdown separator row, which an override would drop.
    table: (props: any) => (
      <div className="mb-4 overflow-hidden rounded-lg border border-border">
        {/* Focusable so keyboard users can scroll clipped columns; the ring is inset because the wrapper's overflow-hidden clips an outer one */}
        <div
          role="region"
          aria-label="Scrollable table"
          tabIndex={0}
          className="relative w-full overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <table {...props} />
        </div>
      </div>
    ),

    blockquote: (props: any) => {
      const textWithHighlight = getTextFromContent(props);
      if (textWithHighlight) {
        return <blockquote className="border-l-2 border-gray-900 my-4 pl-4 italic text-gray-600">{renderTextWithHighlight(textWithHighlight)}</blockquote>;
      }
      return <blockquote className="border-l-2 border-gray-900 my-4 pl-4 italic text-gray-600" {...props} />;
    },
  };
};

// Default export without anchors for backwards compatibility
export const MarkdownComponentMapping: Components<any> = getMarkdownComponentMapping(false);

export default MarkdownComponentMapping;
