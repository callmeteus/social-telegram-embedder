import { afterEach, describe, expect, it } from "vitest";
import { isHistoryPage, pressElement, pressElementWithoutPostNavigation } from "../src/platforms/x/content/history/HistoryReview";

function visitPath(pathname: string): void {
    window.history.replaceState(null, "", pathname);
}

afterEach(() => {
    visitPath("/");
});

describe("pressElement", () => {
    it("delivers the full press sequence to the button so X can activate it", () => {
        document.body.innerHTML = `
            <div id="post"><span><button id="bookmark" type="button">bookmark</button></span></div>`;

        const seen: string[] = [];
        const post = document.getElementById("post")!;

        for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
            post.addEventListener(type, () => seen.push(type));
        }

        let clicks = 0;
        document.getElementById("bookmark")!.addEventListener("click", () => {
            clicks += 1;
        });

        pressElement(document.getElementById("bookmark") as HTMLElement);

        expect(clicks).toBe(1);
        expect(seen).toEqual(["click"]);
    });
});

describe("pressElementWithoutPostNavigation", () => {
    it("clicks the button without the container seeing a navigable data-href, then restores it", () => {
        document.body.innerHTML = `
            <div id="post" data-href="/someone/status/123"><button id="bookmark" type="button">bookmark</button></div>`;

        const post = document.getElementById("post")!;
        let navigated = false;
        let clicks = 0;

        for (const type of ["pointerdown", "pointerup", "click"]) {
            post.addEventListener(type, () => {
                if (post.getAttribute("data-href")) {
                    navigated = true;
                }
            });
        }
        document.getElementById("bookmark")!.addEventListener("click", () => {
            clicks += 1;
        });

        pressElementWithoutPostNavigation(post, document.getElementById("bookmark") as HTMLElement);

        expect(clicks).toBe(1);
        expect(navigated).toBe(false);
        expect(post.getAttribute("data-href")).toBe("/someone/status/123");
    });
});

describe("isHistoryPage", () => {
    it("accepts the history route, with or without a trailing slash", () => {
        visitPath("/i/history");
        expect(isHistoryPage()).toBe(true);

        visitPath("/i/history/");
        expect(isHistoryPage()).toBe(true);
    });

    it("rejects every other timeline, so the launcher stays out of them", () => {
        visitPath("/home");
        expect(isHistoryPage()).toBe(false);

        visitPath("/");
        expect(isHistoryPage()).toBe(false);

        visitPath("/explore");
        expect(isHistoryPage()).toBe(false);

        visitPath("/i/bookmarks");
        expect(isHistoryPage()).toBe(false);

        visitPath("/i/history/extra");
        expect(isHistoryPage()).toBe(false);
    });
});
