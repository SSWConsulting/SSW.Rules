import { getLinkIcon, isExternalLink, isExternalSSWSite } from "@/lib/linkUtils";

describe("isExternalSSWSite", () => {
  it("handles handles main site links", () => {
    expect(isExternalSSWSite("https://www.ssw.com.au/")).toBe(true);
    expect(isExternalSSWSite("https://ssw.com.au/")).toBe(true);
    expect(isExternalSSWSite("https://ssw.com.au")).toBe(true);
    expect(isExternalSSWSite("https://www.ssw.com.au")).toBe(true);
    expect(isExternalSSWSite("https://www.ssw.com.au/people")).toBe(true);
    expect(isExternalSSWSite("https://www.ssw.com.au/archive")).toBe(true);
    expect(isExternalSSWSite("https://www.ssw.com.au/rules")).toBe(false);
  });
});

describe("isExternalLink", () => {
  it("handles external links", () => {
    expect(isExternalLink("https://www.google.com")).toBe(true);
    expect(isExternalLink("https://ssw.com.au")).toBe(true);
    expect(isExternalLink("https://www.ssw.com.au/rules")).toBe(false);
    expect(isExternalLink("https://www.ssw.com.au/people")).toBe(true);
    expect(isExternalLink("/internal-link")).toBe(true);
  });
});

describe("getLinkIcon", () => {
  it.each([
    "https://tiktok.com",
    "https://www.tiktok.com/@ssw_tv",
    "https://vm.tiktok.com/abc123/",
    "https://vt.tiktok.com/abc123/",
    "https://newsroom.tiktok.com/en-us/how-tiktok-recommends-videos-for-you",
    "http://www.tiktok.com",
    "//www.tiktok.com",
    "https://WWW.TikTok.com/@ssw_tv",
  ])("gives %s the TikTok icon", (href) => {
    expect(getLinkIcon(href)).toBe("tiktok");
  });

  it.each([
    "https://example.org/?url=tiktok.com",
    "https://example.org/?url=https://www.tiktok.com/@ssw_tv",
    "https://example.org/www.tiktok.com/",
    "https://tiktok.com.example.org",
    "https://nottiktok.com",
    "https://tiktok.com@example.org",
    "/rules/tiktok.com",
    "mailto:someone@tiktok.com",
    "https://",
    "",
    undefined,
  ])("gives %s no brand icon", (href) => {
    expect(getLinkIcon(href)).toBeUndefined();
  });
});
