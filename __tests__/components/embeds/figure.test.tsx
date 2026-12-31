import { render, screen } from "@testing-library/react";
import { Figure } from "@/components/embeds/figure";

describe("Figure caption links", () => {
  it("marks a TikTok link for the TikTok icon", () => {
    render(<Figure text="See [the video](https://vt.tiktok.com/abc123/)" />);
    expect(screen.getByRole("link")).toHaveAttribute("data-link-icon", "tiktok");
  });

  it("does not mark a link that only mentions tiktok.com", () => {
    render(<Figure text="See [the video](https://example.org/?url=tiktok.com)" />);
    expect(screen.getByRole("link")).not.toHaveAttribute("data-link-icon");
  });
});
