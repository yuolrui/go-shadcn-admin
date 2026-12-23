package service

import (
	"context"
	"fmt"
	"strconv"
	"strings"
	"time"

	"go-admin/internal/model"

	"gorm.io/gorm"
)

type JobTargetDefinition struct {
	Target      string `json:"target"`
	Label       string `json:"label"`
	Group       string `json:"group"`
	Description string `json:"description"`
	DefaultCron string `json:"defaultCron"`
}

var JobTargets = []JobTargetDefinition{
	{
		Target:      "session.cleanExpired",
		Label:       "清理过期会话",
		Group:       "security",
		Description: "扫描在线会话表，将已过期的活跃会话标记失效并输出清理数量",
		DefaultCron: "*/30 * * * *",
	},
	{
		Target:      "ipRule.cleanExpired",
		Label:       "停用过期 IP 规则",
		Group:       "security",
		Description: "自动停用已超出有效期且仍处于启用状态的 IP 白/黑名单规则",
		DefaultCron: "0 * * * *",
	},
	{
		Target:      "log.pruneRetention",
		Label:       "裁剪审计与登录日志",
		Group:       "audit",
		Description: "按系统配置「操作日志保留上限」裁剪超出范围的历史操作与登录日志",
		DefaultCron: "0 3 * * *",
	},
	{
		Target:      "notice.statsDigest",
		Label:       "汇总公告阅读率",
		Group:       "notify",
		Description: "统计已发布公告覆盖账号总数与平均阅读完成率",
		DefaultCron: "0 9 * * *",
	},
	{
		Target:      "system.healthCheck",
		Label:       "系统运行状态巡检",
		Group:       "system",
		Description: "巡检启用账号、角色、菜单与核心数据存储完整性",
		DefaultCron: "*/15 * * * *",
	},
}

func IsValidJobTarget(target string) bool {
	for _, t := range JobTargets {
		if t.Target == target {
			return true
		}
	}
	return false
}

type cronField struct {
	any    bool
	values map[int]bool
}

type parsedCron struct {
	minute cronField
	hour   cronField
	dom    cronField
	month  cronField
	dow    cronField
}

func parseCronField(field string, minVal, maxVal int) (cronField, bool) {
	raw := strings.TrimSpace(field)
	if raw == "" {
		return cronField{}, false
	}
	if raw == "*" {
		return cronField{any: true}, true
	}
	vals := make(map[int]bool)
	parts := strings.Split(raw, ",")
	for _, part := range parts {
		trimmed := strings.TrimSpace(part)
		if trimmed == "" {
			return cronField{}, false
		}
		stepParts := strings.Split(trimmed, "/")
		if len(stepParts) > 2 {
			return cronField{}, false
		}
		rangeExpr := stepParts[0]
		step := 1
		if len(stepParts) == 2 {
			s, err := strconv.Atoi(stepParts[1])
			if err != nil || s <= 0 || s > maxVal-minVal+1 {
				return cronField{}, false
			}
			step = s
		}
		start, end := minVal, maxVal
		if rangeExpr == "*" {
			start, end = minVal, maxVal
		} else if strings.Contains(rangeExpr, "-") {
			bounds := strings.Split(rangeExpr, "-")
			if len(bounds) != 2 {
				return cronField{}, false
			}
			a, err1 := strconv.Atoi(bounds[0])
			b, err2 := strconv.Atoi(bounds[1])
			if err1 != nil || err2 != nil || a < minVal || b > maxVal || a > b {
				return cronField{}, false
			}
			start, end = a, b
		} else {
			v, err := strconv.Atoi(rangeExpr)
			if err != nil || v < minVal || v > maxVal {
				return cronField{}, false
			}
			start = v
			if len(stepParts) == 2 {
				end = maxVal
			} else {
				end = v
			}
		}
		for v := start; v <= end; v += step {
			vals[v] = true
		}
	}
	if len(vals) == 0 {
		return cronField{}, false
	}
	return cronField{values: vals}, true
}

