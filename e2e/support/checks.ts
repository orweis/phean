import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/**
 * Nothing reaches past either edge of the viewport. The root clips horizontal overflow, so a
 * page can look fine while content is cut off: this looks for the content itself, outside any
 * scrolling or clipping ancestor, and for anything that still widens the document, such as an
 * absolutely positioned element escaping a scroller that is not its containing block.
 */
export async function expectNothingCutOff(page: Page) {
  const report = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const contained = (element: Element) => {
      for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
        if (getComputedStyle(parent).overflowX !== "visible") return true;
      }
      return false;
    };
    const offenders = [...document.body.querySelectorAll("*")]
      .filter((element) => {
        // A closed <details> (a menu or popover panel) never renders its content, but Chromium can
        // still report the box it had at an earlier viewport width; nothing there is on screen.
        if (element.closest("details:not([open]) > :not(summary)")) return false;
        const box = element.getBoundingClientRect();
        return box.width > 0 && (box.right > width + 1 || box.left < -1) && !contained(element);
      })
      .slice(0, 5)
      .map((element) => `${element.tagName.toLowerCase()}.${[...element.classList].slice(0, 4).join(".")}: ${element.textContent?.trim().slice(0, 40)}`);
    return { offenders, documentWidth: document.documentElement.scrollWidth, width };
  });
  expect(report.offenders, "elements past the edge of the viewport").toEqual([]);
  expect(report.documentWidth, "document width").toBeLessThanOrEqual(report.width);
}

/** On every timetable, the Now chip sits clear of each visible date label on the axis. */
export async function expectNowClearOfDates(page: Page) {
  const clashes = await page.evaluate(() =>
    [...document.querySelectorAll("[data-now] > span, [data-axis-now] > span")].flatMap((chip) => {
      const now = chip.getBoundingClientRect();
      const timetable = chip.closest(".group\\/tt");
      return [...(timetable?.querySelectorAll("[data-tick]") ?? [])]
        .map((tick) => ({ text: tick.textContent, box: tick.getBoundingClientRect() }))
        .filter(({ box }) => box.width > 0 && box.left < now.right && box.right > now.left && box.top < now.bottom && box.bottom > now.top)
        .map(({ text }) => text);
    }),
  );
  expect(clashes, "date labels under the Now chip").toEqual([]);
}

/**
 * Waits until whatever is fading or sliding in has arrived. Loops, and animations tied to a scroll
 * or paused, have no end to wait for. Nor has the homepage's hero, which plays on by itself: it is held,
 * as "Pause motion" holds it, once its question is up.
 */
async function settled(page: Page) {
  await page.waitForFunction(() => {
    const hero = document.querySelector(".hero-works");
    if (!hero || hero.hasAttribute("data-away") || matchMedia("(prefers-reduced-motion: reduce)").matches) return true;
    if (hero.hasAttribute("data-rest")) document.documentElement.toggleAttribute("data-paused", true);
    return hero.hasAttribute("data-rest");
  });
  await page.waitForFunction(() =>
    document.getAnimations().every((animation) => animation.playState !== "running" || !(animation.timeline instanceof DocumentTimeline) || animation.effect?.getComputedTiming().endTime === Infinity),
  );
}

/**
 * WCAG 2.1 A and AA violations axe can detect, reduced to what a failure message needs. It looks at
 * the page at rest: text halfway through a fade has a contrast nobody is left reading.
 */
export async function expectAccessible(page: Page) {
  await settled(page);
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const summary = violations.map(({ id, help, nodes }) => ({
    rule: id,
    help,
    targets: nodes.slice(0, 3).map((node) => node.target.join(" ")),
  }));
  expect(summary, "axe violations").toEqual([]);
}
