package handler

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"go-admin/internal/middleware"
	"go-admin/internal/model"
	"go-admin/internal/service"
	"go-admin/pkg/response"

	"github.com/gin-gonic/gin"
)

type JobDTO struct {
	model.ScheduledJob
	NextRunAt *string `json:"nextRunAt"`
}

func serializeJobDTO(job model.ScheduledJob, now time.Time) JobDTO {
	var next *string
	if job.Status == 1 {
		next = service.ComputeNextRun(job.CronExpr, now)
	}
	return JobDTO{
		ScheduledJob: job,
		NextRunAt:    next,
	}
}

type jobRequest struct {
	JobName      string `json:"jobName"`
	JobGroup     string `json:"jobGroup"`
	InvokeTarget string `json:"invokeTarget"`
	CronExpr     string `json:"cronExpr"`
	Status       *int16 `json:"status"`
	Remark       string `json:"remark"`
}

func validateJobReq(req *jobRequest) (name, group, target, cronExpr string, status int16, remark, errMsg string) {
	name = strings.TrimSpace(req.JobName)
	if len([]rune(name)) < 2 || len([]rune(name)) > 60 {
		return "", "", "", "", 0, "", "任务名称长度需在 2-60 字之间"
	}
	group = strings.TrimSpace(req.JobGroup)
	if group == "" {
		group = "system"
	}
	if group != "system" && group != "security" && group != "audit" && group != "notify" {
		return "", "", "", "", 0, "", "任务分组不合法"
	}
	target = strings.TrimSpace(req.InvokeTarget)
	if !service.IsValidJobTarget(target) {
		return "", "", "", "", 0, "", "仅允许选择系统内置的安全任务处理器"
	}
	cronExpr = strings.TrimSpace(req.CronExpr)
	if !service.IsValidCronExpr(cronExpr) {
		return "", "", "", "", 0, "", "Cron 表达式无效（标准 5 段格式：分 时 日 月 周，示例：*/15 * * * *）"
	}
	status = 1
	if req.Status != nil {
		if *req.Status != 0 && *req.Status != 1 {
			return "", "", "", "", 0, "", "状态参数不合法"
		}
		status = *req.Status
	}
	remark = strings.TrimSpace(req.Remark)
	if len([]rune(remark)) > 200 {
		return "", "", "", "", 0, "", "备注长度不能超过 200 字"
	}
	return name, group, target, cronExpr, status, remark, ""
}

func (h *Handlers) JobStats(c *gin.Context) {
	var totalJobs, activeJobs, pausedJobs int64
	h.DB.Model(&model.ScheduledJob{}).Count(&totalJobs)
	h.DB.Model(&model.ScheduledJob{}).Where("status = 1").Count(&activeJobs)
	h.DB.Model(&model.ScheduledJob{}).Where("status = 0").Count(&pausedJobs)

	todayStart := time.Now().UTC().Truncate(24 * time.Hour)
	var todayRuns, todayFailed int64
	h.DB.Model(&model.JobLog{}).Where("executed_at >= ?", todayStart).Count(&todayRuns)
	h.DB.Model(&model.JobLog{}).Where("executed_at >= ? AND status = ?", todayStart, "failed").Count(&todayFailed)

	response.OK(c, gin.H{
		"totalJobs":   totalJobs,
		"activeJobs":  activeJobs,
		"pausedJobs":  pausedJobs,
		"todayRuns":   todayRuns,
		"todayFailed": todayFailed,
		"targets":     service.JobTargets,
	})
}

func (h *Handlers) ListJobLogs(c *gin.Context) {
	page, pageSize := parsePagination(c)
	jobIDStr := strings.TrimSpace(c.Query("jobId"))
	status := strings.TrimSpace(c.Query("status"))
	triggerType := strings.TrimSpace(c.Query("triggerType"))
	keyword := strings.TrimSpace(c.Query("keyword"))

	q := h.DB.Model(&model.JobLog{})
	if jobIDStr != "" {
		if jid, err := strconv.ParseInt(jobIDStr, 10, 64); err == nil && jid > 0 {
			q = q.Where("job_id = ?", jid)
		}
	}
	if status == "success" || status == "failed" {
		q = q.Where("status = ?", status)
	}
	if triggerType == "auto" || triggerType == "manual" {
		q = q.Where("trigger_type = ?", triggerType)
	}
	if keyword != "" {
		like := "%" + keyword + "%"
		q = q.Where("job_name ILIKE ? OR invoke_target ILIKE ? OR message ILIKE ? OR triggered_by ILIKE ?", like, like, like, like)
	}

	var total int64
	if err := q.Count(&total).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "统计执行日志失败")
		return
	}
	var rows []model.JobLog
	if err := q.Order("id DESC").Offset((page - 1) * pageSize).Limit(pageSize).Find(&rows).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "查询执行日志失败")
		return
	}
	response.OKPage(c, rows, total)
}

func (h *Handlers) ClearJobLogs(c *gin.Context) {
	jobIDStr := strings.TrimSpace(c.Query("jobId"))
	tx := h.DB.Where("1 = 1")
	if jobIDStr != "" {
		if jid, err := strconv.ParseInt(jobIDStr, 10, 64); err == nil && jid > 0 {
			tx = h.DB.Where("job_id = ?", jid)
		}
	}
	res := tx.Delete(&model.JobLog{})
	if res.Error != nil {
		response.Fail(c, http.StatusInternalServerError, "清空执行日志失败")
		return
	}
	response.OKMsg(c, fmt.Sprintf("已清空 %d 条执行日志", res.RowsAffected), gin.H{"removed": res.RowsAffected})
}

