/* Xiyu / 熹屿 — front-end interactions. No framework, no runtime dependencies. */

type SchemeMode = "system" | "light" | "dark";

const root = document.documentElement;
const body = document.body;
const SCHEME_KEY = "xiyu-scheme";
const VIEW_KEY = "xiyu-view";
const MOMENT_COLS_KEY = "xiyu-moments-cols";
/* 1.0.14 renamed the theme from theme-azure-isle to theme-xiyu. Lift the old
   scheme/view preferences once so returning visitors do not lose their choice;
   the legacy keys are removed afterwards to avoid two sources of truth. */
const LEGACY_STORAGE_KEYS: Array<[string, string]> = [
  ["azure-isle-scheme", SCHEME_KEY],
  ["azure-isle-view", VIEW_KEY],
];
function migrateLegacyStorage(): void {
  try {
    LEGACY_STORAGE_KEYS.forEach(([from, to]) => {
      const legacy = localStorage.getItem(from);
      if (legacy === null) return;
      if (localStorage.getItem(to) === null) localStorage.setItem(to, legacy);
      localStorage.removeItem(from);
    });
  } catch (_) {
    /* storage may be blocked by privacy settings */
  }
}
migrateLegacyStorage();
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const $ = <T extends Element = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector);
const $$ = <T extends Element = HTMLElement>(selector: string) =>
  Array.from(document.querySelectorAll<T>(selector));

/* ------------------------------------------------------------------ *
 * Color scheme: server default -> localStorage -> system preference
 * ------------------------------------------------------------------ */
function serverMode(): SchemeMode {
  const value = root.dataset.schemeMode || root.getAttribute("data-color-scheme") || "auto";
  if (value === "light" || value === "dark") return value;
  return "system";
}

function currentMode(): SchemeMode {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(SCHEME_KEY);
  } catch (_) {
    /* storage may be blocked */
  }
  if (saved === "system" || saved === "light" || saved === "dark") return saved;
  return serverMode();
}

function modeIcon(mode: SchemeMode): string {
  return mode === "light" ? "#i-sun" : mode === "dark" ? "#i-moon" : "#i-auto";
}

function modeLabel(mode: SchemeMode): string {
  return mode === "light" ? "浅色模式" : mode === "dark" ? "深色模式" : "跟随系统";
}

function applyScheme(mode: SchemeMode, persist: boolean): void {
  const attr = mode === "system" ? "auto" : mode;
  root.setAttribute("data-color-scheme", attr);
  root.dataset.schemeMode = mode;
  root.classList.remove("color-scheme-auto", "color-scheme-light", "color-scheme-dark", "light", "dark");
  root.classList.add("color-scheme-" + attr);
  $$("[data-theme-toggle]").forEach((button) => {
    const use = button.querySelector("use");
    if (use) use.setAttribute("href", modeIcon(mode));
    button.setAttribute("title", `配色：${modeLabel(mode)}（点击切换）`);
    button.setAttribute("aria-label", `切换配色，当前${modeLabel(mode)}`);
  });
  if (persist) {
    try {
      localStorage.setItem(SCHEME_KEY, mode);
    } catch (_) {
      /* ignore */
    }
  }
}

function toggleScheme(): void {
  const order: SchemeMode[] = ["system", "light", "dark"];
  const next = order[(order.indexOf(currentMode()) + 1) % order.length];
  const run = () => applyScheme(next, true);
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (doc.startViewTransition && !reducedMotion) doc.startViewTransition(run);
  else run();
}

applyScheme(currentMode(), false);
window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  if (currentMode() === "system") applyScheme("system", false);
});

/* ------------------------------------------------------------------ *
 * Navigation: scroll state, active item, drawer, Ctrl+K
 * ------------------------------------------------------------------ */
const header = $(".site-header");
const navPanel = $(".nav-panel");
const navBackdrop = $(".nav-backdrop");

/* A phone switched to Chrome's "Desktop site" keeps a coarse pointer but gets
   a desktop-width layout (commonly 980px). There the CSS-only :hover dropdown
   is unreachable: tapping the parent follows its link right away. On coarse
   pointers with the desktop nav we switch to tap-to-open - the first tap
   reveals the submenu, a second tap on the parent follows the link. */
const coarsePointerMq = window.matchMedia("(hover: none), (pointer: coarse)");
const desktopNavMq = window.matchMedia("(min-width: 901px)");

function closeSubmenus(except?: Element | null): void {
  $$<HTMLElement>(".primary-nav > ul > li.is-open").forEach((li) => {
    if (except && li === except) return;
    li.classList.remove("is-open");
    li.querySelector<HTMLAnchorElement>(":scope > a")?.setAttribute("aria-expanded", "false");
  });
}

function initSubmenuAccessibility(): void {
  $$<HTMLElement>(".primary-nav > ul > li").forEach((li) => {
    const submenu = li.querySelector(":scope > .submenu");
    const link = li.querySelector<HTMLAnchorElement>(":scope > a");
    if (!submenu || !link) return;
    link.setAttribute("aria-haspopup", "true");
    link.setAttribute("aria-expanded", "false");
    li.addEventListener("mouseenter", () => link.setAttribute("aria-expanded", "true"));
    li.addEventListener("mouseleave", () => {
      if (!li.classList.contains("is-open")) link.setAttribute("aria-expanded", "false");
    });
  });
  [coarsePointerMq, desktopNavMq].forEach((mq) =>
    mq.addEventListener("change", () => closeSubmenus()),
  );
}

function markActiveMenu(): void {
  // Visual "current page" highlighting is intentionally disabled: on the home
  // page several parent menus with empty/# hrefs all resolved to "/", which
  // painted multiple blue pills at once. Keep the capsule shell and only add
  // an accessible marker on an exact path match.
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  $$<HTMLAnchorElement>(".primary-nav > ul > li > a[href]").forEach((link) => {
    const li = link.closest("li");
    if (li) li.classList.remove("is-active");
    let target = link.getAttribute("href") || "";
    try {
      target = new URL(target, window.location.origin).pathname.replace(/\/+$/, "") || "/";
    } catch (_) {
      link.removeAttribute("aria-current");
      return;
    }
    if (target === path) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
}

function setDrawer(open: boolean): void {
  navPanel?.classList.toggle("is-open", open);
  navBackdrop?.classList.toggle("is-open", open);
  document.body?.classList.toggle("drawer-open", open);
  $$("[data-nav-toggle]").forEach((btn) => btn.setAttribute("aria-expanded", String(open)));
  if (body) body.style.overflow = open ? "hidden" : "";
  /* `html` carries `overflow-x: clip`, which stops the body's overflow from
     propagating to the viewport - so locking the body alone did nothing and the
     page behind the drawer kept scrolling. Lock the root element too. */
  root.classList.toggle("drawer-lock", open);
}

/* The outline lives in the article column on desktop, but there it stacks after
 * the body text on phones and reads as a second, duplicate TOC. Move the very
 * same node into the drawer below the drawer breakpoint so only one exists,
 * and put it back when the viewport grows again. */
const drawerMq = window.matchMedia("(max-width: 900px)");
let tocRefresh: (() => void) | null = null;

function placeToc(): void {
  const toc = $<HTMLElement>(".toc");
  const panel = $<HTMLElement>(".nav-panel");
  if (!toc || !panel) return;
  if (drawerMq.matches) {
    if (toc.parentElement === panel) return;
    let home = $<HTMLElement>("[data-toc-home]");
    if (!home) {
      home = document.createElement("span");
      home.setAttribute("data-toc-home", "");
      home.hidden = true;
      toc.parentElement?.insertBefore(home, toc);
    }
    toc.classList.add("toc-in-drawer");
    /* The outline is the reason the drawer was opened on an article page, so it
       sits at the very top and the site menu follows underneath. */
    panel.insertBefore(toc, panel.firstChild);
  } else {
    const home = $<HTMLElement>("[data-toc-home]");
    if (!home?.parentElement) return;
    toc.classList.remove("toc-in-drawer");
    home.parentElement.insertBefore(toc, home);
    home.remove();
  }
  tocRefresh?.();
}

drawerMq.addEventListener("change", () => {
  placeToc();
  /* Leaving the drawer breakpoint (rotation, desktop-mode viewport switch)
     must also clear the dim overlay and scroll lock - a stale drawer-open on
     the desktop layout would grey the whole page. */
  setDrawer(false);
});

function openSearch(): void {
  const widget = (window as unknown as { SearchWidget?: { open?: () => void } }).SearchWidget;
  if (typeof widget?.open === "function") {
    widget.open();
    return;
  }
  const fallback = $<HTMLElement>("[data-search-fallback]");
  const url = fallback?.dataset.searchFallback;
  if (url) window.location.href = url;
}

document.addEventListener("click", (event) => {
  const target = event.target as Element;
  if (!target) return;
  /* Coarse pointer + desktop layout: hover cannot open a dropdown, so the
     first tap opens it and only a second tap on the parent navigates. Tapping
     anywhere else closes the open submenu. */
  if (coarsePointerMq.matches && desktopNavMq.matches) {
    const parentLink = target.closest<HTMLAnchorElement>(".primary-nav > ul > li > a");
    const parentLi = parentLink?.closest<HTMLElement>("li");
    const submenu = parentLi?.querySelector(":scope > .submenu");
    if (parentLink && parentLi && submenu) {
      const wasOpen = parentLi.classList.contains("is-open");
      closeSubmenus();
      const href = parentLink.getAttribute("href") || "";
      const canNavigate = href !== "" && href !== "#" && !href.startsWith("javascript:");
      if (!wasOpen) {
        event.preventDefault();
        parentLi.classList.add("is-open");
        parentLink.setAttribute("aria-expanded", "true");
      } else if (!canNavigate) {
        event.preventDefault();
      }
      return;
    }
    closeSubmenus();
  }
  /* Tapping anything behind the open drawer - the header, the brand capsule,
     the backdrop - closes it instead of following the link underneath. */
  if (
    navPanel?.classList.contains("is-open") &&
    !target.closest(".nav-panel") &&
    !target.closest("[data-nav-toggle]")
  ) {
    event.preventDefault();
    event.stopPropagation();
    setDrawer(false);
    return;
  }
  if (target.closest("[data-theme-toggle]")) {
    event.preventDefault();
    toggleScheme();
    return;
  }
  if (target.closest("[data-search]")) {
    event.preventDefault();
    openSearch();
    return;
  }
  if (target.closest("[data-nav-toggle]")) {
    event.preventDefault();
    setDrawer(!navPanel?.classList.contains("is-open"));
    return;
  }
  if (target.closest("[data-nav-close]") || target === navBackdrop) {
    setDrawer(false);
    return;
  }
  if (target.closest("[data-back-top]")) {
    event.preventDefault();
    const button = target.closest("[data-back-top]") as HTMLElement;
    /* "Back to list" only means something on the home page: there it skips the
       hero and lands on the article grid. Everywhere else the button still just
       scrolls up, which is what readers expect on articles and list pages. */
    const listAnchor = button.dataset.backtopMode === "list" ? $("#post-list") : null;
    if (listAnchor) {
      /* Land exactly under the sticky header so the hero is fully covered. */
      const headerH = header?.offsetHeight || 72;
      const top = listAnchor.getBoundingClientRect().top + window.scrollY - headerH;
      window.scrollTo({ top: Math.max(0, top), behavior: reducedMotion ? "auto" : "smooth" });
      return;
    }
    window.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    setDrawer(false);
    closeSubmenus();
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    openSearch();
  }
});

/* iOS still rubber-bands the page under a scroll-locked body when the touch
   starts on the header, so swallow vertical drags outside the drawer. */
document.addEventListener(
  "touchmove",
  (event) => {
    if (!navPanel?.classList.contains("is-open")) return;
    const target = event.target as Element | null;
    if (target?.closest?.(".nav-panel, .nav-backdrop")) return;
    event.preventDefault();
  },
  { passive: false },
);

markActiveMenu();
initSubmenuAccessibility();
setDrawer(false);

/* In "back to list" mode the home page button still scrolls to the post list,
   but the icon always points up (per design, every floating arrow on the home
   page points up); other pages keep the plain "回到顶部" affordance. */
function markBackTopMode(): void {
  const button = $("[data-back-top]");
  if (!button || button.dataset.backtopMode !== "list") return;
  const onHome = !!$("#post-list");
  button.classList.toggle("is-back-list", onHome);
  button.setAttribute("title", onHome ? "返回文章列表" : "回到顶部");
  button.setAttribute("aria-label", onHome ? "返回文章列表" : "回到顶部");
}

markBackTopMode();

let ticking = false;
function onScroll(): void {
  const y = window.scrollY || window.pageYOffset;
  header?.classList.toggle("is-scrolled", y > 24);
  const bar = $(".progress-bar > span") as HTMLElement | null;
  if (bar) {
    const total = document.documentElement.scrollHeight - window.innerHeight;
    bar.style.width = (total > 0 ? Math.min(100, (y / total) * 100) : 0) + "%";
  }
  const backTop = $("[data-back-top]");
  if (backTop) backTop.classList.toggle("is-visible", y > 480);
  ticking = false;
}
window.addEventListener(
  "scroll",
  () => {
    if (!ticking) {
      window.requestAnimationFrame(onScroll);
      ticking = true;
    }
  },
  { passive: true }
);
onScroll();

/* The home banner is pulled up behind the sticky header with --header-h, so the
   variable has to match the *real* header height (it moves with font scaling).
   Measuring once beats hard-coding a value that leaves a pale strip on top. */
function syncHeaderHeight(): void {
  const el = header as HTMLElement | null;
  if (!el) return;
  const h = el.offsetHeight;
  if (h > 0) document.documentElement.style.setProperty("--header-h", `${h}px`);
}
syncHeaderHeight();
window.addEventListener("resize", syncHeaderHeight);

/* ------------------------------------------------------------------ *
 * Staggered reveal: elastic fade-up, the "post loading" animation
 * ------------------------------------------------------------------ */
let revealObserver: IntersectionObserver | null = null;
let revealEnabled = false;

function showReveal(el: HTMLElement, delay = 0): void {
  el.style.setProperty("--reveal-delay", `${delay}ms`);
  el.classList.add("is-visible");
}

function revealAll(): void {
  $$<HTMLElement>("[data-reveal]").forEach((el) => {
    el.style.removeProperty("--reveal-delay");
    el.classList.add("is-visible");
  });
}

/**
 * Let nodes rendered after boot (friends feed cards, "load more" batches)
 * join the very same fade-up sequence the article cards use.
 */
function registerReveal(nodes: HTMLElement[]): void {
  if (!nodes.length) return;
  if (!revealEnabled || !revealObserver || reducedMotion) {
    nodes.forEach((el) => showReveal(el, 0));
    return;
  }
  nodes.forEach((el) => revealObserver!.observe(el));
}

function initReveal(): void {
  const enabled = body?.dataset.showReveal !== "false";
  const items = $$<HTMLElement>("[data-reveal]");
  if (!enabled || reducedMotion || !("IntersectionObserver" in window)) {
    revealEnabled = false;
    revealAll();
    return;
  }
  revealEnabled = true;
  revealObserver = new IntersectionObserver(
    (entries) => {
      let index = 0;
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const el = entry.target as HTMLElement;
        // 瞬间页卡片高、数量多，交错延迟再按 80ms 递增会让最后一张等近 0.5s 才出现，
        // 看起来像"内容没加载完"；这里用更短的步长和上限。
        const moment = el.classList.contains("moment-card");
        showReveal(el, Math.min(index++ * (moment ? 30 : 80), moment ? 150 : 480));
        revealObserver?.unobserve(el);
      });
    },
    { rootMargin: "0px 0px -32px 0px", threshold: 0.05 }
  );
  items.forEach((el) => revealObserver!.observe(el));

  // 整页截图工具会把视口撑到页面高度、且从不滚动，此时 [data-reveal] 会留在
  // opacity:0，截出来是一片空白——所以只在这种情况下兜底把内容全显示。
  // ⚠️ 不能无条件兜底：以前是 1.5s 后把全部元素 reveal 掉，结果访客慢慢往下滚时，
  //    下半页卡片早就被一次性显示完了，看着"有的板块有动画、有的没有"。
  let interacted = false;
  const markInteracted = () => { interacted = true; };
  ["scroll", "wheel", "touchmove", "keydown", "pointerdown"].forEach((evt) =>
    window.addEventListener(evt, markInteracted, { passive: true, once: true })
  );
  const fallback = () => {
    if (interacted) return;
    // 只有视口被撑到远超真实屏幕高度（长截图工具会把视口设成页面高度）时才兜底。
    // 阈值不能小：页面内容少时 scrollHeight 本来就接近视口高度，用 1.15 倍判断
    // 会把正常浏览误判成截图模式，卡片一次性显示、动画就没了。
    const vh = window.innerHeight;
    const stitched = vh >= 1600 && document.documentElement.scrollHeight <= vh + 8;
    if (!stitched) return;
    if ($$("[data-reveal]:not(.is-visible)").length) {
      revealObserver?.disconnect();
      revealAll();
    }
  };
  window.setTimeout(fallback, 1200);
  // Capture tools may leave the page without ever scrolling; make sure the
  // final state is fully visible when the document is torn down.
  window.addEventListener("pagehide", () => { revealObserver?.disconnect(); revealAll(); });
}