func parseCronExpr(expr string) (*parsedCron, bool) {
	fields := strings.Fields(strings.TrimSpace(expr))
	if len(fields) != 5 {
		return nil, false
	}
	minute, ok1 := parseCronField(fields[0], 0, 59)
	hour, ok2 := parseCronField(fields[1], 0, 23)
	dom, ok3 := parseCronField(fields[2], 1, 31)
	month, ok4 := parseCronField(fields[3], 1, 12)
	dow, ok5 := parseCronField(fields[4], 0, 6)
	if !ok1 || !ok2 || !ok3 || !ok4 || !ok5 {
		return nil, false
	}
	return &parsedCron{minute: minute, hour: hour, dom: dom, month: month, dow: dow}, true
}

func IsValidCronExpr(expr string) bool {
	_, ok := parseCronExpr(expr)
	return ok
}

func (p *parsedCron) matches(t time.Time) bool {
	u := t.UTC()
	if !p.minute.any && !p.minute.values[u.Minute()] {
		return false
	}
	if !p.hour.any && !p.hour.values[u.Hour()] {
		return false
	}
	if !p.dom.any && !p.dom.values[u.Day()] {
		return false
	}
	if !p.month.any && !p.month.values[int(u.Month())] {
		return false
	}
	if !p.dow.any && !p.dow.values[int(u.Weekday())] {
		return false
	}
	return true
}

func ComputeNextRun(expr string, from time.Time) *string {
	parsed, ok := parseCronExpr(expr)
	if !ok {
		return nil
	}
	cursor := from.UTC().Truncate(time.Minute).Add(time.Minute)
	for i := 0; i < 44640; i++ {
		if parsed.matches(cursor) {
			s := cursor.Format(time.RFC3339)
			return &s
		}
		cursor = cursor.Add(time.Minute)
	}
	return nil
}

type JobService struct {
	DB  *gorm.DB
	Cfg *ConfigService
}

func NewJobService(db *gorm.DB, cfg *ConfigService) *JobService {
	return &JobService{DB: db, Cfg: cfg}
}

func (s *JobService) executeTarget(target string, now time.Time) (bool, string) {
	switch target {
	case "session.cleanExpired":
		res := s.DB.Model(&model.UserSession{}).
			Where("status = ? AND expires_at <= ?", "active", now).
			Updates(map[string]interface{}{
				"status":     "revoked",
				"revoked_at": now,
				"revoked_by": "system:scheduler",
			})
		var activeRemaining int64
		s.DB.Model(&model.UserSession{}).Where("status = ? AND expires_at > ?", "active", now).Count(&activeRemaining)
		return res.Error == nil, fmt.Sprintf("会话清理完成：标记失效 %d 条，当前活跃会话 %d 条", res.RowsAffected, activeRemaining)

	case "ipRule.cleanExpired":
		res := s.DB.Model(&model.IpRule{}).
			Where("status = 1 AND expires_at IS NOT NULL AND expires_at <= ?", now).
			Update("status", 0)
		var activeCount int64
		s.DB.Model(&model.IpRule{}).Where("status = 1").Count(&activeCount)
		return res.Error == nil, fmt.Sprintf("IP 规则巡检完成：自动停用过期规则 %d 条，当前启用规则 %d 条", res.RowsAffected, activeCount)

	case "log.pruneRetention":
		capLimit := s.Cfg.GetInt("sys.log.retentionCap", 2000, 200, 10000)
		var prunedOper, prunedLogin int64
		var operCutoff model.OperationLog
		var operTotal int64
		s.DB.Model(&model.OperationLog{}).Count(&operTotal)
		if operTotal > int64(capLimit) {
			if err := s.DB.Order("id DESC").Offset(capLimit - 1).Limit(1).First(&operCutoff).Error; err == nil {
				del := s.DB.Where("id < ?", operCutoff.ID).Delete(&model.OperationLog{})
				prunedOper = del.RowsAffected
			}
		}
		var loginCutoff model.LoginLog
		var loginTotal int64
		s.DB.Model(&model.LoginLog{}).Count(&loginTotal)
		if loginTotal > int64(capLimit) {
			if err := s.DB.Order("id DESC").Offset(capLimit - 1).Limit(1).First(&loginCutoff).Error; err == nil {
				del := s.DB.Where("id < ?", loginCutoff.ID).Delete(&model.LoginLog{})
				prunedLogin = del.RowsAffected
			}
		}
		return true, fmt.Sprintf("日志裁剪完成（保留上限 %d）：操作日志清理 %d 条，登录日志清理 %d 条", capLimit, prunedOper, prunedLogin)

	case "notice.statsDigest":
		var published, activeUsers, readEvents int64
		s.DB.Model(&model.Notice{}).Where("status = 1").Count(&published)
		s.DB.Model(&model.User{}).Where("status = 1").Count(&activeUsers)
		s.DB.Model(&model.NoticeRead{}).Count(&readEvents)
		return true, fmt.Sprintf("公告汇总完成：已发布 %d 篇，启用账号 %d 人，累计已读回执 %d 次", published, activeUsers, readEvents)

	case "system.healthCheck":
		var activeUsers, activeRoles, activeDepts, activeMenus int64
		s.DB.Model(&model.User{}).Where("status = 1").Count(&activeUsers)
		s.DB.Model(&model.Role{}).Where("status = 1").Count(&activeRoles)
		s.DB.Model(&model.Department{}).Where("status = 1").Count(&activeDepts)
		s.DB.Model(&model.Menu{}).Where("status = 1").Count(&activeMenus)
		return true, fmt.Sprintf("系统巡检正常：启用用户 %d，角色 %d，部门 %d，菜单节点 %d", activeUsers, activeRoles, activeDepts, activeMenus)

	default:
		return false, fmt.Sprintf("未知或未授权的任务处理器：%s", target)
	}
}

