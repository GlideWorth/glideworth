import { describe, expect, it } from "vitest";
import { faqPage, htmlToPlainText } from "./jsonld";

describe("htmlToPlainText", () => {
  it("matches the visible text of a simple answer", () => {
    const html =
      '<p>See the <a href="/tools/uk-pension-drawdown-calculator/">pension drawdown calculator</a> for &amp; more.</p>';
    expect(htmlToPlainText(html)).toBe("See the pension drawdown calculator for & more.");
  });

  it("decodes a numeric entity and drops a list's tags", () => {
    expect(htmlToPlainText("<ul><li>One</li><li>Two&#160;pounds</li></ul>")).toBe("One Two pounds");
  });
});

describe("faqPage", () => {
  it("stores the plain answer, not the HTML", () => {
    const items = [
      {
        q: "Is there a link?",
        a: '<p>Try the <a href="/tools/uk-pension-drawdown-calculator/">pension drawdown calculator</a>.</p>',
      },
    ];
    const page = faqPage(items);
    const text = (page.mainEntity as { acceptedAnswer: { text: string } }[])[0]!.acceptedAnswer
      .text;
    expect(text).toBe("Try the pension drawdown calculator.");
    expect(text).not.toContain("<");
  });
});