/* ------------------------------------------------------------------ *
 * Table of contents
 * ------------------------------------------------------------------ */
function initToc(): void {
  const content = $(".entry-content");
  const list = $("[data-toc-list]");
  if (!content || !list) return;
  const toc = $<HTMLElement>(".toc");
  const nav = list.closest("nav") as HTMLElement | null;
  // The Halo editor often uses h1 for in-body chapters; include them too.
  const headings = Array.from(content.querySelectorAll<HTMLElement>("h1, h2, h3, h4"));
  if (headings.length < 2) {
    const toc = $(".toc");
    if (toc) toc.remove();
    const layout = $(".article-layout");
    if (layout) layout.classList.add("no-toc");
    return;
  }
  const slug = (text: string) =>
    text
      .trim()
      .toLowerCase()
      .replace(/[^\w\u4e00-\u9fa5]+/g, "-")
      .replace(/^-|-$/g, "") || "section";
  const links: HTMLAnchorElement[] = [];
  headings.forEach((heading, i) => {
    if (!heading.id) heading.id = `toc-${i + 1}-${slug(heading.textContent || "")}`;
    const li = document.createElement("li");
    li.className = heading.tagName === "H1" ? "toc-h1" : heading.tagName === "H2" ? "toc-h2" : "toc-h3";
    const a = document.createElement("a");
    a.href = `#${heading.id}`;
    a.textContent = heading.textContent?.trim() || "";
    a.title = a.textContent;
    li.appendChild(a);
    list.appendChild(li);
    links.push(a);
  });
  // The indicator sits inside the scrolling <ul>, so it shares the same
  // coordinate system as the links and stays aligned in very long outlines.
  const indicator = list.querySelector<HTMLElement>(".toc-indicator") ||
    nav?.querySelector<HTMLElement>(".toc-indicator") || null;

  let current = -1;
  let lockUntil = 0;
  let pinned: number | null = null;
  let rafId = 0;
  let followRaf = 0;
  let fastTimer = 0;
  let manualUntil = 0;

  // While the page is scrolling the highlight must sit exactly on the active
  // row; a sliding transition made it trail one or two lines behind.
  // BUT: a TOC click also scrolls the page, and that scroll would fire
  // markFast() while the indicator's own glide (started by setActive) is still
  // running. Adding "is-fast" mid-glide cancels the transform transition and
  // restarts it when the class is removed -> the highlight visibly re-animates.
  // Skip the fast mode during the click's lock window so the glide plays once.
  const markFast = () => {
    if (!toc) return;
    if (performance.now() < lockUntil) return;
    toc.classList.add("is-fast");
    window.clearTimeout(fastTimer);
    fastTimer = window.setTimeout(() => toc.classList.remove("is-fast"), 150);
  };

  const stopFollow = () => {
    if (followRaf) window.cancelAnimationFrame(followRaf);
    followRaf = 0;
    toc?.classList.remove("is-following");
  };

  // Glide the TOC's own scroll box instead of snapping one row at a time.
  const followTo = (target: number) => {
    if (!nav) return;
    const max = nav.scrollHeight - nav.clientHeight;
    const to = Math.max(0, Math.min(max, Math.round(target)));
    const from = nav.scrollTop;
    if (Math.abs(to - from) < 1) return;
    if (followRaf) window.cancelAnimationFrame(followRaf);
    const duration = Math.min(420, Math.max(150, Math.abs(to - from) * 0.85));
    const start = performance.now();
    toc?.classList.add("is-following");
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      nav.scrollTop = from + (to - from) * eased;
      if (p < 1) {
        followRaf = window.requestAnimationFrame(step);
      } else {
        followRaf = 0;
        toc?.classList.remove("is-following");
      }
    };
    followRaf = window.requestAnimationFrame(step);
  };

  // Keep the active row inside the middle band; never call scrollIntoView,
  // which would also scroll the whole article.
  const ensureVisible = (a: HTMLAnchorElement) => {
    if (!nav || nav.scrollHeight <= nav.clientHeight + 2) return;
    if (performance.now() < manualUntil) return;
    const height = nav.clientHeight;
    const center = a.offsetTop + a.offsetHeight / 2;
    const viewTop = nav.scrollTop;
    const low = viewTop + height * 0.3;
    const high = viewTop + height * 0.7;
    if (center < low || center > high) followTo(center - height * 0.45);
  };

  const setActive = (index: number) => {
    // Idempotent: rewriting the indicator transform on every scroll frame
    // restarts its CSS transition and caused the visible "twitching".
    if (index === current) return;
    current = index;
    const active = links[index];
    if (!active) return;
    links.forEach((a, i) => a.classList.toggle("is-active", i === index));
    if (indicator) {
      indicator.style.height = `${active.offsetHeight}px`;
      indicator.style.transform = `translateY(${active.offsetTop}px)`;
      indicator.classList.add("is-ready");
    }
    ensureVisible(active);
  };

  const compute = () => {
    rafId = 0;
    if (performance.now() < lockUntil) return;
    let active = 0;
    headings.forEach((heading, i) => {
      if (heading.getBoundingClientRect().top <= 200) active = i;
    });
    const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 80;
    if (atBottom) active = pinned ?? headings.length - 1;
    setActive(active);
  };
  // One frame per scroll burst, instead of queueing an rAF on every event.
  const schedule = () => {
    markFast();
    if (!rafId) rafId = window.requestAnimationFrame(compute);
  };

  links.forEach((a, i) =>
    a.addEventListener("click", () => {
      pinned = i;
      lockUntil = performance.now() + 900;
      setActive(i);
      // Inside the drawer the outline must not stay open over the paragraph
      // the visitor just asked for.
      if (drawerMq.matches) setDrawer(false);
      window.setTimeout(() => {
        lockUntil = 0;
        pinned = null;
        schedule();
      }, 920);
    })
  );
  ["wheel", "touchmove"].forEach((evt) =>
    window.addEventListener(evt, () => { pinned = null; }, { passive: true })
  );
  // Manual TOC scrolling always wins for a moment, so auto-follow never
  // fights the visitor's own wheel or drag.
  if (nav) {
    const pause = () => {
      manualUntil = performance.now() + 1200;
      stopFollow();
    };
    ["wheel", "touchstart", "pointerdown"].forEach((evt) =>
      nav.addEventListener(evt, pause, { passive: true })
    );
  }
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", () => { current = -1; manualUntil = 0; schedule(); });
  // Re-measure after the outline changes parent (desktop column <-> drawer).
  tocRefresh = () => { current = -1; manualUntil = 0; schedule(); };
  compute();
}

