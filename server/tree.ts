import type { DeptRecord, DeptTreeNode, MenuRecord, MenuTreeNode } from './types.ts';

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

export function buildDeptTree(
  depts: DeptRecord[],
  parentId = 0,
  userCounts?: Map<number, number>,
): DeptTreeNode[] {
  const activeDepts = depts.filter((d) => !d.deletedAt);
  const build = (pid: number): DeptTreeNode[] =>
    activeDepts
      .filter((d) => d.parentId === pid)
      .sort((a, b) => a.sort - b.sort || a.id - b.id)
      .map((d) => {
        const children = build(d.id);
        const directCount = userCounts?.get(d.id) ?? 0;
        const subtreeCount =
          directCount + children.reduce((sum, child) => sum + (child.totalUserCount ?? 0), 0);
        return {
          ...d,
          userCount: directCount,
          totalUserCount: subtreeCount,
          children,
        };
      });
  return build(parentId);
}

export function collectDeptDescendantIds(depts: DeptRecord[], rootId: number): Set<number> {
  const activeDepts = depts.filter((d) => !d.deletedAt);
  const result = new Set<number>([rootId]);
  let added = true;
  while (added) {
    added = false;
    for (const dept of activeDepts) {
      if (result.has(dept.parentId) && !result.has(dept.id)) {
        result.add(dept.id);
        added = true;
      }
    }
  }
  return result;
}
