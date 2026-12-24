package handler

import (
	"net/http"
	"strconv"
	"strings"
	"time"

	"go-admin/internal/middleware"
	"go-admin/internal/model"
	"go-admin/internal/service"
	"go-admin/pkg/response"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type noticeRequest struct {
	Title         string  `json:"title" binding:"required,min=2,max=120"`
	Content       string  `json:"content" binding:"required,max=5000"`
	Type          string  `json:"type" binding:"required,oneof=notice announcement alert"`
	Level         string  `json:"level" binding:"required,oneof=normal important urgent"`
	TargetType    string  `json:"targetType" binding:"required,oneof=all dept"`
	TargetDeptIDs []int64 `json:"targetDeptIds"`
	Status        *int16  `json:"status"`
}

type noticeDTO struct {
	ID              int64    `json:"id"`
	Title           string   `json:"title"`
	Content         string   `json:"content"`
	Type            string   `json:"type"`
	Level           string   `json:"level"`
	TargetType      string   `json:"targetType"`
	TargetDeptIDs   []int64  `json:"targetDeptIds"`
	TargetDeptNames []string `json:"targetDeptNames"`
	Status          int16    `json:"status"`
	PublisherID     int64    `json:"publisherId"`
	PublisherName   string   `json:"publisherName"`
	PublishedAt     *string  `json:"publishedAt"`
	ReadCount       int      `json:"readCount"`
	TotalCount      int      `json:"totalCount"`
	IsRead          bool     `json:"isRead"`
	CreatedAt       string   `json:"createdAt"`
	UpdatedAt       string   `json:"updatedAt"`
}

func (h *Handlers) expandDeptIDs(depts []model.Department, rootIDs []int64) map[int64]bool {
	expanded := make(map[int64]bool)
	for _, rid := range rootIDs {
		for id := range service.CollectDeptDescendantIDs(depts, rid) {
			expanded[id] = true
		}
	}
	return expanded
}

func (h *Handlers) canUserSeeNotice(notice model.Notice, targetDeptIDs []int64, allDepts []model.Department, auth *service.AuthContext) bool {
	if notice.Status != 1 {
		return false
	}
	if auth.IsSuperAdmin || notice.TargetType == "all" {
		return true
	}
	if auth.User.DeptID == nil {
		return false
	}
	expanded := h.expandDeptIDs(allDepts, targetDeptIDs)
	return expanded[*auth.User.DeptID]
}

func (h *Handlers) serializeNotices(notices []model.Notice, viewerID int64) []noticeDTO {
	if len(notices) == 0 {
		return []noticeDTO{}
	}
	noticeIDs := make([]int64, 0, len(notices))
	for _, n := range notices {
		noticeIDs = append(noticeIDs, n.ID)
	}

	var allDepts []model.Department
	h.DB.Find(&allDepts)
	deptNameMap := make(map[int64]string, len(allDepts))
	for _, d := range allDepts {
		deptNameMap[d.ID] = d.DeptName
	}

	var nds []model.NoticeDepartment
	h.DB.Where("notice_id IN ?", noticeIDs).Find(&nds)
	targetDeptMap := make(map[int64][]int64)
	for _, nd := range nds {
		targetDeptMap[nd.NoticeID] = append(targetDeptMap[nd.NoticeID], nd.DeptID)
	}

	var activeUsers []model.User
	h.DB.Select("id, dept_id").Where("status = 1").Find(&activeUsers)

	var reads []model.NoticeRead
	h.DB.Where("notice_id IN ?", noticeIDs).Find(&reads)
	readByNotice := make(map[int64]map[int64]bool)
	for _, r := range reads {
		if readByNotice[r.NoticeID] == nil {
			readByNotice[r.NoticeID] = make(map[int64]bool)
		}
		readByNotice[r.NoticeID][r.UserID] = true
	}

	out := make([]noticeDTO, 0, len(notices))
	for _, n := range notices {
		deptIDs := targetDeptMap[n.ID]
		if deptIDs == nil {
			deptIDs = []int64{}
		}
		deptNames := make([]string, 0, len(deptIDs))
		for _, did := range deptIDs {
			if name, ok := deptNameMap[did]; ok {
				deptNames = append(deptNames, name)
			}
		}

		var expanded map[int64]bool
		if n.TargetType == "dept" {
			expanded = h.expandDeptIDs(allDepts, deptIDs)
		}
		audience := make(map[int64]bool)
		for _, u := range activeUsers {
			if n.TargetType == "all" || (u.DeptID != nil && expanded[*u.DeptID]) {
				audience[u.ID] = true
			}
		}
		readSet := readByNotice[n.ID]
		readCount := 0
		for uid := range readSet {
			if audience[uid] {
				readCount++
			}
		}

		var pubAt *string
		if n.PublishedAt != nil {
			s := n.PublishedAt.UTC().Format(time.RFC3339)
			pubAt = &s
		}

		out = append(out, noticeDTO{
			ID:              n.ID,
			Title:           n.Title,
			Content:         n.Content,
			Type:            n.Type,
			Level:           n.Level,
			TargetType:      n.TargetType,
			TargetDeptIDs:   deptIDs,
			TargetDeptNames: deptNames,
			Status:          n.Status,
			PublisherID:     n.PublisherID,
			PublisherName:   n.PublisherName,
			PublishedAt:     pubAt,
			ReadCount:       readCount,
			TotalCount:      len(audience),
			IsRead:          readSet[viewerID],
			CreatedAt:       n.CreatedAt.UTC().Format(time.RFC3339),
			UpdatedAt:       n.UpdatedAt.UTC().Format(time.RFC3339),
		})
	}
	return out
}

func (h *Handlers) InboxNotices(c *gin.Context) {
	auth := middleware.GetAuth(c)
	limit, _ := strconv.Atoi(c.DefaultQuery("limit", "20"))
	if limit < 1 {
		limit = 20
	}
	if limit > 50 {
		limit = 50
	}

	var allDepts []model.Department
	h.DB.Find(&allDepts)
	var published []model.Notice
	h.DB.Where("status = 1").Order("COALESCE(published_at, created_at) DESC, id DESC").Find(&published)

	var nds []model.NoticeDepartment
	h.DB.Find(&nds)
	targetMap := make(map[int64][]int64)
	for _, nd := range nds {
		targetMap[nd.NoticeID] = append(targetMap[nd.NoticeID], nd.DeptID)
	}

	var visible []model.Notice
	for _, n := range published {
		if h.canUserSeeNotice(n, targetMap[n.ID], allDepts, auth) {
			visible = append(visible, n)
		}
	}

	var userReads []model.NoticeRead
	h.DB.Where("user_id = ?", auth.User.ID).Find(&userReads)
	readSet := make(map[int64]bool, len(userReads))
	for _, r := range userReads {
		readSet[r.NoticeID] = true
	}

	unreadCount := 0
	for _, n := range visible {
		if !readSet[n.ID] {
			unreadCount++
		}
	}
	totalVisible := len(visible)
	if totalVisible > limit {
		visible = visible[:limit]
	}

	response.OK(c, gin.H{
		"unreadCount": unreadCount,
		"total":       totalVisible,
		"items":       h.serializeNotices(visible, auth.User.ID),
	})
}

func (h *Handlers) ReadAllNotices(c *gin.Context) {
	auth := middleware.GetAuth(c)
	var allDepts []model.Department
	h.DB.Find(&allDepts)
	var published []model.Notice
	h.DB.Where("status = 1").Find(&published)
	var nds []model.NoticeDepartment
	h.DB.Find(&nds)
	targetMap := make(map[int64][]int64)
	for _, nd := range nds {
		targetMap[nd.NoticeID] = append(targetMap[nd.NoticeID], nd.DeptID)
	}

	var userReads []model.NoticeRead
	h.DB.Where("user_id = ?", auth.User.ID).Find(&userReads)
	readSet := make(map[int64]bool, len(userReads))
	for _, r := range userReads {
		readSet[r.NoticeID] = true
	}

	now := time.Now().UTC()
	var toInsert []model.NoticeRead
	for _, n := range published {
		if h.canUserSeeNotice(n, targetMap[n.ID], allDepts, auth) && !readSet[n.ID] {
			toInsert = append(toInsert, model.NoticeRead{
				NoticeID: n.ID,
				UserID:   auth.User.ID,
				ReadAt:   now,
			})
		}
	}
	if len(toInsert) > 0 {
		_ = h.DB.Clauses(clause.OnConflict{DoNothing: true}).Create(&toInsert).Error
	}
	c.JSON(http.StatusOK, response.Envelope{
		Code: 200,
		Msg:  "已全部标为已读",
		Data: gin.H{"markedCount": len(toInsert)},
	})
}

func (h *Handlers) ReadNotice(c *gin.Context) {
	auth := middleware.GetAuth(c)
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, 400, "无效的公告 ID")
		return
	}
	var notice model.Notice
	if err := h.DB.First(&notice, id).Error; err != nil {
		response.Fail(c, 404, "公告不存在或无权查看")
		return
	}
	var allDepts []model.Department
	h.DB.Find(&allDepts)
	var nds []model.NoticeDepartment
	h.DB.Where("notice_id = ?", id).Find(&nds)
	var deptIDs []int64
	for _, nd := range nds {
		deptIDs = append(deptIDs, nd.DeptID)
	}
	if !h.canUserSeeNotice(notice, deptIDs, allDepts, auth) {
		response.Fail(c, 404, "公告不存在或无权查看")
		return
	}

	_ = h.DB.Clauses(clause.OnConflict{DoNothing: true}).Create(&model.NoticeRead{
		NoticeID: id,
		UserID:   auth.User.ID,
		ReadAt:   time.Now().UTC(),
	}).Error

	c.JSON(http.StatusOK, response.Envelope{
		Code: 200,
		Msg:  "已标记为已读",
		Data: h.serializeNotices([]model.Notice{notice}, auth.User.ID)[0],
	})
}