/* ------------------------------------------------------------------ *
 * Article opening animation: card spring + staggered content lines
 * ------------------------------------------------------------------ */
function initArticleReveal(): void {
  const article = $("[data-article-enter]");
  if (!article || reducedMotion) return;
  article.classList.add("is-entering");
  const content = article.querySelector(".entry-content");
  if (content) {
    Array.from(content.children).forEach((el, i) => {
      (el as HTMLElement).style.setProperty("--enter-delay", `${120 + Math.min(i * 45, 420)}ms`);
    });
  }
  $(".toc")?.classList.add("is-entering");
  [$(".post-nav"), $(".comments")].forEach((el, i) => {
    if (!el) return;
    el.classList.add("is-entering");
    el.style.setProperty("--enter-delay", `${180 + i * 90}ms`);
  });
}

/* ------------------------------------------------------------------ *
 * Article summary: character-by-character reveal
 * ------------------------------------------------------------------ */
function initSummaryTyping(): void {
  const card = $<HTMLElement>(".summary-card[data-typing='on']");
  const p = card?.querySelector<HTMLElement>(".summary-text");
  if (!card || !p) return;
  const text = (p.textContent || "").replace(/\s+/g, " ").trim();
  if (!text || reducedMotion) return;

  const configured = Number(card.dataset.typingSpeed || "16");
  const base = Number.isFinite(configured) && configured > 0 ? configured : 16;
  /* A 400-character abstract at 45ms/char would crawl for 18s; compress the
     interval so the whole card finishes within ~2.6s. */
  const step = Math.max(4, Math.min(base, 2600 / text.length));

  /* The full paragraph stays in the flow as a hidden sizer, so the card keeps
     its final height from the first frame and the text below never jumps. */
  const sizer = document.createElement("span");
  sizer.className = "typing-sizer";
  sizer.textContent = text;
  sizer.setAttribute("aria-hidden", "true");
  const live = document.createElement("span");
  live.className = "typing-live";
  live.setAttribute("aria-hidden", "true");

  p.textContent = "";
  p.classList.add("is-typing");
  p.setAttribute("aria-label", text);
  p.append(sizer, live);

  let index = 0;
  const tick = () => {
    index += 1;
    live.textContent = text.slice(0, index);
    if (index < text.length) {
      window.setTimeout(tick, step);
      return;
    }
    p.classList.remove("is-typing");
    p.classList.add("is-typed");
  };
  window.setTimeout(tick, 160);
}

/* ------------------------------------------------------------------ *
 * Code copy, external links, view switch, toast
 * ------------------------------------------------------------------ */
let toastTimer = 0;
function toast(message: string): void {
  let el = $(".toast");
  if (!el) {
    el = document.createElement("div");
    el.className = "toast";
    body.appendChild(el);
  }
  el.textContent = message;
  el.classList.add("is-visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el!.classList.remove("is-visible"), 2000);
}

function initCodeCopy(): void {
  if (body?.dataset.codeCopy === "false") return;
  $$<HTMLPreElement>(".entry-content pre").forEach((pre) => {
    if (pre.querySelector(".copy-code")) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "copy-code";
    button.innerHTML = '<svg class="icon"><use href="#i-copy"></use></svg><span>复制</span>';
    button.addEventListener("click", async () => {
      const code = pre.querySelector("code")?.textContent || pre.textContent || "";
      try {
        await navigator.clipboard.writeText(code);
        const span = button.querySelector("span");
        if (span) span.textContent = "已复制";
        const use = button.querySelector("use");
        if (use) use.setAttribute("href", "#i-check");
        window.setTimeout(() => {
          if (span) span.textContent = "复制";
          if (use) use.setAttribute("href", "#i-copy");
        }, 1800);
      } catch (_) {
        toast("复制失败，请手动选择代码");
      }
    });
    pre.appendChild(button);
  });
}

function initViewSwitch(): void {
  const grid = $("[data-post-grid]");
  if (!grid) return;
  const sw = $("[data-view-switch]");
  let swapTimer = 0;
  const apply = (view: string, animate: boolean) => {
    grid.classList.toggle("is-list", view === "list");
    $$("[data-view]").forEach((btn) => {
      const on = btn.getAttribute("data-view") === view;
      btn.classList.toggle("is-active", on);
      if (on) sw?.style.setProperty("--view-index", btn.getAttribute("data-view-index") || "0");
    });
    if (!animate || reducedMotion) return;
    const cards = Array.from(grid.querySelectorAll<HTMLElement>(".post-card"));
    // Phones get a shallower stagger: a 10-step cascade reads as a stall.
    const cap = window.matchMedia("(max-width: 640px)").matches ? 4 : 10;
    cards.forEach((card, i) => card.style.setProperty("--switch-index", String(Math.min(i, cap))));
    grid.classList.remove("is-switching");
    void (grid as HTMLElement).offsetWidth;
    grid.classList.add("is-switching");
    window.clearTimeout(swapTimer);
    // Must outlast the last card's delay + duration, otherwise the class is
    // dropped mid-animation and those cards snap into place.
    swapTimer = window.setTimeout(() => grid.classList.remove("is-switching"), 960);
  };
  let saved = "";
  try {
    saved = localStorage.getItem(VIEW_KEY) || "";
  } catch (_) {
    /* ignore */
  }
  const initial =
    saved || grid.dataset.defaultView || (grid.classList.contains("is-list") ? "list" : "grid");
  apply(initial, false);
  $$("[data-view]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const view = btn.getAttribute("data-view") || "grid";
      apply(view, true);
      try {
        localStorage.setItem(VIEW_KEY, view);
      } catch (_) {
        /* ignore */
      }
    })
  );
}

/* ------------------------------------------------------------------ *
 * Links page: tabs, copy, apply, random visit, group filter
 * ------------------------------------------------------------------ */
function initLinks(): void {
  const tabs = $$("[data-links-tab]");
  const panels = $$("[data-tab-panel]");
  const tabSwitch = $("[data-tab-switch]");
  tabs.forEach((tab) =>
    tab.addEventListener("click", () => {
      const name = tab.getAttribute("data-links-tab");
      tabs.forEach((t) => {
        const on = t === tab;
        t.classList.toggle("is-active", on);
        t.setAttribute("aria-selected", String(on));
      });
      panels.forEach((p) =>
        p.classList.toggle("is-active", p.getAttribute("data-tab-panel") === name)
      );
      tabSwitch?.style.setProperty("--tab-index", tab.getAttribute("data-tab-index") || "0");
    })
  );

  $$("[data-copy]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      const value = btn.getAttribute("data-copy") || "";
      try {
        await navigator.clipboard.writeText(value);
        toast("已复制到剪贴板");
      } catch (_) {
        const input = document.createElement("textarea");
        input.value = value;
        input.style.position = "fixed";
        input.style.opacity = "0";
        body.appendChild(input);
        input.select();
        const ok = document.execCommand("copy");
        input.remove();
        toast(ok ? "已复制到剪贴板" : "复制失败");
      }
    })
  );

  // "随机访问": pick one friend link and open it with the same jump semantics
  // as clicking a card. With the roulette animation on, the highlight hops
  // across the cards with a slowing rhythm, lands on the winner, then opens.
  $$("[data-random-link]").forEach((btn) =>
    btn.addEventListener("click", () => {
      if (btn.classList.contains("is-rolling")) return;
      const all = $$<HTMLAnchorElement>(".link-card[href]");
      if (!all.length) {
        toast("暂无可访问的友链");
        return;
      }
      // Ride only on cards the visitor can actually see, so a group filter or
      // a collapsed panel never produces an invisible highlight.
      const shown = all.filter((card) => card.offsetParent !== null);
      const pool = shown.length ? shown : all;
      const target = pool[Math.floor(Math.random() * pool.length)];
      const open = () => {
        const anchor = document.createElement("a");
        anchor.href = target.href;
        anchor.target = target.getAttribute("target") || "_blank";
        anchor.rel = target.getAttribute("rel") || "noopener noreferrer";
        anchor.style.display = "none";
        body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      };
      const animate =
        btn.getAttribute("data-random-anim") !== "false" && !reducedMotion && pool.length > 1;
      if (!animate) {
        open();
        return;
      }

      const label = btn.querySelector<HTMLElement>("[data-random-label]");
      const baseLabel = label?.textContent || "随机访问";
      let hit: HTMLElement | null = null;
      const mark = (card: HTMLElement | null) => {
        if (hit === card) return;
        hit?.classList.remove("is-roll-hit");
        hit = card;
        hit?.classList.add("is-roll-hit");
      };
      const steps = 12;
      let step = 0;
      btn.classList.add("is-rolling");
      btn.setAttribute("aria-busy", "true");
      if (label) label.textContent = "抽签中…";

      const finish = () => {
        mark(null);
        btn.classList.remove("is-rolling");
        btn.removeAttribute("aria-busy");
        if (label) label.textContent = baseLabel;
        target.classList.add("is-picked");
        const rect = target.getBoundingClientRect();
        if (rect.top < 0 || rect.bottom > window.innerHeight) {
          target.scrollIntoView({ block: "center", behavior: "smooth" });
        }
        window.setTimeout(() => {
          target.classList.remove("is-picked");
          open();
        }, 320);
      };

      const spin = () => {
        if (step >= steps) {
          finish();
          return;
        }
        let next = pool[Math.floor(Math.random() * pool.length)];
        if (next === hit) next = pool[(pool.indexOf(next) + 1) % pool.length];
        mark(next);
        const p = step / steps;
        step += 1;
        window.setTimeout(spin, 34 + 90 * Math.pow(p, 2.2));
      };
      spin();
    })
  );

  const chips = $$<HTMLButtonElement>("[data-link-group]");
  const groups = $$<HTMLElement>(".link-group[data-group]");
  const toolbar = $("[data-chip-switch]");
  const chipIndicator = $<HTMLElement>("[data-chip-indicator]");

  // One pill slides between the group chips instead of each chip flashing
  // its own background, so the switch reads as a single continuous motion.
  const moveChip = (chip: HTMLElement, animate = true) => {
    if (!chipIndicator) return;
    if (!animate) chipIndicator.style.transition = "none";
    chipIndicator.style.width = `${chip.offsetWidth}px`;
    chipIndicator.style.height = `${chip.offsetHeight}px`;
    chipIndicator.style.transform = `translate(${chip.offsetLeft}px, ${chip.offsetTop}px)`;
    toolbar?.classList.add("has-indicator");
    chipIndicator.classList.add("is-ready");
    if (!animate) {
      window.requestAnimationFrame(() => { chipIndicator.style.transition = ""; });
    }
  };
  const activeChip = () => chips.find((c) => c.classList.contains("is-active")) || chips[0];

  chips.forEach((chip) =>
    chip.addEventListener("click", () => {
      const name = chip.getAttribute("data-link-group") || "";
      chips.forEach((c) => c.classList.toggle("is-active", c === chip));
      moveChip(chip);
      groups.forEach((g) => {
        const show = !name || g.getAttribute("data-group") === name;
        g.style.display = show ? "" : "none";
        if (!show) return;
        g.classList.remove("is-filtering");
        void g.offsetWidth;
        g.classList.add("is-filtering");
      });
    })
  );
  const initialChip = activeChip();
  if (initialChip) moveChip(initialChip, false);
  window.addEventListener("resize", () => {
    const chip = activeChip();
    if (chip) moveChip(chip, false);
  });
}

