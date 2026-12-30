// Each panel owns its hidden state and its permissions. This layer only
// chooses which areas are on screen, using a separate attribute. Offstage areas
// leave the tab order. No value, file, grant or approval changes here.
export function stage(root: Element, shown?: readonly Element[]) {
  const offstage = new Set<Element>();
  function visit(parent: Element, areas: readonly Element[]) {
    for (const child of Array.from(parent.children)) {
      if (areas.includes(child)) continue;
      const inside = areas.filter(area => child.contains(area));
      if (inside.length) visit(child, inside);
      else offstage.add(child);
    }
  }
  if (shown) visit(root, shown);
  for (const node of Array.from(root.querySelectorAll("[data-offstage]"))) {
    if (!offstage.has(node)) node.removeAttribute("data-offstage");
  }
  for (const node of offstage) {
    if (!node.hasAttribute("data-offstage")) node.setAttribute("data-offstage", "");
  }
}
