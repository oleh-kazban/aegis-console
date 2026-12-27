/** Ref callback: a focused control that disappears hands focus to its focusable parent. */
export function focusParentOnRemove(node: HTMLElement | null) {
  if (!node) return;
  return () => {
    if (document.activeElement === node) {
      node.parentElement?.closest<HTMLElement>('[tabindex="-1"]')?.focus();
    }
  };
}