/* ------------------------------------------------------------------ *
 * Author page: contribution heatmap built from publish dates
 * ------------------------------------------------------------------ */
function initHeatmap(): void {
  const holder = $("[data-heatmap]");
  if (!holder) return;
  const counts = new Map<string, number>();
  $$("[data-contribution-date]").forEach((el) => {
    const date = el.getAttribute("data-contribution-date") || "";
    if (date) counts.set(date, (counts.get(date) || 0) + 1);
  });
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const start = new Date(today);
  start.setDate(start.getDate() - 364 - today.getDay());
  const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const max = Math.max(1, ...Array.from(counts.values()));
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < 53 * 7; i++) {
    const day = new Date(start);
    day.setDate(start.getDate() + i);
    const key = iso(day);
    const count = counts.get(key) || 0;
    const cell = document.createElement("span");
    cell.className = "heat-cell";
    if (count > 0) {
      const ratio = count / max;
      cell.classList.add(ratio > 0.75 ? "l4" : ratio > 0.5 ? "l3" : ratio > 0.25 ? "l2" : "l1");
    }
    cell.title = count > 0 ? `${day.getFullYear()}年${day.getMonth() + 1}月${day.getDate()}日 · ${count} 篇` : `${day.getFullYear()}年${day.getMonth() + 1}月${day.getDate()}日 · 无更新`;
    fragment.appendChild(cell);
  }
  holder.appendChild(fragment);
  const months = $("[data-heat-months]");
  if (months) {
    /* Chinese month ticks: 1月 … 12月 (no locale dependency). */
    for (let m = 0; m < 12; m++) {
      const span = document.createElement("span");
      span.textContent = `${m + 1}月`;
      months.appendChild(span);
    }
  }
  const total = $("[data-contribution-total]");
  if (total) total.textContent = String(Array.from(counts.values()).reduce((a, b) => a + b, 0));
}

/* ------------------------------------------------------------------ *
 * Fullscreen hero header: the brand fades out and the nav pill glides
 * from the centre of the banner back to its normal slot on scroll.
 * ------------------------------------------------------------------ */
function initHeroHeader(): void {
  const header = $(".site-header");
  const hero = $(".hero.is-fullscreen");
  if (!header || !hero) return;
  const shell = header.querySelector<HTMLElement>(".shell");
  const panel = header.querySelector<HTMLElement>(".nav-panel");
  if (!shell || !panel) return;

  /* offsetLeft/offsetWidth ignore transforms, so the shift stays correct
     whether or not the header is currently in hero-top mode. */
  const measure = () => {
    const shift = shell.offsetLeft + shell.clientWidth / 2 - (panel.offsetLeft + panel.offsetWidth / 2);
    header.style.setProperty("--nav-shift", `${Math.round(shift)}px`);
  };

  let raf = 0;
  const sync = () => {
    raf = 0;
    const atHero = hero.getBoundingClientRect().bottom > header.offsetHeight * 0.6;
    header.classList.toggle("is-hero-top", atHero);
  };
  const schedule = () => {
    if (raf) return;
    raf = window.requestAnimationFrame(sync);
  };

  measure();
  sync();
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", () => { measure(); schedule(); });
}

/* ------------------------------------------------------------------ *
 * Bootstrap
 * ------------------------------------------------------------------ */
function initExternalLinks(): void {
  $$<HTMLAnchorElement>(".entry-content a[href], .link-card[href]").forEach((a) => {
    const href = a.getAttribute("href") || "";
    if (/^https?:\/\//i.test(href) && !href.startsWith(window.location.origin)) {
      a.setAttribute("target", "_blank");
      const rel = a.getAttribute("rel") || "";
      if (!rel.includes("noopener")) a.setAttribute("rel", (rel + " noopener noreferrer").trim());
    }
  });
}

/* ------------------------------------------------------------------ *
 * Footer: running days, site stats and a random-reading link
 * ------------------------------------------------------------------ */
function initFooter(): void {
  const footer = $(".site-footer");
  if (!footer) return;
  type FooterPost = { href: string; title: string; published: string; visit: number; comment: number };
  const posts: FooterPost[] = $$<HTMLElement>(".footer-data span").map((row) => ({
    href: row.dataset.href || "",
    title: row.dataset.title || "",
    published: row.dataset.published || "",
    visit: Number(row.dataset.visit || 0),
    comment: Number(row.dataset.comment || 0),
  }));
  const format = (value: number) => new Intl.NumberFormat("zh-CN").format(value);
  const counters: HTMLElement[] = [];
  const countTo = (selector: string, value: number) => {
    const el = $<HTMLElement>(selector);
    if (!el) return;
    if (reducedMotion) {
      el.textContent = format(value);
      return;
    }
    el.dataset.countTarget = String(value);
    el.textContent = "0";
    counters.push(el);
  };
  let countersDone = false;
  const runCounters = () => {
    if (countersDone) return;
    countersDone = true;
    counters.forEach((el) => {
      const target = Number(el.dataset.countTarget || 0);
      const startAt = performance.now();
      const duration = 1100;
      const tick = (now: number) => {
        const p = Math.min(1, (now - startAt) / duration);
        const eased = 1 - Math.pow(1 - p, 3);
        el.textContent = format(Math.round(target * eased));
        if (p < 1) window.requestAnimationFrame(tick);
        else el.textContent = format(target);
      };
      window.requestAnimationFrame(tick);
    });
    counters.length = 0;
  };
  if (posts.length) {
    countTo("[data-stat-posts]", posts.length);
    countTo("[data-stat-visits]", posts.reduce((sum, p) => sum + p.visit, 0));
    countTo("[data-stat-comments]", posts.reduce((sum, p) => sum + p.comment, 0));
    const configured = footer.getAttribute("data-start-date") || "";
    const dates = posts
      .map((p) => p.published)
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort();
    const start = /^\d{4}-\d{2}-\d{2}$/.test(configured) ? configured : dates[0] || "";
    if (start) {
      const now = new Date();
      now.setHours(0, 0, 0, 0);
      const begin = new Date(`${start}T00:00:00`);
      const days = Math.max(1, Math.floor((now.getTime() - begin.getTime()) / 86400000) + 1);
      countTo("[data-running-days]", days);
    }
  }
  // Roll the numbers up only once the footer is actually on screen, so the
  // animation still has something to show when a visitor scrolls down.
  if (!reducedMotion && "IntersectionObserver" in window) {
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          runCounters();
          io.disconnect();
        }
      },
      { threshold: 0.15 }
    );
    io.observe(footer);
    window.addEventListener("beforeprint", runCounters);
  } else runCounters();
}

/* ------------------------------------------------------------------ *
 * Friends page: Halo OFFICIAL Links plugin RSS feed endpoint.
 * GET /apis/api.link.halo.run/v1alpha1/linkfeeds (anonymous, cursor based).
 * No dependency on the third-party plugin-friends / friendFinder.
 * ------------------------------------------------------------------ */
type FeedItem = Record<string, any>;

function initFriendsFeed(): void {
  const feed = $("[data-friend-feed]");
  if (!feed) return;
  const API = "/apis/api.link.halo.run/v1alpha1/linkfeeds";
  const LIMIT = 12;
  const hint = $("[data-friend-hint]");
  const empty = $<HTMLElement>("[data-friend-empty]");
  const emptyText = $("[data-friend-empty-text]");
  const moreWrap = $<HTMLElement>("[data-friend-more-wrap]");
  const moreBtn = $<HTMLButtonElement>("[data-friend-more]");
  let cursorPublished = "";
  let cursorId = "";
  let loading = false;
  let total = 0;

  const esc = (s: string) =>
    s.replace(/[&<>"']/g, (c) => {
      const map: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
      return map[c] || c;
    });
  const day = (raw: unknown) => {
    const match = String(raw || "").match(/\d{4}-\d{2}-\d{2}/);
    return match ? match[0] : "";
  };
  const card = (item: FeedItem) => {
    const el = document.createElement("article");
    el.className = "friend-card";
    // Join the same reveal sequence the article cards use.
    el.setAttribute("data-reveal", "");
    const title = String(item.title || "未命名文章");
    const url = String(item.url || "#");
    const author = String(item.author || "友站");
    const authorUrl = String(item.authorUrl || "");
    const logo = String(item.authorLogo || "");
    const summary = String(item.summary || "");
    const date = day(item.publishedAt);
    el.innerHTML = `
      <h2 class="friend-title"><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(title)}</a></h2>
      ${summary ? `<p class="friend-desc">${esc(summary)}</p>` : ""}
      <div class="friend-foot">
        <span class="friend-logo">${logo
          ? `<img src="${esc(logo)}" alt="${esc(author)}" loading="lazy" />`
          : `<span>${esc(author.charAt(0))}</span>`}</span>
        ${authorUrl
          ? `<a href="${esc(authorUrl)}" target="_blank" rel="noopener noreferrer">${esc(author)}</a>`
          : `<span>${esc(author)}</span>`}
        ${date ? `<time class="friend-date">${date}</time>` : ""}
      </div>`;
    return el;
  };
  const showEmpty = (text: string) => {
    if (emptyText) emptyText.textContent = text;
    empty?.removeAttribute("hidden");
  };

  async function load(append: boolean) {
    if (loading) return;
    loading = true;
    moreBtn?.setAttribute("disabled", "");
    moreBtn?.classList.add("is-loading");
    try {
      const params = new URLSearchParams({ limit: String(LIMIT) });
      if (append && cursorPublished && cursorId) {
        params.set("beforePublishedAt", cursorPublished);
        params.set("beforeId", cursorId);
      }
      const res = await fetch(`${API}?${params}`, {
        credentials: "omit",
        headers: { Accept: "application/json" },
      });
      if (res.status === 404) {
        if (!total) {
          showEmpty("站主尚未开启「公开 RSS 订阅动态」。请在 Halo 后台 → 链接插件设置 → RSS 订阅中开启。");
          if (hint) hint.textContent = "暂无数据";
        }
        moreWrap?.setAttribute("hidden", "");
        return;
      }
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      const items: FeedItem[] = Array.isArray(data.items) ? data.items : [];
      if (!append && !items.length) {
        showEmpty("还没有抓取到订阅内容，请在友链的 RSS 设置里填写订阅地址并等待同步。");
      } else empty?.setAttribute("hidden", "");
      const added = items.map((item) => card(item));
      added.forEach((el) => feed.appendChild(el));
      registerReveal(added);
      total += items.length;
      cursorPublished = String(data.nextBeforePublishedAt || "");
      cursorId = String(data.nextBeforeId || "");
      if (hint) hint.textContent = `已加载 ${total} 条${data.hasNext ? " · 还有更多" : ""}`;
      if (data.hasNext && cursorPublished && cursorId) moreWrap?.removeAttribute("hidden");
      else moreWrap?.setAttribute("hidden", "");
    } catch (_) {
      if (!total) {
        showEmpty("订阅动态读取失败，请稍后刷新重试。");
        if (hint) hint.textContent = "读取失败";
      } else if (hint) hint.textContent = `已加载 ${total} 条 · 加载更多失败`;
    } finally {
      loading = false;
      moreBtn?.removeAttribute("disabled");
      moreBtn?.classList.remove("is-loading");
    }
  }
  moreBtn?.addEventListener("click", () => void load(true));
  void load(false);
}

