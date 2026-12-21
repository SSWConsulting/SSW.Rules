import { render } from "@testing-library/react";
import { BoxEmbed } from "@/components/embeds/boxEmbed";

jest.mock("tinacms/dist/rich-text", () => ({
  TinaMarkdown: () => <p>body</p>,
}));

// boxEmbed and the markdown mapping import each other; stubbing this edge keeps the
// cycle from biting in jest, the same cycle the lazy getter in boxEmbed works around
jest.mock("@/components/tina-markdown/markdown-component-mapping", () => ({
  __esModule: true,
  default: {},
  getGreyboxMarkdownComponents: () => ({}),
}));

const body = { type: "root", children: [{ type: "p", children: [{ text: "body" }] }] };

describe("BoxEmbed captions", () => {
  it("wraps the box and its caption in one figure, so the caption belongs to the box", () => {
    const { container } = render(<BoxEmbed style="greybox" body={body} figurePrefix="bad" figure="A caption" />);

    const figure = container.querySelector("figure");
    expect(figure).toBeInTheDocument();
    expect(figure?.querySelector("figcaption")).toHaveTextContent("A caption");
  });

  it("keeps the outer margin on the figure, not on the box, so the two margins cannot collapse together", () => {
    const { container } = render(<BoxEmbed style="greybox" body={body} figurePrefix="none" figure="A caption" />);

    const figure = container.querySelector("figure");
    expect(figure).toHaveClass("my-4");
    // The box itself must not carry a bottom margin - that is what used to swallow
    // the caption's margin-top and push the caption a full paragraph-gap away (#2897)
    expect(figure?.firstElementChild).not.toHaveClass("my-4");
  });

  it("still spaces a box that has no caption", () => {
    const { container } = render(<BoxEmbed style="greybox" body={body} figurePrefix="none" figure="" />);

    expect(container.querySelector("figcaption")).not.toBeInTheDocument();
    expect(container.querySelector("figure")).toHaveClass("my-4");
  });

  it.each(["greybox", "info", "tips", "yakshaver"])("applies to the %s box", (style) => {
    const { container } = render(<BoxEmbed style={style} body={body} figurePrefix="good" figure="A caption" />);

    expect(container.querySelector("figure > figcaption")).toHaveTextContent("A caption");
  });
});

describe("BoxEmbed body spacing", () => {
  it("drops the bottom margin of a trailing code block, so the box keeps its own padding", () => {
    const { container } = render(<BoxEmbed style="greybox" body={body} figurePrefix="none" figure="" />);

    // Without this the box's 16px of padding and the code block's own 16px stack up,
    // leaving a box that ends in code looking bottom-heavy against its 16px top (#2899)
    const bodyWrapper = container.querySelector("figure > div > div > div");
    expect(bodyWrapper?.className).toContain("[&_.code-block:last-child]:mb-0");
  });
});