func (h *Handlers) ListNotices(c *gin.Context) {
	auth := middleware.GetAuth(c)
	page, pageSize := parsePagination(c)
	q := h.DB.Model(&model.Notice{})

	if kw := strings.TrimSpace(c.Query("keyword")); kw != "" {
		like := "%" + kw + "%"
		q = q.Where("title ILIKE ? OR content ILIKE ?", like, like)
	}
	if t := strings.TrimSpace(c.Query("type")); t != "" {
		q = q.Where("type = ?", t)
	}
	if lvl := strings.TrimSpace(c.Query("level")); lvl != "" {
		q = q.Where("level = ?", lvl)
	}
	if st := strings.TrimSpace(c.Query("status")); st == "0" || st == "1" {
		q = q.Where("status = ?", st)
	}

	var total int64
	if err := q.Count(&total).Error; err != nil {
		response.Fail(c, 500, "统计公告失败")
		return
	}
	var list []model.Notice
	if err := q.Order("id DESC").Offset((page - 1) * pageSize).Limit(pageSize).Find(&list).Error; err != nil {
		response.Fail(c, 500, "查询公告列表失败")
		return
	}
	response.OKPage(c, h.serializeNotices(list, auth.User.ID), total)
}

func (h *Handlers) CreateNotice(c *gin.Context) {
	auth := middleware.GetAuth(c)
	var req noticeRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, 400, "公告参数校验失败")
		return
	}

	var validDeptIDs []int64
	if req.TargetType == "dept" {
		if len(req.TargetDeptIDs) > 0 {
			var validDepts []model.Department
			h.DB.Where("id IN ?", req.TargetDeptIDs).Find(&validDepts)
			for _, d := range validDepts {
				validDeptIDs = append(validDeptIDs, d.ID)
			}
		}
		if len(validDeptIDs) == 0 {
			response.Fail(c, 400, "指定部门发布时至少需选择一个有效部门")
			return
		}
	}

	finalStatus := int16(0)
	if req.Status != nil && *req.Status == 1 && auth.HasPermission("system:notice:publish") {
		finalStatus = 1
	}
	now := time.Now().UTC()
	var pubAt *time.Time
	if finalStatus == 1 {
		pubAt = &now
	}
	pubName := auth.User.Nickname
	if pubName == "" {
		pubName = auth.User.Username
	}

	created := model.Notice{
		Title:         strings.TrimSpace(req.Title),
		Content:       strings.TrimSpace(req.Content),
		Type:          req.Type,
		Level:         req.Level,
		TargetType:    req.TargetType,
		Status:        finalStatus,
		PublisherID:   auth.User.ID,
		PublisherName: pubName,
		PublishedAt:   pubAt,
	}

	if err := h.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(&created).Error; err != nil {
			return err
		}
		for _, did := range validDeptIDs {
			if err := tx.Create(&model.NoticeDepartment{NoticeID: created.ID, DeptID: did}).Error; err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		response.Fail(c, 500, "保存公告失败")
		return
	}

	msg := "公告草稿已保存"
	if finalStatus == 1 {
		msg = "公告已发布"
	}
	c.JSON(http.StatusOK, response.Envelope{
		Code: 200,
		Msg:  msg,
		Data: h.serializeNotices([]model.Notice{created}, auth.User.ID)[0],
	})
}