/* ------------------------------------------------------------------ *
 * Link application: 官方 PluginLinks REST 或第三方 LinksSubmit 全局 API。
 * official    : POST /link-applications/captcha -> { challengeId, image }
 *               POST /link-applications         -> 201 { id, status }
 * linkssubmit : window.LinksSubmit.submit / getCaptchaUrl / sendVerifyCode
 *               （https://auth.muyin.site/docs/LinksSubmit/getting-started/api-doc）
 *               overlay 模式直接调用 window.openLinksSubmitOverlay()
 * ------------------------------------------------------------------ */
interface LsResponse { code?: number; msg?: string; status?: number }
interface LsGroup { groupName?: string; groupId?: string }
interface LsApi {
  submit(data: Record<string, unknown>, verifyCode: string, verifyCodeType?: "email" | "captcha"): Promise<LsResponse>;
  getLinkGroups?: () => Promise<LsGroup[]>;
  sendVerifyCode?: (email: string) => Promise<LsResponse>;
  getCaptchaUrl?: () => string;
  refreshCaptcha?: (element: HTMLElement | string) => void;
}
type LsWindow = typeof window & {
  LinksSubmit?: LsApi;
  openLinksSubmitOverlay?: () => void;
};
function initLinkApplication(): void {
  const dialog = $<HTMLDialogElement>("[data-apply-dialog]");
  const form = $<HTMLFormElement>("[data-apply-form]");
  const trigger = $("[data-link-apply]");
  if (!dialog || !form || !trigger) return;
  const API = "/apis/api.link.halo.run/v1alpha1";
  const captchaImg = $<HTMLImageElement>("[data-apply-captcha]");
  const message = $<HTMLElement>("[data-apply-message]");
  const submit = $<HTMLButtonElement>("[data-apply-submit]");
  const codeInput = $<HTMLInputElement>("[data-apply-verify] input");
  const captchaRefresh = $<HTMLButtonElement>("[data-apply-captcha-refresh]");
  const sendCodeBtn = $<HTMLButtonElement>("[data-apply-send-code]");
  const groupRow = $<HTMLElement>("[data-apply-group-row]");
  const groupSelect = $<HTMLSelectElement>("[data-apply-group]");
  const provider = trigger.getAttribute("data-apply-provider") || "official";
  const lsMode = trigger.getAttribute("data-linkssubmit-mode") || "theme";
  const verifyType = (trigger.getAttribute("data-linkssubmit-verify") || "captcha") as "email" | "captcha";
  const isLs = provider === "linkssubmit";
  const overlayMode = isLs && lsMode === "overlay";
  const lsApi = () => (window as unknown as LsWindow).LinksSubmit;
  const lsOverlay = () => (window as unknown as LsWindow).openLinksSubmitOverlay;
  /** The plugin injects linkssubmit.js after boot, so retry briefly. */
  const waitForLs = async (): Promise<LsApi | undefined> => {
    for (let i = 0; i < 12; i += 1) {
      const api = lsApi();
      if (api) return api;
      await new Promise((resolve) => window.setTimeout(resolve, 150));
    }
    return undefined;
  };
  let challengeId = "";
  let codeTimer = 0;

  const say = (text: string, error = false) => {
    if (!message) return;
    message.textContent = text;
    message.classList.toggle("is-error", error);
    message.removeAttribute("hidden");
  };
  const clearSay = () => message?.setAttribute("hidden", "");

  async function refreshCaptcha(clearMessage = true) {
    if (isLs) {
      if (verifyType === "email") {
        if (codeInput) codeInput.value = "";
        if (clearMessage) clearSay();
        return;
      }
      const api = await waitForLs();
      if (!api) {
        say("未检测到 LinksSubmit 插件，请先安装并启用。", true);
        return;
      }
      const url = typeof api.getCaptchaUrl === "function"
        ? api.getCaptchaUrl()
        : `/apis/linkssubmit.muyin.site/v1alpha1/captcha?t=${Date.now()}`;
      if (captchaImg) {
        captchaImg.src = url;
        captchaImg.hidden = false;
      }
      if (codeInput) codeInput.value = "";
      if (clearMessage) clearSay();
      return;
    }
    try {
      const res = await fetch(`${API}/link-applications/captcha`, {
        method: "POST",
        credentials: "omit",
      });
      if (res.status === 404) {
        say("站点尚未开启友链申请，请联系站主。", true);
        return;
      }
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      challengeId = String(data.challengeId || "");
      if (captchaImg) {
        const image = String(data.image || "");
        captchaImg.src = image;
        captchaImg.hidden = !image;
      }
      if (clearMessage) clearSay();
    } catch (_) {
      say("验证码加载失败，请点击刷新重试。", true);
    }
  }

  /** Adapt the shared form to the selected provider without duplicating markup. */
  function configureForm(): void {
    if (!isLs) return;
    const email = $<HTMLInputElement>("[data-apply-form] input[name=email]");
    if (email) {
      email.required = true;
      email.placeholder = "接收审核通知与验证码";
      const label = email.closest("label")?.querySelector("span");
      if (label) label.textContent = "联系邮箱 *";
    }
    const backlinkLabel = $<HTMLElement>("[data-apply-backlink-label]");
    if (backlinkLabel) backlinkLabel.textContent = "友链页面地址";
    const rssLabel = $<HTMLElement>("[data-apply-rss-label]");
    if (rssLabel) rssLabel.textContent = "RSS 地址";
    const rss = $<HTMLTextAreaElement>("[data-apply-form] textarea[name=feedUrls]");
    if (rss) rss.rows = 1;
    if (codeInput) {
      codeInput.maxLength = verifyType === "email" ? 6 : 5;
      codeInput.placeholder = verifyType === "email" ? "输入邮箱验证码" : "输入图中验证码";
    }
    if (captchaImg) captchaImg.hidden = verifyType === "email";
    if (captchaRefresh) captchaRefresh.hidden = verifyType === "email";
    if (sendCodeBtn) sendCodeBtn.hidden = verifyType !== "email";
  }

  async function loadGroups(): Promise<void> {
    if (!isLs || !groupRow || !groupSelect) return;
    const api = await waitForLs();
    if (!api || typeof api.getLinkGroups !== "function") {
      groupRow.hidden = true;
      return;
    }
    try {
      const groups = await api.getLinkGroups();
      const list = Array.isArray(groups) ? groups : [];
      groupSelect.replaceChildren();
      const empty = document.createElement("option");
      empty.value = "";
      empty.textContent = "默认分组";
      groupSelect.append(empty);
      list.forEach((group) => {
        const id = String(group.groupId || "");
        if (!id) return;
        const option = document.createElement("option");
        option.value = id;
        option.textContent = String(group.groupName || id);
        groupSelect.append(option);
      });
      groupRow.hidden = list.length === 0;
    } catch (_) {
      groupRow.hidden = true;
    }
  }

  async function sendCode(): Promise<void> {
    const api = await waitForLs();
    if (!api || typeof api.sendVerifyCode !== "function" || !sendCodeBtn) {
      say("未检测到 LinksSubmit 插件，请先安装并启用。", true);
      return;
    }
    const email = $<HTMLInputElement>("[data-apply-form] input[name=email]")?.value.trim() || "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      say("请先填写有效的联系邮箱。", true);
      return;
    }
    let started = false;
    sendCodeBtn.disabled = true;
    try {
      const res = await api.sendVerifyCode(email);
      if (res.code === 200 || res.code === undefined) {
        started = true;
        say("验证码已发送到邮箱，请在下方输入。");
        let left = 60;
        sendCodeBtn.textContent = `${left}s 后重发`;
        window.clearInterval(codeTimer);
        codeTimer = window.setInterval(() => {
          left -= 1;
          if (left <= 0) {
            window.clearInterval(codeTimer);
            codeTimer = 0;
            sendCodeBtn.disabled = false;
            sendCodeBtn.textContent = "发送验证码";
          } else {
            sendCodeBtn.textContent = `${left}s 后重发`;
          }
        }, 1000);
      } else {
        say(res.msg || "验证码发送失败，请稍后重试。", true);
      }
    } catch (err) {
      const msg = err && typeof err === "object" && "msg" in err
        ? String((err as { msg?: string }).msg || "") : "";
      say(msg || "验证码发送失败，请稍后重试。", true);
    } finally {
      if (!started) sendCodeBtn.disabled = false;
    }
  }
  configureForm();

  let closing = false;
  const openDialog = () => {
    if (dialog.open) return;
    closing = false;
    dialog.classList.remove("is-closing");
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    void refreshCaptcha();
    if (isLs) void loadGroups();
  };
  const closeDialog = () => {
    if (!dialog.open || closing) return;
    if (reducedMotion) {
      dialog.close();
      return;
    }
    closing = true;
    dialog.classList.add("is-closing");
    const finish = () => {
      if (!closing) return;
      closing = false;
      dialog.classList.remove("is-closing");
      dialog.close();
    };
    const onEnd = (event: AnimationEvent) => {
      if (event.target !== dialog || event.animationName !== "apply-dialog-out") return;
      dialog.removeEventListener("animationend", onEnd);
      finish();
    };
    dialog.addEventListener("animationend", onEnd);
    // Safety net for browsers that skip animationend (hidden tab, reduced GPU).
    window.setTimeout(finish, 340);
  };

  trigger.addEventListener("click", () => {
    const fallback = () => {
      const url = trigger.getAttribute("data-apply-url");
      if (url) {
        window.location.href = url;
        return;
      }
      toast(isLs
        ? "未检测到 LinksSubmit 插件，请先安装并启用，或填写申请备用地址"
        : "请先在链接插件设置中开启「启用友链申请」");
    };
    if (overlayMode) {
      const open = lsOverlay();
      if (typeof open === "function") {
        open();
        return;
      }
      void (async () => {
        for (let i = 0; i < 12; i += 1) {
          await new Promise((resolve) => window.setTimeout(resolve, 150));
          const fn = lsOverlay();
          if (typeof fn === "function") {
            fn();
            return;
          }
        }
        fallback();
      })();
      return;
    }
    if (!isLs && trigger.getAttribute("data-apply-enabled") === "true") {
      openDialog();
      return;
    }
    if (isLs) {
      void waitForLs().then((api) => {
        if (api) openDialog();
        else fallback();
      });
      return;
    }
    fallback();
  });
  $("[data-apply-close]")?.addEventListener("click", closeDialog);
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) closeDialog();
  });
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeDialog();
  });
  // Some environments (and synthetic key events) skip the dialog close
  // request, so handle Escape on the element as well.
  dialog.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    closeDialog();
  });
  dialog.addEventListener("close", () => {
    closing = false;
    dialog.classList.remove("is-closing");
  });
  $("[data-apply-captcha-refresh]")?.addEventListener("click", () => void refreshCaptcha());
  sendCodeBtn?.addEventListener("click", () => void sendCode());

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const fd = new FormData(form);
    const str = (key: string) => String(fd.get(key) || "").trim();
    const optional = (key: string) => str(key) || undefined;
    const ls = isLs ? await waitForLs() : undefined;
    if (isLs && (!ls || typeof ls.submit !== "function")) {
      say("未检测到 LinksSubmit 插件，请先安装并启用。", true);
      return;
    }
    if (!isLs && !challengeId) {
      say("验证码尚未就绪，请刷新后重试。", true);
      return;
    }
    if (submit) submit.disabled = true;
    try {
      if (isLs && ls) {
        const rss = str("feedUrls").split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0];
        const data: Record<string, unknown> = {
          displayName: str("displayName"),
          url: str("url"),
          email: str("email"),
          logo: optional("logo"),
          description: optional("description"),
          linkPageUrl: optional("backlink"),
          rssUrl: rss,
          groupName: optional("groupName"),
        };
        const res = await ls.submit(data, str("captchaCode"), verifyType);
        if (res.code === 200 || res.code === undefined) {
          say(res.msg || "申请已提交，等待站主审核，谢谢！");
          form.reset();
        } else {
          say(res.msg || "提交失败，请检查填写内容后重试。", true);
        }
      } else {
        const body = {
          url: str("url"),
          displayName: str("displayName"),
          logo: optional("logo"),
          description: optional("description"),
          email: optional("email"),
          backlink: optional("backlink"),
          feedUrls: str("feedUrls").split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
          challengeId,
          captchaCode: str("captchaCode"),
        };
        const res = await fetch(`${API}/link-applications`, {
          method: "POST",
          credentials: "omit",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        if (res.status === 201) {
          say("申请已提交，等待站主审核，谢谢！");
          form.reset();
        } else {
          let detail = "提交失败，请检查填写内容后重试";
          try {
            const problem = await res.json();
            detail = problem.detail || detail;
          } catch (_) { /* keep default */ }
          say(detail, true);
        }
      }
    } catch (err) {
      const msg = err && typeof err === "object" && "msg" in err
        ? String((err as { msg?: string }).msg || "") : "";
      say(msg || "网络异常，请稍后重试。", true);
    } finally {
      if (submit) submit.disabled = false;
      // 图形验证码 / 官方挑战都是一次性的，提交后换一张；保留结果提示。
      await refreshCaptcha(false);
    }
  });
}

