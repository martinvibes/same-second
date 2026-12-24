import { useEffect, useLayoutEffect, useRef } from "react";
import { useLocation } from "wouter";

// Noted before the router hears about it, so a page can tell going back from going on.
let wentBack = false;
if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => (wentBack = true), true);
  window.addEventListener("pushState", () => (wentBack = false), true); // sent by the router
}

// Changing page here doesn't reload anything, so do what a browser would: start at the top and
// move the screen reader to the new page. Going back keeps the place the browser remembered.
export function useArrival() {
  const [path] = useLocation();
  const last = useRef(path);

  useLayoutEffect(() => {
    if (last.current === path) return;
    last.current = path;
    if (!wentBack) window.scrollTo(0, 0);
    focusHeading();
  }, [path]);
}

function focusHeading() {
  const heading = document.querySelector("h1");
  heading?.setAttribute("tabindex", "-1");
  heading?.focus({ preventScroll: true });
}

// The same for a room, where the screen changes and the address doesn't. A screen that has put the
// cursor in one of its own boxes keeps it there.
export function useScreen(name: string) {
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    if (!document.querySelector("main")?.contains(document.activeElement)) focusHeading();
  }, [name]);
}

/** For a button that goes away once it has worked. If it has the focus then, the heading gets it, or it would be lost. */
export function useHandOver() {
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const it = button.current;
    return () => {
      if (it && it === document.activeElement) focusHeading();
    };
  }, []);
  return button;
}

/** The tab's title. Null leaves it to something further down the page. */
export function useTitle(title?: string | null) {
  useEffect(() => {
    if (title !== null) document.title = title ? `${title} - Same Second` : "Same Second";
  }, [title]);
}
