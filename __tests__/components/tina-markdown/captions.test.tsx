import { render } from "@testing-library/react";
import React from "react";
import { MarkdownComponentMapping } from "@/components/tina-markdown/markdown-component-mapping";

jest.mock("tinacms/dist/rich-text/prism", () => ({
  Prism: ({ value }: { value: string }) => <pre className="prism-code">{value}</pre>,
}));

jest.mock("@/lib/prism-grammars", () => ({}));

jest.mock("@/components/embeds", () => ({ embedComponents: {} }));

jest.mock("@/components/mermaid/MermaidElement", () => ({
  __esModule: true,
  default: ({ value }: { value: string }) => <div>{value}</div>,
}));

const text = (value: string, marks = {}) => ({ type: "text", text: value, ...marks });
const bold = (value: string, marks = {}) => text(value, { bold: true, ...marks });

// Tina passes a paragraph its content as <TinaMarkdown content={...} />
const TinaContent = ({ content }: { content: any[] }) => <>{content.map((node) => node.text).join("")}</>;

const renderParagraph = (content: any[]) => {
  const Paragraph = MarkdownComponentMapping.p as React.ComponentType<any>;
  const { container } = render(
    <Paragraph>
      <TinaContent content={content} />
    </Paragraph>
  );
  return container.querySelector("p");
};

describe("caption paragraphs", () => {
  it.each([
    ["plain bold", [bold("Figure: A caption")]],
    ["emoji inside the bold", [bold("✅ Figure: Good example")]],
    ["emoji before the bold", [text("❌ "), bold("Figure: Bad example")]],
    ["inline code", [bold("Figure: The example migrated to "), bold("appsettings.json", { code: true })]],
    ["a link", [bold("Figure: See "), { type: "a", url: "https://example.com", children: [bold("the docs")] }]],
    ["not bold", [text("Figure: A plain caption")]],
    ["emoji before bold without Figure", [text("✅ "), bold("Good example")]],
    ["bold without Figure", [bold("✅ Good example - uses "), bold("using", { code: true })]],
  ])("marks a caption: %s", (_name, children) => {
    expect(renderParagraph(children)).toHaveClass("caption");
  });

  it.each([
    ["only an emoji", [text("✅")]],
    ["normal text", [text("Then run the app")]],
    ["text that only starts bold", [bold("Tip:"), text(" run it twice")]],
    ["text that mentions a figure later", [text("As shown in Figure: 1")]],
  ])("leaves a paragraph alone: %s", (_name, children) => {
    expect(renderParagraph(children)).not.toHaveClass("caption");
  });
});