/* ------------------------------------------------------------------ *
 * Steam page: optional playtime heatmap, rendered from the plugin REST
 * endpoint (/apis/api.steam.timxs.com/v1alpha1/heatmap/records).
 * ------------------------------------------------------------------ */
function initSteamHeatmap(): void {
  const box = $<HTMLElement>("[data-steam-heatmap]");
  const holder = $<HTMLElement>("[data-steam-chart]");
  if (!box || !holder) return;
  const tip = $("[data-steam-tip]");
  const days = Math.max(7, Number(box.dataset.days || 30));
  const cdn = box.dataset.echarts || "";
  const pad = (n: number) => String(n).padStart(2, "0");
  const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));

  const draw = (map: Record<string, number>) => {
    const echarts = (window as unknown as { echarts?: any }).echarts;
    if (!echarts) {
      if (!cdn) {
        if (tip) tip.textContent = "热力图组件未加载。";
        return;
      }
      const script = document.createElement("script");
      script.src = cdn;
      script.onload = () => draw(map);
      script.onerror = () => { if (tip) tip.textContent = "热力图脚本加载失败，可稍后刷新重试。"; };
      document.head.appendChild(script);
      return;
    }
    const labels: string[] = [];
    const values: number[] = [];
    for (let i = 0; i < days; i++) {
      const day = new Date(start);
      day.setDate(start.getDate() + i);
      const key = iso(day);
      labels.push(key.slice(5));
      values.push(map[key] || 0);
    }
    const chart = echarts.init(holder);
    chart.setOption({
      grid: { left: 6, right: 10, top: 18, bottom: 22, containLabel: true },
      tooltip: { trigger: "axis", valueFormatter: (v: number) => `${v} 分钟` },
      xAxis: {
        type: "category",
        data: labels,
        axisTick: { show: false },
        axisLine: { lineStyle: { color: "rgba(130,150,170,0.28)" } },
        axisLabel: { color: "#8b9aa9", interval: Math.max(0, Math.ceil(days / 8) - 1) },
      },
      yAxis: {
        type: "value",
        splitLine: { lineStyle: { color: "rgba(130,150,170,0.14)" } },
        axisLabel: { color: "#8b9aa9" },
      },
      series: [
        {
          type: "bar",
          data: values,
          barMaxWidth: 12,
          itemStyle: { borderRadius: [4, 4, 0, 0], color: "#1158d1" },
        },
      ],
    });
    window.addEventListener("resize", () => chart.resize());
    if (tip) tip.textContent = "按天统计的游玩时长（分钟）。";
  };

  const query = new URLSearchParams({
    page: "1",
    size: String(days),
    startDate: iso(start),
    endDate: iso(new Date()),
  });
  fetch(`/apis/api.steam.timxs.com/v1alpha1/heatmap/records?${query}`, {
    credentials: "include",
    headers: { Accept: "application/json" },
  })
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
    .then((data: { items?: Array<Record<string, any>> }) => {
      const map: Record<string, number> = {};
      (data.items || []).forEach((raw) => {
        const spec = raw.spec || raw;
        if (!spec || !spec.date) return;
        map[String(spec.date)] = (map[String(spec.date)] || 0) + Number(spec.playtimeMinutes || 0);
      });
      if (!Object.keys(map).length) {
        if (tip) tip.textContent = "最近还没有游玩记录。";
        return;
      }
      draw(map);
    })
    .catch(() => {
      if (tip) tip.textContent = "暂时读不到游玩记录，可能尚未开启时长追踪。";
    });
}

/* ------------------------------------------------------------------ *
 * Header auth entry: "登录" for guests, "个人中心" once signed in.
 * Halo exposes the current user at /apis/api.halo.run/v1alpha1/users/-
 * (401 for anonymous visitors), so no extra plugin is required.
 * ------------------------------------------------------------------ */
function initAuthEntry(): void {
  // The sign-in state lives on the sidebar profile card, not in the header.
  const entries = $$<HTMLAnchorElement>("[data-auth-profile]");
  if (!entries.length) return;

  const apply = (signedIn: boolean, name?: string) => {
    entries.forEach((entry) => {
      const loginHref = entry.dataset.authLoginHref || "/login";
      const userHref = entry.dataset.authUserHref || "/uc";
      const label = entry.querySelector<HTMLElement>("[data-auth-label]");
      const loginText = entry.dataset.authLoginText || label?.textContent || "登录";
      const userText = entry.dataset.authUserText || "个人中心";
      entry.setAttribute("href", signedIn ? userHref : loginHref);
      entry.title = signedIn ? (name ? `${name} · ${userText}` : userText) : loginText;
      entry.setAttribute("aria-label", entry.title);
      entry.classList.toggle("is-user", signedIn);
      if (label) label.textContent = signedIn ? userText : loginText;
    });
  };

  // Anonymous visitors resolve to the hidden `anonymousUser` account, so the
  // presence of a real user name is what tells us the session is signed in.
  const readUser = (data: unknown): { name: string } | null => {
    const payload = data as
      | {
          user?: {
            metadata?: { name?: string; labels?: Record<string, string> };
            spec?: { displayName?: string };
          };
        }
      | null;
    const user = payload?.user;
    if (!user) return null;
    const name = user.metadata?.name || "";
    const hidden = user.metadata?.labels?.["halo.run/hidden-user"] === "true";
    if (!name || hidden || name === "anonymousUser") return null;
    return { name: user.spec?.displayName || name };
  };

  const endpoints = [
    "/apis/api.console.halo.run/v1alpha1/users/-",
    "/apis/api.halo.run/v1alpha1/users/-",
  ];
  const probe = (index: number): Promise<void> => {
    if (index >= endpoints.length) return Promise.resolve();
    return fetch(endpoints[index], {
      credentials: "include",
      headers: { Accept: "application/json" },
    })
      .then((res) => {
        if (!res.ok) throw new Error(String(res.status));
        return res.json();
      })
      .then((data) => {
        const user = readUser(data);
        if (user) apply(true, user.name);
      })
      .catch(() => probe(index + 1));
  };
  // Guests keep the server-rendered "登录" state; only a successful probe
  // promotes the entry, so a blocked request can never flip it wrongly.
  void probe(0);
}

/* ------------------------------------------------------------------ *
 * MBTI card: a chosen type brings its own official title and blurb
 * ------------------------------------------------------------------ */
const MBTI_INFO: Record<string, [string, string, string]> = {
  INFP: ["调停者", "Mediator", "诗意、善良的利他主义者，总是热心地为正当的理由提供帮助。"],
  INFJ: ["提倡者", "Advocate", "安静而神秘，同时鼓舞人心且不知疲倦的理想主义者。"],
  INTP: ["逻辑学家", "Logician", "具有创造力的发明家，对知识有着止不住的渴望。"],
  INTJ: ["建筑师", "Architect", "富有想象力和战略性的思想家，一切皆在计划之中。"],
  ENFP: ["竞选者", "Campaigner", "热情、有创造力、爱社交的自由灵魂，总能找到理由微笑。"],
  ENFJ: ["主人公", "Protagonist", "富有魅力、鼓舞人心的领导者，有使听众着迷的能力。"],
  ENTP: ["辩论家", "Debater", "聪明好奇的思想者，不会放过任何智力上的挑战。"],
  ENTJ: ["指挥官", "Commander", "大胆、富有想象力且意志强大的领导者，总能找到或创造解决方法。"],
  ISFP: ["探险家", "Adventurer", "灵活有魅力的艺术家，时刻准备着探索和体验新鲜事物。"],
  ISFJ: ["守卫者", "Defender", "非常专注而温暖的守护者，时刻准备保护爱着的人们。"],
  ISTP: ["鉴赏家", "Virtuoso", "大胆而实际的实验家，擅长使用各种形式的工具。"],
  ISTJ: ["物流师", "Logistician", "实际且注重事实的个人，可靠性不容怀疑。"],
  ESFP: ["表演者", "Entertainer", "自发的、精力充沛而热情的表演者，生活在他们周围永不无聊。"],
  ESFJ: ["执政官", "Consul", "极有同情心、爱交往、受欢迎的人们，总是热心提供帮助。"],
  ESTP: ["企业家", "Entrepreneur", "聪明、精力充沛、善于感知的人们，真心享受生活在边缘。"],
  ESTJ: ["总经理", "Executive", "出色的管理者，在管理事情或人的方面无与伦比。"],
};

function initMbtiCard(): void {
  const card = $(".mbti-card") as HTMLElement | null;
  if (!card) return;
  const row = card.querySelector<HTMLElement>("[data-mbti-alias-row]");
  const aliasEl = card.querySelector<HTMLElement>("[data-mbti-alias]");
  const descEl = card.querySelector<HTMLElement>("[data-mbti-desc]");
  const put = (el: HTMLElement | null, text: string) => {
    if (!el) return;
    el.textContent = text;
    el.toggleAttribute("hidden", !text);
  };

  if (card.dataset.mbtiCustom === "true") {
    /* Server already printed the custom copy; just drop the empty bits. */
    put(aliasEl, card.dataset.alias || "");
    put(descEl, card.dataset.desc || "");
    if (row) row.toggleAttribute("hidden", !card.dataset.alias);
    return;
  }

  const info = MBTI_INFO[(card.dataset.mbti || "").toUpperCase()];
  if (!info) {
    if (row) row.hidden = true;
    if (descEl) descEl.hidden = true;
    return;
  }
  put(aliasEl, info[0]);
  put(descEl, info[2]);
}

/**
 * Author page: the activity list is trimmed to whatever fits above the MBTI
 * card's natural height, so both columns end on the same baseline. The item
 * cap comes from the server (about.activity_count).
 */
