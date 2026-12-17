/**
 * The country versions of the home page: the browser-side country guess, the banner's decision, the
 * hreflang set (generated from the registry, so it is reciprocal), and each entry's title and keyword
 * against docs/seo-keyword-map.md. After a build, the built pages are checked too.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formatPrice, pricing, yearlyPriceProof } from "../config/pricing";
import { site } from "../config/site";
import { faqPage, htmlToPlainText } from "../lib/jsonld";
import {
  COUNTRY_CLOSED,
  countryFromTimeZone,
  guessCountry,
  regionFromLanguage,
  suggestedVersion,
  type VersionLink,
} from "./guess";
import {
  DEFAULT_LANDING,
  homePathFor,
  hreflangAlternates,
  LANDINGS,
  landingForPath,
  landingPath,
  versionLinks,
} from "./registry";

const siteRoot = join(import.meta.dirname, "../..");

describe("guessCountry", () => {
  it("reads the UK, the US, Canada and Australia from the time zone or the language", () => {
    expect(guessCountry({ timeZone: "Europe/London", languages: ["en-GB"] })).toBe("GB");
    expect(guessCountry({ languages: ["en-GB", "en"] })).toBe("GB");
    expect(guessCountry({ timeZone: "America/Chicago", languages: ["en-US"] })).toBe("US");
    expect(guessCountry({ timeZone: "Pacific/Honolulu" })).toBe("US");
    expect(guessCountry({ timeZone: "America/Toronto", languages: ["en-CA", "fr-CA"] })).toBe("CA");
    expect(guessCountry({ languages: ["fr-CA"] })).toBe("CA");
    expect(guessCountry({ timeZone: "Australia/Sydney", languages: ["en-AU"] })).toBe("AU");
    expect(guessCountry({ timeZone: "Australia/Perth" })).toBe("AU");
  });

  it("lets a single-country time zone win over the language, and the language break a tie", () => {
    // An en-US browser set up in London: where the computer is, not the default language.
    expect(guessCountry({ timeZone: "Europe/London", languages: ["en-US"] })).toBe("GB");
    expect(guessCountry({ timeZone: "America/Vancouver", languages: ["en-US"] })).toBe("CA");
    // UTC or a zone not in the table says nothing; the first language with a region decides.
    expect(guessCountry({ timeZone: "UTC", languages: ["en-AU", "en-GB"] })).toBe("AU");
    expect(guessCountry({ timeZone: "Etc/GMT", languages: ["en", "en-GB"] })).toBe("GB");
    expect(guessCountry({ timeZone: "Asia/Dubai", languages: ["en-US"] })).toBe("US");
  });

  it("returns nothing when unsure", () => {
    expect(guessCountry({})).toBeUndefined();
    expect(guessCountry({ timeZone: "UTC", languages: ["en"] })).toBeUndefined();
    expect(guessCountry({ timeZone: "Asia/Tokyo", languages: ["ja"] })).toBeUndefined();
    expect(guessCountry({ languages: ["es-419", "zh-Hant"] })).toBeUndefined();
  });

  it("survives garbage", () => {
    for (const input of [
      { timeZone: null, languages: null },
      { timeZone: 42, languages: [1, null, {}, ["en-GB"]] },
      { timeZone: {}, languages: "en-GB" as unknown as string[] },
      { timeZone: "x".repeat(10_000), languages: ["en-" + "G".repeat(500)] },
      { timeZone: "Europe/Atlantis", languages: ["", "-", "--GB", "123-GB", "en--"] },
    ]) {
      expect(guessCountry(input)).toBeUndefined();
    }
  });

  it("parses language regions and zones strictly", () => {
    expect(regionFromLanguage("en_au")).toBe("AU");
    expect(regionFromLanguage("zh-Hant-TW")).toBe("TW");
    expect(regionFromLanguage("en")).toBeUndefined();
    expect(regionFromLanguage("es-419")).toBeUndefined();
    expect(countryFromTimeZone("Europe/Dublin")).toBe("IE");
    expect(countryFromTimeZone("europe/london")).toBeUndefined();
  });

  it("stays a leaf module: the banner script loads it, and it must pull nothing else in", () => {
    const source = readFileSync(join(import.meta.dirname, "guess.ts"), "utf8");
    expect(source).not.toMatch(/^\s*import\s/m);
    expect(source).not.toMatch(/fetch\s*\(|XMLHttpRequest|sendBeacon|localStorage|posthog/i);
  });
});

describe("suggestedVersion", () => {
  const versions: VersionLink[] = [
    { code: "US", path: "/", label: "US" },
    { code: "GB", path: "/uk/", label: "UK" },
  ];
  const decide = (current: string, guess: string | undefined, stored: unknown = null) =>
    suggestedVersion({ current, versions, guess, stored })?.path;

  it("offers the guessed country's version when it is not this page", () => {
    expect(decide("US", "GB")).toBe("/uk/");
    expect(decide("GB", "US")).toBe("/");
  });

  it("shows nothing on the guessed country's own page, or when the guess has no version", () => {
    expect(decide("GB", "GB")).toBeUndefined();
    expect(decide("US", "US")).toBeUndefined();
    expect(decide("US", "DE")).toBeUndefined();
    expect(decide("GB", "IE")).toBeUndefined();
    expect(decide("US", undefined)).toBeUndefined();
  });

  it("lets a remembered choice beat the guess, and a closed suggestion stay closed", () => {
    expect(decide("US", "US", "GB")).toBe("/uk/");
    expect(decide("US", "GB", "US")).toBeUndefined();
    expect(decide("GB", "GB", "US")).toBe("/");
    expect(decide("US", "GB", COUNTRY_CLOSED)).toBeUndefined();
    expect(decide("GB", "US", COUNTRY_CLOSED)).toBeUndefined();
  });

  it("ignores a stored value that is not a version", () => {
    expect(decide("US", "GB", "FR")).toBe("/uk/");
    expect(decide("US", "GB", "")).toBe("/uk/");
    expect(decide("US", undefined, "{}")).toBeUndefined();
  });
});

describe("the registry", () => {
  it("has one entry per code, slug and hreflang, with the default at /", () => {
    expect(landingPath(DEFAULT_LANDING)).toBe("/");
    expect(LANDINGS[0]).toBe(DEFAULT_LANDING);
    for (const key of ["code", "slug", "hreflang"] as const) {
      const values = LANDINGS.map((e) => e[key]);
      expect(new Set(values).size, key).toBe(values.length);
    }
    for (const e of LANDINGS) {
      if (e !== DEFAULT_LANDING) expect(e.slug).toMatch(/^[a-z]{2}$/);
      expect(e.hreflang).toMatch(/^en-[A-Z]{2}$/);
    }
  });

  it("builds the hreflang set from the registry: every version plus x-default, absolute", () => {
    const set = hreflangAlternates();
    expect(set.map((a) => a.hreflang)).toEqual([...LANDINGS.map((e) => e.hreflang), "x-default"]);
    for (const e of LANDINGS)
      expect(set).toContainEqual({ hreflang: e.hreflang, href: `${site.url}${landingPath(e)}` });
    expect(set.at(-1)).toEqual({ hreflang: "x-default", href: `${site.url}/` });
    expect(versionLinks().map((v) => v.path)).toEqual(LANDINGS.map(landingPath));
  });

  it("states the yearly price the same way on every country page", () => {
    const price = yearlyPriceProof();
    expect(price.value).toBe(formatPrice(pricing.yearly));
    expect(price.value.startsWith("US")).toBe(false);
    expect(price.label).toContain("in US dollars");
    for (const e of LANDINGS) {
      expect(e.proof, e.code).toContainEqual(price);
      expect(
        e.proof.some((p) => p.value.startsWith("US$")),
        e.code,
      ).toBe(false);
    }
  });

  it("gives every country version a /planning/ page with the same slug", () => {
    for (const e of LANDINGS.filter((x) => x !== DEFAULT_LANDING))
      expect(existsSync(join(siteRoot, "src/content/countries", `${e.slug}.mdx`)), e.slug).toBe(
        true,
      );
  });

  it("keeps titles within 60 characters and descriptions between 120 and 160", () => {
    for (const e of LANDINGS) {
      const title = e.seo.fullTitle ? e.seo.title : `${e.seo.title} · ${site.name}`;
      expect(title.length, title).toBeLessThanOrEqual(60);
      expect(e.seo.description.length, e.code).toBeGreaterThanOrEqual(120);
      expect(e.seo.description.length, e.code).toBeLessThanOrEqual(160);
    }
    const descriptions = LANDINGS.map((e) => e.seo.description);
    expect(new Set(descriptions).size).toBe(descriptions.length);
  });

  it("keeps /uk/ a retirement planner, with a real pension link and plain FAQ answers", () => {
    const uk = LANDINGS.find((e) => e.code === "GB");
    expect(uk).toBeDefined();
    if (!uk) return;
    expect(uk.seo.primaryKeyword).toBe("uk retirement planner");
    expect(uk.seo.description.length).toBeGreaterThanOrEqual(150);
    expect(uk.seo.description.length).toBeLessThanOrEqual(160);
    expect(uk.hero.eyebrow).toBe("UK retirement planner");
    expect(uk.hero.title.join("")).toBe("Know when you can retire, and how much you can spend.");
    expect(uk.hero.lede).toContain(
      '<a href="/tools/uk-pension-drawdown-calculator/">pension drawdown calculator</a>',
    );
    expect(uk.hero.lede).not.toContain("£");
    expect(uk.calculatorSection?.title).toBe("UK pension calculator");
    expect(uk.calculatorSection?.body).toContain("£");
    expect(uk.faq?.items.length).toBeGreaterThan(0);

    const answers = faqPage(uk.faq!.items).mainEntity as {
      acceptedAnswer: { text: string };
    }[];
    expect(answers).toHaveLength(uk.faq!.items.length);
    for (const [i, item] of uk.faq!.items.entries()) {
      const text = answers[i]!.acceptedAnswer.text;
      expect(text).toBe(htmlToPlainText(item.a));
      expect(text).not.toMatch(/<[^>]+>/);
      expect(text).not.toContain("$12");
      expect(text).not.toContain("$96");
    }
    const price = answers.map((a) => a.acceptedAnswer.text).join(" ");
    expect(price).toContain(`${formatPrice(pricing.monthly)} a month`);
    expect(price).toContain(`${formatPrice(pricing.yearly)} a year`);
    expect(price).toContain("no card");
    expect(price).toContain("AGPL-3.0");

    const template = readFileSync(
      join(siteRoot, "src/components/landing/LandingPage.astro"),
      "utf8",
    );
    expect(template).toContain('class="lede" set:html={withExternalRel(entry.hero.lede)}');
    expect(template).toContain("set:html={withExternalRel(entry.calculatorSection.body)}");
  });

  it("gives each version a primary keyword in the keyword map that no other URL owns", () => {
    const map = readFileSync(join(siteRoot, "../../docs/seo-keyword-map.md"), "utf8");
    const rows = map
      .split("\n")
      .filter((l) => /^\| \/\S*\s*\|/.test(l))
      .map((l) => l.split("|").map((c) => c.trim()))
      .map(([, url, primary, secondary]) => ({
        url: url!,
        keywords: [primary!, ...secondary!.split(";").map((s) => s.trim())].filter(
          (k) => k && k !== "—",
        ),
        primary: primary!,
      }));
    for (const e of LANDINGS) {
      const path = landingPath(e);
      const row = rows.find((r) => r.url === path);
      expect(row, `${path} is in docs/seo-keyword-map.md`).toBeDefined();
      expect(row!.primary).toBe(e.seo.primaryKeyword);
      const others = rows.filter(
        (r) => r.url !== path && r.keywords.includes(e.seo.primaryKeyword),
      );
      expect(
        others.map((r) => r.url),
        e.seo.primaryKeyword,
      ).toEqual([]);
    }
  });
});

const dist = join(siteRoot, "dist");
const built = LANDINGS.every((e) => existsSync(join(dist, landingPath(e), "index.html")));

describe.skipIf(!built)("the built country versions", () => {
  const html = (e: (typeof LANDINGS)[number]) =>
    readFileSync(join(dist, landingPath(e), "index.html"), "utf8");

  it("are self-canonical, carry the same reciprocal hreflang set, and have one h1", () => {
    const expected = hreflangAlternates()
      .map((a) => `${a.hreflang} ${a.href}`)
      .sort();
    for (const e of LANDINGS) {
      const page = html(e);
      expect(page).toContain(`<link rel="canonical" href="${site.url}${landingPath(e)}">`);
      const links = [...page.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)]
        .map((m) => `${m[1]} ${m[2]}`)
        .sort();
      expect(links, e.code).toEqual(expected);
      expect(page.match(/<h1[\s>]/g)?.length, e.code).toBe(1);
      // The banner is sent hidden and empty to everyone; the script fills it in.
      expect(page).toMatch(/<aside[^>]*data-country-banner[^>]*hidden/);
    }
  });

  it("opens the personal estimate in the landing page’s country without carrying figures", () => {
    for (const entry of LANDINGS) {
      const page = html(entry);
      expect(page).toContain(`href="${site.appUrl}/try?country=${entry.code}"`);
      expect(page).toContain("Try with my numbers");
      expect(page).toContain("No account needed for an estimate.");
    }
  });

  it("renders the UK hero link as an anchor and keeps FAQPage answers plain", () => {
    const uk = LANDINGS.find((e) => e.code === "GB");
    if (!uk?.faq) return;
    const page = html(uk);
    const ledeAt = page.indexOf('class="lede"');
    const lede = page.slice(ledeAt, page.indexOf("</p>", ledeAt));
    expect(lede).toContain('href="/tools/uk-pension-drawdown-calculator/"');
    expect(lede).toContain(">pension drawdown calculator</a>");
    expect(lede).not.toContain("&lt;");
    expect(page).not.toContain("&lt;a");
    expect(page).toContain('id="pension-calculator"');
    expect(page).toContain(">UK pension calculator</h2>");

    const texts: string[] = [];
    for (const block of page.matchAll(
      /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g,
    )) {
      const data = JSON.parse(block[1]!) as {
        "@type"?: string;
        mainEntity?: { acceptedAnswer: { text: string } }[];
      };
      if (data["@type"] !== "FAQPage" || !data.mainEntity) continue;
      for (const q of data.mainEntity) texts.push(q.acceptedAnswer.text);
    }
    expect(texts).toEqual(uk.faq.items.map((item) => htmlToPlainText(item.a)));
  });

  it("leave US terms off the UK page", () => {
    const uk = LANDINGS.find((e) => e.code === "GB");
    if (!uk) return;
    const main = html(uk).split("<main")[1]!.split("</main>")[0]!;
    const text = main
      .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, "")
      .replace(/<[^>]+>/g, " ");
    for (const term of ["401(k)", "IRA", "Roth", "Social Security", "IRS"])
      expect(text, term).not.toContain(term);
    expect(text).toContain("£");
  });

  it("leave US and UK terms off the Australian page", () => {
    const au = LANDINGS.find((e) => e.code === "AU");
    if (!au) return;
    const main = html(au).split("<main")[1]!.split("</main>")[0]!;
    const text = main
      .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, "")
      .replace(/<[^>]+>/g, " ");
    for (const term of [
      "401(k)",
      "IRA",
      "Roth",
      "Social Security",
      "IRS",
      "ISA",
      "SIPP",
      "State Pension",
      "HMRC",
      "£",
    ])
      expect(text, term).not.toContain(term);
    expect(text).toContain("A$");
  });

  it("keep the hreflang set off every other page", () => {
    for (const path of [
      "pricing/index.html",
      "planning/uk/index.html",
      "tools/uk-fire-calculator/index.html",
    ]) {
      // The alternate links in <head> are the set; the footer's country links (on every page) also
      // carry an hreflang attribute, which is not part of it.
      expect(readFileSync(join(dist, path), "utf8"), path).not.toMatch(
        /<link[^>]*rel="alternate"[^>]*hreflang=/,
      );
    }
  });
});

describe("the logo's destination and the footer's country links", () => {
  it("sends the logo of a country version to that version, and of any other page to the default", () => {
    for (const e of LANDINGS) expect(homePathFor(landingPath(e)), e.code).toBe(landingPath(e));
    expect(homePathFor("/uk")).toBe("/uk/");
    for (const path of ["/pricing/", "/tools/", "/planning/uk/", "/uk/extra/", "/blog/"])
      expect(homePathFor(path), path).toBe("/");
    expect(landingForPath("/planning/uk/")).toBeUndefined();
  });

  const others = ["pricing", "tools", "planning/uk", "tools/fire-calculator"]
    .map((p) => join(dist, p, "index.html"))
    .filter((f) => existsSync(f));

  it.skipIf(!built || others.length === 0)(
    "lists every country version in every page's footer",
    () => {
      const pages = [
        ...LANDINGS.map((e) => ({
          path: landingPath(e),
          page: readFileSync(join(dist, landingPath(e), "index.html"), "utf8"),
        })),
        ...others.map((f) => ({ path: null, page: readFileSync(f, "utf8") })),
      ];
      for (const { path, page } of pages) {
        const footer = page.split("<footer")[1]!.split("</footer>")[0]!;
        for (const e of LANDINGS) {
          const link = new RegExp(
            `<a[^>]*href="${landingPath(e)}"[^>]*data-country-choice="${e.code}"[^>]*>`,
          ).exec(footer)?.[0];
          expect(link, `${path ?? "other"} ${e.code}`).toBeDefined();
          // Only the version you are on is marked current; other pages mark none.
          expect(link!.includes('aria-current="page"'), `${path ?? "other"} ${e.code}`).toBe(
            path === landingPath(e),
          );
        }
        const home = path ?? "/";
        expect(page).toMatch(new RegExp(`<a[^>]*href="${home}"[^>]*class="brand"`));
        expect(footer).toMatch(new RegExp(`<a[^>]*href="${home}"[^>]*class="footer-logo"`));
      }
    },
  );
});
