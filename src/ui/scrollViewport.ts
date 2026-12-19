/**
 * Phase 12 WP12.4 — Scroll viewport clipping guard.
 *
 * Modal lists (Job Board rows, Drivers & Dispatch cards, 3D Configurator option
 * cards) use `overflow-y:auto` + bottom spacer/padding + alpha fade masks AND
 * this small DOM helper hides any row/card that currently straddles the scroll
 * viewport's top/bottom edge by more than `tolerancePx`, so no visible Chinese
 * or English glyph line is ever sliced horizontally through mid-height.
 */

export interface ScrollItemRect {
  readonly top: number;
  readonly bottom: number;
}

export interface ClippedItemResult {
  readonly hidden: number[];
  readonly visible: number;
}

/**
 * Pure layout evaluator: returns item indexes crossing the viewport edges.
 * An item is "clipped" only when it intersects the viewport AND extends past
 * the bottom/top edge by more than `tolerancePx` (items entirely outside are
 * already scrolled away and remain untouched).
 */
export function computeClippedScrollItems(
  items: readonly ScrollItemRect[],
  viewportTop: number,
  viewportBottom: number,
  tolerancePx = 1.0,
): ClippedItemResult {
  const hidden: number[] = [];
  let visible = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const height = it.bottom - it.top;
    if (height <= 0) continue;
    const intersects = it.bottom > viewportTop + tolerancePx && it.top < viewportBottom - tolerancePx;
    if (!intersects) continue;
    const clippedTop = it.top < viewportTop - tolerancePx;
    const clippedBottom = it.bottom > viewportBottom + tolerancePx;
    if (clippedTop || clippedBottom) hidden.push(i);
    else visible++;
  }
  return { hidden, visible };
}

export interface ScrollClipGuard {
  update(): ClippedItemResult;
  destroy(): void;
}

/** Attach a scroll/resize clipping guard to a scroll container. */
export function installScrollClipGuard(container: HTMLElement | null, itemSelector: string): ScrollClipGuard {
  if (!container) return { update: () => ({ hidden: [], visible: 0 }), destroy: () => undefined };
  const update = (): ClippedItemResult => {
    const box = container.getBoundingClientRect();
    const items = Array.from(container.querySelectorAll<HTMLElement>(itemSelector));
    const rects = items.map((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom };
    });
    const result = computeClippedScrollItems(rects, box.top, box.bottom, 1.0);
    // Never hide a tall scroll-owning row/card that is taller than the viewport itself:
    // it legitimately spans the viewport while the user scrolls through its content.
    const viewportH = box.height;
    const hiddenSet = new Set(
      result.hidden.filter((idx) => {
        const h = rects[idx].bottom - rects[idx].top;
        return h <= Math.max(40, viewportH - 8);
      }),
    );
    // Do not hide when the container itself is not visible (modal closed).
    const modalVisible = box.height > 20 && box.width > 20;
    items.forEach((el, idx) => {
      if (modalVisible && hiddenSet.has(idx)) el.setAttribute("data-clip-hidden", "1");
      else el.removeAttribute("data-clip-hidden");
    });
    return { hidden: [...hiddenSet], visible: result.visible };
  };
  let raf = 0;
  const schedule = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      update();
    });
  };
  container.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule, { passive: true });
  // Defer first pass until after layout settles.
  requestAnimationFrame(update);
  return {
    update,
    destroy: () => {
      if (raf) cancelAnimationFrame(raf);
      container.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      container.querySelectorAll<HTMLElement>(itemSelector).forEach((el) => el.removeAttribute("data-clip-hidden"));
    },
  };
}

export const SCROLL_CLIP_CSS = `
[data-clip-hidden="1"]{visibility:hidden!important}
`;
