package service

import (
	"strings"

	"go-admin/internal/model"

	"gorm.io/gorm"
)

var dataScopeLabels = map[string]string{
	model.ScopeAll:          "全部数据",
	model.ScopeDeptAndChild: "本部门及下级",
	model.ScopeDept:         "仅本部门",
	model.ScopeSelf:         "仅本人",
	model.ScopeCustom:       "自定义部门",
}

type EffectiveDataScope struct {
	IsAll          bool
	Scopes         []string
	AllowedDeptIDs map[int64]bool
	IncludeSelf    bool
	SummaryLabel   string
}

type DataScopeDTO struct {
	IsAll          bool     `json:"isAll"`
	Scopes         []string `json:"scopes"`
	AllowedDeptIDs []int64  `json:"allowedDeptIds"`
	IncludeSelf    bool     `json:"includeSelf"`
	SummaryLabel   string   `json:"summaryLabel"`
}

func (s EffectiveDataScope) ToDTO() DataScopeDTO {
	ids := make([]int64, 0, len(s.AllowedDeptIDs))
	for id := range s.AllowedDeptIDs {
		ids = append(ids, id)
	}
	return DataScopeDTO{
		IsAll:          s.IsAll,
		Scopes:         s.Scopes,
		AllowedDeptIDs: ids,
		IncludeSelf:    s.IncludeSelf,
		SummaryLabel:   s.SummaryLabel,
	}
}

func (s EffectiveDataScope) CanAccessUser(callerID int64, target model.User) bool {
	if s.IsAll {
		return true
	}
	if s.IncludeSelf && target.ID == callerID {
		return true
	}
	if target.DeptID != nil && s.AllowedDeptIDs[*target.DeptID] {
		return true
	}
	return false
}

func (s EffectiveDataScope) CanAccessDeptID(deptID *int64) bool {
	if s.IsAll {
		return true
	}
	if deptID == nil {
		return false
	}
	return s.AllowedDeptIDs[*deptID]
}

func ComputeEffectiveDataScope(db *gorm.DB, user model.User, roles []model.Role, isSuperAdmin bool) EffectiveDataScope {
	if isSuperAdmin {
		return EffectiveDataScope{
			IsAll:          true,
			Scopes:         []string{model.ScopeAll},
			AllowedDeptIDs: map[int64]bool{},
			IncludeSelf:    true,
			SummaryLabel:   dataScopeLabels[model.ScopeAll],
		}
	}
	for _, r := range roles {
		if r.DataScope == model.ScopeAll {
			return EffectiveDataScope{
				IsAll:          true,
				Scopes:         []string{model.ScopeAll},
				AllowedDeptIDs: map[int64]bool{},
				IncludeSelf:    true,
				SummaryLabel:   dataScopeLabels[model.ScopeAll],
			}
		}
	}

	var activeDepts []model.Department
	db.Find(&activeDepts)
	activeDeptMap := make(map[int64]bool, len(activeDepts))
	for _, d := range activeDepts {
		activeDeptMap[d.ID] = true
	}

	var roleIDs []int64
	for _, r := range roles {
		roleIDs = append(roleIDs, r.ID)
	}
	var customBindings []model.RoleDepartment
	if len(roleIDs) > 0 {
		db.Where("role_id IN ?", roleIDs).Find(&customBindings)
	}
	customByRole := make(map[int64][]int64)
	for _, b := range customBindings {
		customByRole[b.RoleID] = append(customByRole[b.RoleID], b.DeptID)
	}

	scopeSeen := make(map[string]bool)
	var scopes []string
	allowedDeptIDs := make(map[int64]bool)
	includeSelf := false

	for _, r := range roles {
		if !scopeSeen[r.DataScope] {
			scopeSeen[r.DataScope] = true
			scopes = append(scopes, r.DataScope)
		}
		switch r.DataScope {
		case model.ScopeDeptAndChild:
			if user.DeptID != nil && activeDeptMap[*user.DeptID] {
				for id := range CollectDeptDescendantIDs(activeDepts, *user.DeptID) {
					allowedDeptIDs[id] = true
				}
			}
		case model.ScopeDept:
			if user.DeptID != nil && activeDeptMap[*user.DeptID] {
				allowedDeptIDs[*user.DeptID] = true
			}
		case model.ScopeCustom:
			for _, id := range customByRole[r.ID] {
				if activeDeptMap[id] {
					allowedDeptIDs[id] = true
				}
			}
		case model.ScopeSelf:
			includeSelf = true
		}
	}

	var labels []string
	for _, sc := range scopes {
		if lbl, ok := dataScopeLabels[sc]; ok {
			labels = append(labels, lbl)
		}
	}
	summary := "未配置范围"
	if len(labels) > 0 {
		summary = strings.Join(labels, " / ")
	}

	return EffectiveDataScope{
		IsAll:          false,
		Scopes:         scopes,
		AllowedDeptIDs: allowedDeptIDs,
		IncludeSelf:    includeSelf,
		SummaryLabel:   summary,
	}
}
