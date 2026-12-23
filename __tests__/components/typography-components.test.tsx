import { render } from "@testing-library/react";
import { getTypographyComponents } from "@/components/typography-components";

jest.mock("tinacms/dist/rich-text/prism", () => ({
  Prism: ({ value }: { value: string }) => <pre className="prism-code">{value}</pre>,
}));

jest.mock("@/lib/prism-grammars", () => ({}));

jest.mock("@/components/mermaid/MermaidElement", () => ({
  __esModule: true,
  default: ({ value }: { value: string }) => <div data-testid="mermaid">{value}</div>,
}));

const components = getTypographyComponents();

const renderCodeBlock = (props: { lang?: string; value: string }) => {
  const CodeBlock = components.code_block as (p: unknown) => JSX.Element;
  return render(CodeBlock(props));
};

describe("code_block spacing", () => {
  it("marks the wrapper so it can carry the gap below a code block", () => {
    const { container } = renderCodeBlock({ lang: "bash", value: "echo hi" });

    // Without this class the wrapper owes no bottom margin, and the paragraph after a
    // code block sits flush against it - the rule body's rhythm is bottom-margin only (#2899)
    expect(container.firstElementChild).toHaveClass("code-block");
  });

  it("keeps the padding the code itself needs", () => {
    const { container } = renderCodeBlock({ lang: "bash", value: "echo hi" });

    expect(container.firstElementChild).toHaveClass("[&_.prism-code]:p-4");
  });

  it("still renders mermaid diagrams through the mermaid element", () => {
    const { getByTestId, container } = renderCodeBlock({ lang: "mermaid", value: "graph TD; A-->B;" });

    expect(getByTestId("mermaid")).toHaveTextContent("graph TD; A-->B;");
    // The mermaid branch returns before the wrapper, so it must not pick up the class
    expect(container.querySelector(".code-block")).not.toBeInTheDocument();
  });
});
