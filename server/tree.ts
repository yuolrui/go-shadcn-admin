import type { MenuRecord, MenuTreeNode } from './types.ts';

export function buildMenuTree(menus: MenuRecord[], parentId = 0): MenuTreeNode[] {
  return menus
    .filter((m) => m.parentId === parentId)
    .sort((a, b) => a.sort - b.sort || a.id - b.id)
    .map((m) => ({
      ...m,
      children: buildMenuTree(menus, m.id),
    }));
}

export function collectDescendantIds(menus: MenuRecord[], rootId: number): Set<number> {
  const result = new Set<number>([rootId]);
  let added = true;
  while (added) {
    added = false;
    for (const menu of menus) {
      if (result.has(menu.parentId) && !result.has(menu.id)) {
        result.add(menu.id);
        added = true;
      }
    }
  }
  return result;
}
