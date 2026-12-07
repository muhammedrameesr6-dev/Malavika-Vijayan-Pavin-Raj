(() => {
  // Only run inside the actual scrollable invitation document (mobile or iframe),
  // not on the outer desktop phone-frame wrapper.
  const isOuterDesktopWrapper =
    window.innerWidth >= 640 &&
    window.self === window.top &&
    !new URLSearchParams(window.location.search).has("mobile-view");

  if (isOuterDesktopWrapper) return;

  const SCROLL_SPEED_PX_PER_SEC = 48; // Gentle, readable pace
  const PAUSE_AFTER_OPEN_MS = 1800;
  const PAUSE_AT_EDGE_MS = 1500;
  const RETURN_TO_TOP_MS = 1800;
  const RESUME_AFTER_IDLE_MS = 4000;

  let started = false;
  let pausedByUser = false;
  let phase = "idle"; // "idle" | "scrolling" | "pause-bottom" | "returning" | "pause-top"
  let phaseTimer = null;
  let resumeTimer = null;
  let rafId = null;
  let lastTime = 0;
  let virtualY = 0;

  // Return-to-top animation state
  let returnStartY = 0;
  let returnStartTime = 0;

  function getMaxScroll() {
    const doc = document.documentElement;
    return Math.max(0, doc.scrollHeight - window.innerHeight);
  }

  function setScrollInstant(y) {
    // Use behavior: "instant" so <html class="scroll-smooth"> never fights per-frame rAF updates.
    window.scrollTo({ top: y, left: 0, behavior: "instant" });
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function isEntranceClosed() {
    // Detect if the entrance gate overlay is still visible/blocking the hero
    const gate = document.querySelector('[role="dialog"][aria-label*="entrance" i], .gate-intro, .entrance-gate');
    if (!gate) return false;
    const style = window.getComputedStyle(gate);
    return style.display !== "none" && style.visibility !== "hidden" && parseFloat(style.opacity) > 0.1;
  }

  function tick(now) {
    if (pausedByUser || document.hidden) {
      rafId = null;
      return;
    }

    if (!lastTime) lastTime = now;
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;

    if (phase === "scrolling") {
      const maxScroll = getMaxScroll();
      if (maxScroll <= 10) {
        rafId = requestAnimationFrame(tick);
        return;
      }

      // Sync if external scroll (e.g. Scroll button) moved significantly
      if (Math.abs(window.scrollY - virtualY) > 24) {
        virtualY = window.scrollY;
      }

      virtualY += SCROLL_SPEED_PX_PER_SEC * dt;

      if (virtualY >= maxScroll) {
        virtualY = maxScroll;
        setScrollInstant(virtualY);
        phase = "pause-bottom";
        clearTimeout(phaseTimer);
        phaseTimer = setTimeout(() => {
          if (pausedByUser) return;
          phase = "returning";
          returnStartY = window.scrollY;
          returnStartTime = performance.now();
          lastTime = 0;
          if (!rafId) rafId = requestAnimationFrame(tick);
        }, PAUSE_AT_EDGE_MS);
        rafId = null;
        return;
      }

      setScrollInstant(virtualY);
    } else if (phase === "returning") {
      const elapsed = now - returnStartTime;
      const progress = Math.min(1, elapsed / RETURN_TO_TOP_MS);
      const eased = easeInOutCubic(progress);
      virtualY = returnStartY * (1 - eased);
      setScrollInstant(virtualY);

      if (progress >= 1) {
        virtualY = 0;
        setScrollInstant(0);
        phase = "pause-top";
        clearTimeout(phaseTimer);
        phaseTimer = setTimeout(() => {
          if (pausedByUser) return;
          phase = "scrolling";
          lastTime = 0;
          if (!rafId) rafId = requestAnimationFrame(tick);
        }, PAUSE_AT_EDGE_MS);
        rafId = null;
        return;
      }
    }

    rafId = requestAnimationFrame(tick);
  }

  function startScrolling() {
    if (started) return;
    started = true;
    virtualY = window.scrollY;
    phase = "scrolling";
    lastTime = 0;
    if (!rafId && !pausedByUser) {
      rafId = requestAnimationFrame(tick);
    }
  }

  function pauseForUserInteraction() {
    pausedByUser = true;
    clearTimeout(phaseTimer);
    clearTimeout(resumeTimer);
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }

    resumeTimer = setTimeout(() => {
      pausedByUser = false;
      if (!started) {
        if (!isEntranceClosed()) startScrolling();
        return;
      }
      virtualY = window.scrollY;
      phase = virtualY >= getMaxScroll() - 2 ? "pause-bottom" : "scrolling";
      if (phase === "pause-bottom") {
        phaseTimer = setTimeout(() => {
          if (pausedByUser) return;
          phase = "returning";
          returnStartY = window.scrollY;
          returnStartTime = performance.now();
          lastTime = 0;
          if (!rafId) rafId = requestAnimationFrame(tick);
        }, PAUSE_AT_EDGE_MS);
      } else {
        lastTime = 0;
        if (!rafId) rafId = requestAnimationFrame(tick);
      }
    }, RESUME_AFTER_IDLE_MS);
  }

  // Pause on any manual user interaction
  const userEvents = ["wheel", "touchstart", "pointerdown", "mousedown"];
  userEvents.forEach((evt) => {
    window.addEventListener(evt, pauseForUserInteraction, { passive: true });
  });

  window.addEventListener("keydown", (e) => {
    const scrollKeys = ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "];
    if (scrollKeys.includes(e.key)) {
      pauseForUserInteraction();
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && started && !pausedByUser && (phase === "scrolling" || phase === "returning")) {
      lastTime = 0;
      if (!rafId) rafId = requestAnimationFrame(tick);
    }
  });

  // Wait until the entrance gate is opened before starting auto-scroll
  function waitForGateOpen() {
    if (!isEntranceClosed()) {
      setTimeout(() => {
        if (!pausedByUser) startScrolling();
      }, PAUSE_AFTER_OPEN_MS);
      return;
    }

    const observer = new MutationObserver(() => {
      if (!isEntranceClosed()) {
        observer.disconnect();
        setTimeout(() => {
          if (!pausedByUser) startScrolling();
        }, PAUSE_AFTER_OPEN_MS);
      }
    });

    observer.observe(document.body, {
      attributes: true,
      childList: true,
      subtree: true,
      attributeFilter: ["class", "style", "aria-hidden"],
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", waitForGateOpen);
  } else {
    waitForGateOpen();
  }
})();