func (h *Handlers) UpdateNotice(c *gin.Context) {
	auth := middleware.GetAuth(c)
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, 400, "无效的公告 ID")
		return
	}
	var req noticeRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, 400, "公告参数校验失败")
		return
	}
	var notice model.Notice
	if err := h.DB.First(&notice, id).Error; err != nil {
		response.Fail(c, 404, "公告不存在")
		return
	}

	var validDeptIDs []int64
	if req.TargetType == "dept" {
		if len(req.TargetDeptIDs) > 0 {
			var validDepts []model.Department
			h.DB.Where("id IN ?", req.TargetDeptIDs).Find(&validDepts)
			for _, d := range validDepts {
				validDeptIDs = append(validDeptIDs, d.ID)
			}
		}
		if len(validDeptIDs) == 0 {
			response.Fail(c, 400, "指定部门发布时至少需选择一个有效部门")
			return
		}
	}

	notice.Title = strings.TrimSpace(req.Title)
	notice.Content = strings.TrimSpace(req.Content)
	notice.Type = req.Type
	notice.Level = req.Level
	notice.TargetType = req.TargetType

	if err := h.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Save(&notice).Error; err != nil {
			return err
		}
		if err := tx.Where("notice_id = ?", id).Delete(&model.NoticeDepartment{}).Error; err != nil {
			return err
		}
		for _, did := range validDeptIDs {
			if err := tx.Create(&model.NoticeDepartment{NoticeID: id, DeptID: did}).Error; err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		response.Fail(c, 500, "更新公告失败")
		return
	}

	c.JSON(http.StatusOK, response.Envelope{
		Code: 200,
		Msg:  "公告已更新",
		Data: h.serializeNotices([]model.Notice{notice}, auth.User.ID)[0],
	})
}

