package service

import (
	"sort"

	"go-admin/internal/model"
)

type MenuTreeNode struct {
	model.Menu
	Children []MenuTreeNode `json:"children"`
}

type DeptTreeNode struct {
	model.Department
	UserCount      int            `json:"userCount"`
	TotalUserCount int            `json:"totalUserCount"`
	Children       []DeptTreeNode `json:"children"`
}

func BuildMenuTree(menus []model.Menu, parentID int64) []MenuTreeNode {
	var filtered []model.Menu
	for _, m := range menus {
		if m.ParentID == parentID {
			filtered = append(filtered, m)
		}
	}
	sort.Slice(filtered, func(i, j int) bool {
		if filtered[i].Sort != filtered[j].Sort {
			return filtered[i].Sort < filtered[j].Sort
		}
		return filtered[i].ID < filtered[j].ID
	})
	nodes := make([]MenuTreeNode, 0, len(filtered))
	for _, m := range filtered {
		nodes = append(nodes, MenuTreeNode{
			Menu:     m,
			Children: BuildMenuTree(menus, m.ID),
		})
	}
	return nodes
}

func CollectMenuDescendantIDs(menus []model.Menu, rootID int64) map[int64]bool {
	result := map[int64]bool{rootID: true}
	changed := true
	for changed {
		changed = false
		for _, m := range menus {
			if result[m.ParentID] && !result[m.ID] {
				result[m.ID] = true
				changed = true
			}
		}
	}
	return result
}

func BuildDeptTree(depts []model.Department, parentID int64, userCounts map[int64]int) []DeptTreeNode {
	var filtered []model.Department
	for _, d := range depts {
		if d.ParentID == parentID {
			filtered = append(filtered, d)
		}
	}
	sort.Slice(filtered, func(i, j int) bool {
		if filtered[i].Sort != filtered[j].Sort {
			return filtered[i].Sort < filtered[j].Sort
		}
		return filtered[i].ID < filtered[j].ID
	})
	nodes := make([]DeptTreeNode, 0, len(filtered))
	for _, d := range filtered {
		children := BuildDeptTree(depts, d.ID, userCounts)
		direct := 0
		if userCounts != nil {
			direct = userCounts[d.ID]
		}
		total := direct
		for _, c := range children {
			total += c.TotalUserCount
		}
		nodes = append(nodes, DeptTreeNode{
			Department:     d,
			UserCount:      direct,
			TotalUserCount: total,
			Children:       children,
		})
	}
	return nodes
}

func CollectDeptDescendantIDs(depts []model.Department, rootID int64) map[int64]bool {
	result := map[int64]bool{rootID: true}
	changed := true
	for changed {
		changed = false
		for _, d := range depts {
			if result[d.ParentID] && !result[d.ID] {
				result[d.ID] = true
				changed = true
			}
		}
	}
	return result
}