function initActivityPanel(): void {
  const panel = $("[data-activity-panel]") as HTMLElement | null;
  if (!panel) return;
  const list = panel.querySelector<HTMLElement>(".activity-list");
  if (!list) return;
  const items = Array.from(list.children) as HTMLElement[];
  if (!items.length) return;

  const card = $(".mbti-card") as HTMLElement | null;
  const counter = panel.querySelector<HTMLElement>("[data-activity-count]");
  const title = panel.querySelector<HTMLElement>(".panel-title");
  const wide = window.matchMedia("(min-width: 901px)");
  let frame = 0;

  const fit = () => {
    items.forEach((li) => li.removeAttribute("hidden"));

    if (!card || !wide.matches) {
      if (counter) counter.textContent = String(items.length);
      return;
    }

    /* Fold the list away first: the row height then collapses to the card's
       own content height, which is exactly how much room we get. */
    items.forEach((li) => li.setAttribute("hidden", ""));
    const style = getComputedStyle(panel);
    const titleBox = title
      ? title.getBoundingClientRect().height + parseFloat(getComputedStyle(title).marginBottom || "0")
      : 0;
    const avail =
      panel.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) - titleBox;

    items.forEach((li) => li.removeAttribute("hidden"));
    let used = 0;
    let shown = 0;
    for (const li of items) {
      const h = li.getBoundingClientRect().height;
      if (shown > 0 && used + h > avail - 1) break;
      used += h;
      shown += 1;
    }
    shown = Math.max(1, Math.min(shown, items.length));
    items.forEach((li, i) => { if (i >= shown) li.setAttribute("hidden", ""); });
    if (counter) counter.textContent = String(shown);
  };

  const schedule = () => {
    window.cancelAnimationFrame(frame);
    frame = window.requestAnimationFrame(fit);
  };

  schedule();
  window.requestAnimationFrame(schedule);
  window.addEventListener("resize", schedule, { passive: true });
  window.addEventListener("load", schedule, { once: true });
  if (document.fonts) document.fonts.ready.then(schedule).catch(() => {});
  if (typeof wide.addEventListener === "function") wide.addEventListener("change", schedule);
}

/* ------------------------------------------------------------------ *
 * 轻言 / plugin-hitokoto-hub. The first sentence is server-rendered via
 * hitokotoFinder, so it is visible (and indexable) without JS. "换一句"
 * only refreshes it through the plugin's public, anonymous REST API.
 * ------------------------------------------------------------------ */