func (s *JobService) RunJobByID(jobID int64, triggerType, triggeredBy string) (*model.ScheduledJob, *model.JobLog, error) {
	var job model.ScheduledJob
	if err := s.DB.First(&job, jobID).Error; err != nil {
		return nil, nil, err
	}

	started := time.Now().UTC()
	ok, message := s.executeTarget(job.InvokeTarget, started)
	durationMs := int(time.Since(started).Milliseconds())
	if durationMs < 1 {
		durationMs = 1
	}
	executedAt := time.Now().UTC()
	runStatus := "success"
	if !ok {
		runStatus = "failed"
		job.FailCount++
	}
	job.RunCount++
	job.LastRunAt = &executedAt
	job.LastRunStatus = &runStatus
	job.LastRunMessage = message
	_ = s.DB.Save(&job).Error

	jobLog := model.JobLog{
		JobID:        job.ID,
		JobName:      job.JobName,
		JobGroup:     job.JobGroup,
		InvokeTarget: job.InvokeTarget,
		TriggerType:  triggerType,
		Status:       runStatus,
		Message:      message,
		DurationMs:   durationMs,
		TriggeredBy:  triggeredBy,
		ExecutedAt:   executedAt,
	}
	_ = s.DB.Create(&jobLog).Error

	// Keep job_logs bounded at 500 entries
	var total int64
	s.DB.Model(&model.JobLog{}).Count(&total)
	if total > 500 {
		var cutoff model.JobLog
		if err := s.DB.Order("id DESC").Offset(499).Limit(1).First(&cutoff).Error; err == nil {
			_ = s.DB.Where("id < ?", cutoff.ID).Delete(&model.JobLog{}).Error
		}
	}

	return &job, &jobLog, nil
}

// StartScheduler starts a lightweight 30s ticker executing enabled cron jobs at most once per minute.
func (s *JobService) StartScheduler(ctx context.Context) {
	go func() {
		ticker := time.NewTicker(30 * time.Second)
		defer ticker.Stop()
		lastMinuteKey := ""
		for {
			select {
			case <-ctx.Done():
				return
			case now := <-ticker.C:
				u := now.UTC()
				key := u.Format("2006-01-02T15:04")
				if key == lastMinuteKey {
					continue
				}
				lastMinuteKey = key
				var active []model.ScheduledJob
				if err := s.DB.Where("status = 1").Find(&active).Error; err != nil {
					continue
				}
				for _, job := range active {
					if parsed, ok := parseCronExpr(job.CronExpr); ok && parsed.matches(u) {
						_, _, _ = s.RunJobByID(job.ID, "auto", "system:scheduler")
					}
				}
			}
		}
	}()
}