func (h *Handlers) ListJobs(c *gin.Context) {
	page, pageSize := parsePagination(c)
	keyword := strings.TrimSpace(c.Query("keyword"))
	jobGroup := strings.TrimSpace(c.Query("jobGroup"))
	statusFilter := strings.TrimSpace(c.Query("status"))

	q := h.DB.Model(&model.ScheduledJob{})
	if jobGroup != "" {
		q = q.Where("job_group = ?", jobGroup)
	}
	if statusFilter == "0" || statusFilter == "1" {
		q = q.Where("status = ?", statusFilter)
	}
	if keyword != "" {
		like := "%" + keyword + "%"
		q = q.Where("job_name ILIKE ? OR invoke_target ILIKE ? OR cron_expr ILIKE ? OR remark ILIKE ?", like, like, like, like)
	}

	var total int64
	if err := q.Count(&total).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "统计定时任务失败")
		return
	}
	var rows []model.ScheduledJob
	if err := q.Order("id ASC").Offset((page - 1) * pageSize).Limit(pageSize).Find(&rows).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "查询定时任务失败")
		return
	}
	now := time.Now().UTC()
	out := make([]JobDTO, 0, len(rows))
	for _, j := range rows {
		out = append(out, serializeJobDTO(j, now))
	}
	response.OKPage(c, out, total)
}

func (h *Handlers) CreateJob(c *gin.Context) {
	var req jobRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, http.StatusBadRequest, "参数校验失败")
		return
	}
	name, group, target, cronExpr, status, remark, errMsg := validateJobReq(&req)
	if errMsg != "" {
		response.Fail(c, http.StatusBadRequest, errMsg)
		return
	}
	auth := middleware.GetAuth(c)
	createdBy := ""
	if auth != nil {
		createdBy = auth.User.Username
	}
	job := model.ScheduledJob{
		JobName:      name,
		JobGroup:     group,
		InvokeTarget: target,
		CronExpr:     cronExpr,
		Status:       status,
		Remark:       remark,
		CreatedBy:    createdBy,
	}
	if err := h.DB.Create(&job).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "创建定时任务失败")
		return
	}
	response.OKMsg(c, "定时任务已创建", serializeJobDTO(job, time.Now().UTC()))
}

func (h *Handlers) UpdateJob(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	var req jobRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, http.StatusBadRequest, "参数校验失败")
		return
	}
	name, group, target, cronExpr, status, remark, errMsg := validateJobReq(&req)
	if errMsg != "" {
		response.Fail(c, http.StatusBadRequest, errMsg)
		return
	}
	var job model.ScheduledJob
	if err := h.DB.First(&job, id).Error; err != nil {
		response.Fail(c, http.StatusNotFound, "定时任务不存在")
		return
	}
	job.JobName = name
	job.JobGroup = group
	job.InvokeTarget = target
	job.CronExpr = cronExpr
	job.Status = status
	job.Remark = remark
	if err := h.DB.Save(&job).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "更新定时任务失败")
		return
	}
	response.OKMsg(c, "定时任务已更新", serializeJobDTO(job, time.Now().UTC()))
}

func (h *Handlers) ToggleJobStatus(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Status *int16 `json:"status"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || req.Status == nil || (*req.Status != 0 && *req.Status != 1) {
		response.Fail(c, http.StatusBadRequest, "状态参数不合法")
		return
	}
	var job model.ScheduledJob
	if err := h.DB.First(&job, id).Error; err != nil {
		response.Fail(c, http.StatusNotFound, "定时任务不存在")
		return
	}
	job.Status = *req.Status
	if err := h.DB.Model(&job).Update("status", job.Status).Error; err != nil {
		response.Fail(c, http.StatusInternalServerError, "切换任务状态失败")
		return
	}
	msg := "任务已暂停调度"
	if job.Status == 1 {
		msg = "任务已启用调度"
	}
	response.OKMsg(c, msg, serializeJobDTO(job, time.Now().UTC()))
}

func (h *Handlers) RunJob(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	auth := middleware.GetAuth(c)
	actor := "admin"
	if auth != nil {
		actor = auth.User.Username
	}
	svc := service.NewJobService(h.DB, h.Cfg)
	job, logRec, err := svc.RunJobByID(id, "manual", actor)
	if err != nil {
		response.Fail(c, http.StatusNotFound, "定时任务不存在")
		return
	}
	response.OKMsg(c, logRec.Message, gin.H{
		"job": serializeJobDTO(*job, time.Now().UTC()),
		"log": logRec,
	})
}

func (h *Handlers) DeleteJob(c *gin.Context) {
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	h.DB.Where("job_id = ?", id).Delete(&model.JobLog{})
	res := h.DB.Delete(&model.ScheduledJob{}, id)
	if res.Error != nil {
		response.Fail(c, http.StatusInternalServerError, "删除定时任务失败")
		return
	}
	if res.RowsAffected == 0 {
		response.Fail(c, http.StatusNotFound, "定时任务不存在")
		return
	}
	response.OKMsg(c, "定时任务已删除", nil)
}