func (h *Handlers) ToggleNoticeStatus(c *gin.Context) {
	auth := middleware.GetAuth(c)
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, 400, "无效的公告 ID")
		return
	}
	var req struct {
		Status *int16 `json:"status" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || (*req.Status != 0 && *req.Status != 1) {
		response.Fail(c, 400, "状态参数不合法")
		return
	}
	var notice model.Notice
	if err := h.DB.First(&notice, id).Error; err != nil {
		response.Fail(c, 404, "公告不存在")
		return
	}
	notice.Status = *req.Status
	if notice.Status == 1 {
		now := time.Now().UTC()
		notice.PublishedAt = &now
		notice.PublisherID = auth.User.ID
		if auth.User.Nickname != "" {
			notice.PublisherName = auth.User.Nickname
		} else {
			notice.PublisherName = auth.User.Username
		}
	}
	if err := h.DB.Save(&notice).Error; err != nil {
		response.Fail(c, 500, "更新公告状态失败")
		return
	}
	msg := "公告已撤回为草稿"
	if notice.Status == 1 {
		msg = "公告已发布"
	}
	h.WebhookSvc.DispatchEvent("notice.published", gin.H{
		"id":         notice.ID,
		"title":      notice.Title,
		"status":     notice.Status,
		"level":      notice.Level,
		"targetType": notice.TargetType,
	}, auth.User.Username)
	c.JSON(http.StatusOK, response.Envelope{
		Code: 200,
		Msg:  msg,
		Data: h.serializeNotices([]model.Notice{notice}, auth.User.ID)[0],
	})
}

func (h *Handlers) DeleteNotice(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		response.Fail(c, 400, "无效的公告 ID")
		return
	}
	var notice model.Notice
	if err := h.DB.First(&notice, id).Error; err != nil {
		response.Fail(c, 404, "公告不存在")
		return
	}
	if err := h.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("notice_id = ?", id).Delete(&model.NoticeRead{}).Error; err != nil {
			return err
		}
		return tx.Delete(&notice).Error
	}); err != nil {
		response.Fail(c, 500, "删除公告失败")
		return
	}
	response.OK(c, nil)
}