function initHitokoto(): void {
  const card = $<HTMLElement>("[data-hitokoto]");
  const button = $<HTMLButtonElement>("[data-hitokoto-refresh]");
  const content = $<HTMLElement>("[data-hitokoto-content]");
  const author = $<HTMLElement>("[data-hitokoto-author]");
  if (!card || !button || !content) return;

  const endpoint = "/apis/public.api.hitokotohub.puresky.top/v1alpha1/sentence/random?limit=1";
  button.addEventListener("click", async () => {
    if (button.disabled) return;
    button.disabled = true;
    try {
      const response = await fetch(endpoint, { headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload: unknown = await response.json();
      /* Hitokoto Hub 3.x returns { categoryName, returned, sentences: [] };
         keep the other shapes for older/newer releases of the plugin. */
      const candidate = payload as {
        items?: unknown[];
        data?: unknown[];
        sentences?: unknown[];
        content?: string;
        author?: string;
        source?: string;
      };
      const list = Array.isArray(payload)
        ? (payload as unknown[])
        : Array.isArray(candidate.sentences)
          ? candidate.sentences
          : Array.isArray(candidate.items)
            ? candidate.items
            : Array.isArray(candidate.data)
              ? candidate.data
              : [candidate];
      const quote = list[0] as typeof candidate | undefined;
      if (!quote || typeof quote.content !== "string" || !quote.content) throw new Error("empty quote");
      content.textContent = quote.content;
      if (author) {
        const by = quote.author || quote.source || "";
        author.textContent = by ? `— ${by}` : "";
      }
    } catch (_) {
      toast("一言暂时无法刷新，稍后再试试");
    } finally {
      button.disabled = false;
    }
  });
}

/* ------------------------------------------------------------------ *
 * 轻言独立页（/hitokoto）：随机一句、分类筛选、点赞、复制与访客投递
 * 插件自带独立页面，这里只接管视觉；数据仍走插件的公开接口。
 * ------------------------------------------------------------------ */

type HitokotoQuote = {
  name?: string;
  /* 公开接口把元数据名放在 metaName 上，服务端模板渲染的是 name */
  metaName?: string;
  content?: string;
  author?: string;
  source?: string;
  categoryName?: string;
  likeCount?: number;
};

type HitokotoCategory = { name?: string; displayName?: string; sentenceCount?: number };

function initHitokotoPage(): void {
  const page = $<HTMLElement>("[data-hitokoto-page]");
  if (!page) return;
  const stage = page.querySelector<HTMLElement>(".hk-stage");
  const quoteEl = page.querySelector<HTMLElement>("[data-hk-quote]");
  const textEl = page.querySelector<HTMLElement>("[data-hk-text]");
  const bylineEl = page.querySelector<HTMLElement>("[data-hk-byline]");
  const tagEl = page.querySelector<HTMLElement>("[data-hk-tag]");
  const nextBtn = page.querySelector<HTMLButtonElement>("[data-hk-next]");
  const likeBtn = page.querySelector<HTMLButtonElement>("[data-hk-like]");
  const likeCountEl = page.querySelector<HTMLElement>("[data-hk-like-count]");
  const copyBtn = page.querySelector<HTMLButtonElement>("[data-hk-copy]");
  const shareBtn = page.querySelector<HTMLButtonElement>("[data-hk-share]");
  const chipBox = page.querySelector<HTMLElement>("[data-hk-cats]");
  if (!quoteEl || !textEl) return;

  const API = "/apis/public.api.hitokotohub.puresky.top/v1alpha1";
  const LIKED_KEY = "xiyu-hitokoto-liked";
  /* 分类 name → 展示名，顺带给句子标签用 */
  const labels = new Map<string, string>();

  let name = quoteEl.dataset.name || "";
  let likes = Number(quoteEl.dataset.likes || 0) || 0;
  let category = "";
  let busy = false;

  const likedNames = (): Set<string> => {
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(LIKED_KEY) || "[]");
      return new Set(Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : []);
    } catch (_) {
      return new Set();
    }
  };
  const isLiked = (target: string): boolean => !!target && likedNames().has(target);
  const rememberLike = (target: string, liked: boolean): void => {
    try {
      const set = likedNames();
      if (liked) set.add(target);
      else set.delete(target);
      localStorage.setItem(LIKED_KEY, JSON.stringify(Array.from(set).slice(-200)));
    } catch (_) {
      /* 隐私模式写不了 localStorage，就当没记住 */
    }
  };

  const paintLike = (): void => {
    if (likeCountEl) likeCountEl.textContent = String(Math.max(0, likes));
    if (likeBtn) likeBtn.setAttribute("aria-pressed", String(isLiked(name)));
  };
  const paintTag = (): void => {
    if (!tagEl) return;
    const label = labels.get(quoteEl.dataset.category || "") || "";
    tagEl.textContent = label;
    tagEl.hidden = !label;
  };

  const byline = (quote: HitokotoQuote): string => {
    const author = (quote.author || "").trim() || "佚名";
    const source = (quote.source || "").trim();
    return source ? `${author} · 《${source}》` : author;
  };

  const apply = (quote: HitokotoQuote): void => {
    name = quote.metaName || quote.name || "";
    likes = typeof quote.likeCount === "number" ? quote.likeCount : 0;
    quoteEl.dataset.name = name;
    quoteEl.dataset.likes = String(likes);
    quoteEl.dataset.category = quote.categoryName || "";
    const paint = (): void => {
      textEl.textContent = quote.content || "";
      if (bylineEl) bylineEl.textContent = byline(quote);
      paintLike();
      paintTag();
      quoteEl.classList.remove("is-swapping");
    };
    if (reducedMotion) {
      paint();
      return;
    }
    quoteEl.classList.add("is-swapping");
    window.setTimeout(paint, 200);
  };

  const copyValue = async (value: string, tip: string): Promise<void> => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      toast(tip);
      return;
    } catch (_) {
      /* 非 HTTPS 或旧内核退回 execCommand */
    }
    const area = document.createElement("textarea");
    area.value = value;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-1000px";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (_) {
      ok = false;
    }
    area.remove();
    toast(ok ? tip : "复制失败，请手动选择文字");
  };

  const roll = async (): Promise<void> => {
    if (busy) return;
    busy = true;
    stage?.classList.add("is-loading");
    if (nextBtn) nextBtn.disabled = true;
    try {
      const query = category ? `&categoryName=${encodeURIComponent(category)}` : "";
      const response = await fetch(`${API}/sentence/random?limit=1${query}`, {
        headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = (await response.json()) as { sentences?: HitokotoQuote[] };
      const next = Array.isArray(payload.sentences) ? payload.sentences[0] : undefined;
      if (!next || !next.content) throw new Error("empty");
      apply(next);
    } catch (_) {
      toast(category ? "这个分类下暂时没有句子" : "取句失败，稍后再试试");
    } finally {
      busy = false;
      stage?.classList.remove("is-loading");
      if (nextBtn) nextBtn.disabled = false;
    }
  };

  const toggleLike = async (): Promise<void> => {
    if (busy || !name) return;
    busy = true;
    if (likeBtn) likeBtn.disabled = true;
    const action = isLiked(name) ? "unlike" : "like";
    try {
      const response = await fetch(
        `${API}/sentence/like?name=${encodeURIComponent(name)}&action=${action}`,
        { headers: { Accept: "application/json" } }
      );
      const payload = (await response.json()) as {
        success?: boolean;
        message?: string;
        sentence?: { likeCount?: number };
      };
      if (payload.success) {
        rememberLike(name, action === "like");
        likes =
          typeof payload.sentence?.likeCount === "number"
            ? (payload.sentence.likeCount as number)
            : Math.max(0, likes + (action === "like" ? 1 : -1));
        paintLike();
      } else {
        toast(payload.message || "操作过于频繁，稍后再试");
      }
    } catch (_) {
      toast("网络异常，点赞没有成功");
    } finally {
      busy = false;
      if (likeBtn) likeBtn.disabled = false;
    }
  };

  const dialog = page.querySelector<HTMLDialogElement>("[data-hk-dialog]");
  const form = page.querySelector<HTMLFormElement>("[data-hk-form]");
  const select = page.querySelector<HTMLSelectElement>("[data-hk-select]");
  const counter = page.querySelector<HTMLElement>("[data-hk-count]");
  const sendBtn = page.querySelector<HTMLButtonElement>("[data-hk-send]");
  const contentArea = form?.querySelector<HTMLTextAreaElement>('textarea[name="content"]') ?? null;

  function fillSelect(list: HitokotoCategory[]): void {
    if (!select) return;
    select.textContent = "";
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "请选择分类";
    select.appendChild(placeholder);
    list.forEach((item) => {
      if (!item?.name) return;
      const option = document.createElement("option");
      option.value = item.name;
      option.textContent = (item.displayName || item.name).trim();
      select.appendChild(option);
    });
  }

  const loadCategories = async (): Promise<void> => {
    try {
      const response = await fetch(`${API}/category/list`, { headers: { Accept: "application/json" } });
      if (!response.ok) return;
      const list = (await response.json()) as HitokotoCategory[];
      if (!Array.isArray(list) || !list.length) return;
      list.forEach((item) => {
        if (!item?.name) return;
        labels.set(item.name, (item.displayName || item.name).trim());
        if (!chipBox) return;
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "chip";
        chip.dataset.hkCat = item.name;
        chip.textContent = (item.displayName || item.name).trim();
        chip.setAttribute("aria-pressed", "false");
        chipBox.appendChild(chip);
      });
      paintTag();
      fillSelect(list);
    } catch (_) {
      /* 接口不可用时只留“全部”，页面仍能随机取句 */
    }
  };

  chipBox?.addEventListener("click", (event) => {
    const target = (event.target as Element | null)?.closest<HTMLButtonElement>("[data-hk-cat]");
    if (!target || !chipBox.contains(target)) return;
    category = target.dataset.hkCat || "";
    Array.from(chipBox.querySelectorAll<HTMLButtonElement>("[data-hk-cat]")).forEach((chip) => {
      const active = (chip.dataset.hkCat || "") === category;
      chip.classList.toggle("is-active", active);
      chip.setAttribute("aria-pressed", String(active));
    });
    void roll();
  });

  nextBtn?.addEventListener("click", () => void roll());
  likeBtn?.addEventListener("click", () => void toggleLike());
  quoteEl.addEventListener("dblclick", () => {
    if (!isLiked(name)) void toggleLike();
  });
  copyBtn?.addEventListener("click", () => void copyValue((textEl.textContent || "").trim(), "句子已复制"));
  shareBtn?.addEventListener("click", () => {
    const link = name ? `${location.origin}/hitokoto?sentence=${encodeURIComponent(name)}` : location.href;
    void copyValue(link, name ? "分享链接已复制" : "链接已复制");
  });

  // 关闭时先播 0.2s 淡出再真正 close，和友链申请弹窗一致；
  // 浏览器若跳过 animationend（后台标签、低端 GPU），用定时器兜底。
  let closingDialog = false;
  const closeDialog = (): void => {
    if (!dialog || !dialog.open || closingDialog) return;
    if (reducedMotion) {
      dialog.close();
      return;
    }
    closingDialog = true;
    dialog.classList.add("is-closing");
    const finish = (): void => {
      if (!closingDialog) return;
      closingDialog = false;
      dialog.classList.remove("is-closing");
      dialog.close();
    };
    const onEnd = (event: AnimationEvent): void => {
      if (event.target !== dialog || event.animationName !== "hk-dialog-out") return;
      dialog.removeEventListener("animationend", onEnd);
      finish();
    };
    dialog.addEventListener("animationend", onEnd);
    window.setTimeout(finish, 340);
  };
  page.querySelector<HTMLButtonElement>("[data-hk-submit]")?.addEventListener("click", () => {
    if (!dialog) return;
    closingDialog = false;
    dialog.classList.remove("is-closing");
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    window.setTimeout(() => contentArea?.focus(), 60);
  });
  page.querySelectorAll<HTMLElement>("[data-hk-close]").forEach((btn) => {
    btn.addEventListener("click", closeDialog);
  });
  dialog?.addEventListener("click", (event) => {
    if (event.target === dialog) closeDialog();
  });
  dialog?.addEventListener("cancel", (event) => {
    // Esc 也走淡出，不然会"啪"地消失
    event.preventDefault();
    closeDialog();
  });
  // 合成键盘事件不会触发原生 cancel，和友链申请弹窗一样在元素上兜一层
  dialog?.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    closeDialog();
  });
  dialog?.addEventListener("close", () => {
    closingDialog = false;
    dialog?.classList.remove("is-closing");
  });
  contentArea?.addEventListener("input", () => {
    if (counter) counter.textContent = `${contentArea.value.length} / 500`;
  });
  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const content = String(data.get("content") || "").trim();
    const categoryName = String(data.get("categoryName") || "");
    if (!content) {
      toast("先写下一句话吧");
      contentArea?.focus();
      return;
    }
    if (!categoryName) {
      toast("请选择分类");
      select?.focus();
      return;
    }
    if (sendBtn) {
      sendBtn.disabled = true;
      sendBtn.textContent = "投递中…";
    }
    try {
      const response = await fetch(`${API}/sentence-submission/-/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          content,
          categoryName,
          author: String(data.get("author") || "").trim() || undefined,
          source: String(data.get("source") || "").trim() || undefined,
          submitterName: String(data.get("submitterName") || "").trim() || undefined,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as { success?: boolean; message?: string };
      if (response.ok && payload.success) {
        toast(payload.message || "投递成功，等待审核");
        form.reset();
        if (counter) counter.textContent = "0 / 500";
        closeDialog();
      } else {
        toast(payload.message || "投递失败，请稍后再试");
      }
    } catch (_) {
      toast("网络异常，投递没有成功");
    } finally {
      if (sendBtn) {
        sendBtn.disabled = false;
        sendBtn.textContent = "投递";
      }
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== " " && event.code !== "Space") return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("input, textarea, select, button, a, [contenteditable='true']")) return;
    if (dialog?.open) return;
    event.preventDefault();
    void roll();
  });

  paintLike();
  paintTag();
  void loadCategories();
}

/* ------------------------------------------------------------------ *
 * Moments: local-time labels + click-to-zoom lightbox
 * ------------------------------------------------------------------ */

// 瞬间页分栏：电脑端 1 / 2 / 3 栏由访客自选并记在本机；手机端 CSS 恒为单栏。
// 多栏只保证宽度等分，卡片高度各随内容——脚本把真实高度折算成跨行数，
// 于是纵向间距仍是 16px，只是各自的长短不再牵动同一行的邻居。
function initMomentColumns(): void {
  const page = $<HTMLElement>(".moments-page");
  const feed = page ? page.querySelector<HTMLElement>(".moment-feed") : null;
  if (!page || !feed) return;
  const cards = Array.from(feed.children).filter(
    (el): el is HTMLElement => el instanceof HTMLElement && el.classList.contains("moment-card")
  );
  if (!cards.length) return;
  // 卡片的原始（时间）顺序，切换栏数时按它还原或重新分配。
  const order = cards.slice();
  const buttons = $$<HTMLButtonElement>(".moment-cols-switch [data-moment-cols]");
  const desktop = window.matchMedia("(min-width: 901px)");
  let colEls: HTMLElement[] = [];
  let cols = page.getAttribute("data-moment-cols") === "2" || page.getAttribute("data-moment-cols") === "3"
    ? (page.getAttribute("data-moment-cols") as string)
    : "1";

  const clearCols = (): void => {
    colEls.forEach((el) => el.remove());
    colEls = [];
    feed.classList.remove("is-columns");
  };

  // 单栏：卡片按原顺序放回 feed，交给 flex column + gap 排。
  const stackSingle = (): void => {
    clearCols();
    order.forEach((card) => feed.appendChild(card));
  };

  // 多栏：建 n 个列容器，按「当前最矮的一列」逐张分配（宽度恒等分、高度各随内容）。
  const stackColumns = (n: number): void => {
    if (colEls.length !== n) {
      clearCols();
      colEls = Array.from({ length: n }, () => {
        const el = document.createElement("div");
        el.className = "moment-col";
        return el;
      });
      colEls.forEach((el) => feed.appendChild(el));
    }
    feed.classList.add("is-columns");
    void feed.offsetHeight;
    // 按时间顺序轮流落列（1→左、2→右、3→左…）。
    // 不用「最矮列优先」：那个策略依赖卡片真实高度，而图片是懒加载的，
    // 首次分配时图还没下来、卡片偏矮，分配结果与图片加载完后再分不一样，
    // 于是每次切分栏卡片会换列跳一下。轮转与高度无关，切换前后完全一致。
    order.forEach((card, i) => {
      const target = i % n;
      // 已经在这一列就不动它：无谓的 appendChild 会把卡片移到列尾，
      // 触发一次重排（悬停态中断、图片重绘），看起来像"闪一下"。
      if (card.parentElement !== colEls[target]) colEls[target].appendChild(card);
    });
  };

  const layout = (): void => {
    const n = desktop.matches ? Number(cols) : 1;
    if (n < 2) stackSingle();
    else stackColumns(n);
  };

  const apply = (next: string, persist: boolean): void => {
    cols = next === "2" || next === "3" ? next : "1";
    page.setAttribute("data-moment-cols", cols);
    buttons.forEach((btn) => {
      btn.setAttribute("aria-pressed", btn.getAttribute("data-moment-cols") === cols ? "true" : "false");
    });
    layout();
    if (!persist) return;
    try {
      localStorage.setItem(MOMENT_COLS_KEY, cols);
    } catch (_) {
      /* 隐私模式下写不进去，本次仍然生效 */
    }
  };

  buttons.forEach((btn) => {
    btn.addEventListener("click", () => apply(btn.getAttribute("data-moment-cols") || "1", true));
  });

  const onBreakpoint = (): void => layout();
  if (typeof desktop.addEventListener === "function") desktop.addEventListener("change", onBreakpoint);
  else desktop.addListener(onBreakpoint);

  let saved = "";
  try {
    saved = localStorage.getItem(MOMENT_COLS_KEY) || "";
  } catch (_) {
    /* ignore */
  }
  // 没有访客自己的选择时，就用后台设置的默认分栏；别把默认值覆盖成单栏。
  if (saved === "1" || saved === "2" || saved === "3") apply(saved, false);
  else layout();
}

function initMoments(): void {
  // ① 时间：模板先把服务端时间（UTC）渲染成兜底文本，这里换算成访客本地时间；
  //    一周内用相对时间，更久远的显示「月-日 时:分」，并把完整时间放进 title。
  const pad = (n: number): string => String(n).padStart(2, "0");
  $$<HTMLTimeElement>(".moment-time[data-iso]").forEach((el) => {
    const iso = el.dataset.iso || el.getAttribute("datetime") || "";
    const ts = Date.parse(iso);
    if (!iso || Number.isNaN(ts)) return;
    const d = new Date(ts);
    const diff = Math.max(0, Date.now() - ts) / 1000;
    const clock = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    let label: string;
    if (diff < 60) label = "刚刚";
    else if (diff < 3600) label = `${Math.max(1, Math.floor(diff / 60))} 分钟前`;
    else if (diff < 86400) label = `${Math.floor(diff / 3600)} 小时前`;
    else if (diff < 172800) label = `昨天 ${clock}`;
    else if (diff < 604800) label = `${Math.floor(diff / 86400)} 天前`;
    else label = `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${clock}`;
    el.textContent = label;
    el.title = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${clock}`;
  });

  // ② 图片淡入：懒加载的图解码完成后才显示，避免加载过程中闪半张图。
  $$<HTMLImageElement>(".moment-media-grid img").forEach((img) => {
    if (img.complete && img.naturalWidth > 0) {
      img.classList.add("is-loaded");
      return;
    }
    const done = (): void => img.classList.add("is-loaded");
    img.addEventListener("load", done, { once: true });
    img.addEventListener("error", done, { once: true });
  });

  // ③ 灯箱：瞬间图片点开看原图，点图片 / 点遮罩 / Esc 都能关。
  const zoomables = $$<HTMLImageElement>(".moment-media-grid img[data-zoom]");
  if (!zoomables.length) return;
  const dialog = $<HTMLDialogElement>("dialog.moment-lightbox");
  const target = dialog ?? document.createElement("dialog");
  if (!dialog) {
    target.className = "moment-lightbox";
    target.setAttribute("aria-label", "查看大图");
    document.body.appendChild(target);
  }
  let big = target.querySelector("img");
  if (!big) {
    const created = document.createElement("img");
    created.alt = "瞬间图片";
    target.appendChild(created);
    big = created;
  }
  const shot = big;
  const close = (): void => {
    if (typeof target.close === "function") target.close();
    else target.removeAttribute("open");
  };
  target.addEventListener("click", (evt) => {
    if (evt.target === target || evt.target === shot) close();
  });
  zoomables.forEach((thumb) => {
    thumb.addEventListener("click", () => {
      shot.src = thumb.currentSrc || thumb.src;
      shot.alt = thumb.alt || "瞬间图片";
      if (typeof target.showModal === "function") target.showModal();
      else target.setAttribute("open", "");
    });
  });
}

function boot(): void {
  initHeroHeader();
  initAuthEntry();
  initReveal();
  placeToc();
  initToc();
  initArticleReveal();
  initSummaryTyping();
  initCodeCopy();
  initViewSwitch();
  initLinks();
  initLinkApplication();
  initFriendsFeed();
  initMomentColumns();
  initMoments();
  initSteamHeatmap();
  initHeatmap();
  initExternalLinks();
  initFooter();
  initHitokoto();
  initHitokotoPage();
  initMbtiCard();
  initActivityPanel();
  $$("[data-current-year]").forEach((el) => (el.textContent = String(new Date().getFullYear())));
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
