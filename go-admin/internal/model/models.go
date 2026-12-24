package model

import (
	"time"

	"gorm.io/gorm"
)

const (
	ScopeAll          = "all"
	ScopeDeptAndChild = "dept_and_child"
	ScopeDept         = "dept"
	ScopeSelf         = "self"
	ScopeCustom       = "custom"
)

type Department struct {
	ID        int64          `gorm:"primaryKey;autoIncrement" json:"id"`
	ParentID  int64          `gorm:"column:parent_id;not null;default:0;index" json:"parentId"`
	DeptName  string         `gorm:"column:dept_name;size:50;not null" json:"deptName"`
	DeptCode  string         `gorm:"column:dept_code;size:40;not null" json:"deptCode"`
	Leader    string         `gorm:"column:leader;size:40;not null;default:''" json:"leader"`
	Phone     string         `gorm:"column:phone;size:20;not null;default:''" json:"phone"`
	Sort      int            `gorm:"column:sort;not null;default:1" json:"sort"`
	Status    int16          `gorm:"column:status;not null;default:1" json:"status"`
	Remark    string         `gorm:"column:remark;size:200;not null;default:''" json:"remark"`
	CreatedAt time.Time      `gorm:"column:created_at;autoCreateTime" json:"createdAt"`
	UpdatedAt time.Time      `gorm:"column:updated_at;autoUpdateTime" json:"updatedAt"`
	DeletedAt gorm.DeletedAt `gorm:"column:deleted_at;index" json:"-"`
}

func (Department) TableName() string { return "departments" }

type User struct {
	ID        int64          `gorm:"primaryKey;autoIncrement" json:"id"`
	Username  string         `gorm:"column:username;size:50;not null;uniqueIndex" json:"username"`
	Password  string         `gorm:"column:password;size:255;not null" json:"-"`
	Nickname  string         `gorm:"column:nickname;size:60;not null" json:"nickname"`
	Phone     string         `gorm:"column:phone;size:30;default:''" json:"phone"`
	Email     string         `gorm:"column:email;size:120;default:''" json:"email"`
	Gender    string         `gorm:"column:gender;size:4;default:'0'" json:"gender"`
	Status    int16          `gorm:"column:status;not null;default:1" json:"status"`
	DeptID    *int64         `gorm:"column:dept_id;index" json:"deptId"`
	Remark    string         `gorm:"column:remark;size:255;default:''" json:"remark"`
	CreatedAt time.Time      `gorm:"column:created_at;autoCreateTime" json:"createdAt"`
	UpdatedAt time.Time      `gorm:"column:updated_at;autoUpdateTime" json:"updatedAt"`
	DeletedAt gorm.DeletedAt `gorm:"column:deleted_at;index" json:"-"`
}

func (User) TableName() string { return "users" }

type Role struct {
	ID        int64          `gorm:"primaryKey;autoIncrement" json:"id"`
	RoleName  string         `gorm:"column:role_name;size:60;not null" json:"roleName"`
	RoleCode  string         `gorm:"column:role_code;size:60;not null;uniqueIndex" json:"roleCode"`
	Sort      int            `gorm:"column:sort;not null;default:1" json:"sort"`
	Status    int16          `gorm:"column:status;not null;default:1" json:"status"`
	DataScope string         `gorm:"column:data_scope;size:24;not null;default:'dept_and_child'" json:"dataScope"`
	Remark    string         `gorm:"column:remark;size:255;default:''" json:"remark"`
	CreatedAt time.Time      `gorm:"column:created_at;autoCreateTime" json:"createdAt"`
	UpdatedAt time.Time      `gorm:"column:updated_at;autoUpdateTime" json:"updatedAt"`
	DeletedAt gorm.DeletedAt `gorm:"column:deleted_at;index" json:"-"`
}

func (Role) TableName() string { return "roles" }

type UserRole struct {
	UserID int64 `gorm:"column:user_id;primaryKey" json:"userId"`
	RoleID int64 `gorm:"column:role_id;primaryKey" json:"roleId"`
}

func (UserRole) TableName() string { return "user_roles" }

type RoleDepartment struct {
	RoleID int64 `gorm:"column:role_id;primaryKey" json:"roleId"`
	DeptID int64 `gorm:"column:dept_id;primaryKey;index" json:"deptId"`
}

func (RoleDepartment) TableName() string { return "role_departments" }

type Menu struct {
	ID            int64     `gorm:"primaryKey;autoIncrement" json:"id"`
	ParentID      int64     `gorm:"column:parent_id;not null;default:0;index" json:"parentId"`
	Name          string    `gorm:"column:name;size:60;not null" json:"name"`
	Type          string    `gorm:"column:type;size:20;not null" json:"type"`
	Path          string    `gorm:"column:path;size:160;default:''" json:"path"`
	Component     string    `gorm:"column:component;size:160;default:''" json:"component"`
	Icon          string    `gorm:"column:icon;size:60;default:''" json:"icon"`
	PermissionKey string    `gorm:"column:permission_key;size:100;default:''" json:"permissionKey"`
	Sort          int       `gorm:"column:sort;not null;default:1" json:"sort"`
	Hidden        bool      `gorm:"column:hidden;not null;default:false" json:"hidden"`
	KeepAlive     bool      `gorm:"column:keep_alive;not null;default:false" json:"keepAlive"`
	Status        int16     `gorm:"column:status;not null;default:1" json:"status"`
	CreatedAt     time.Time `gorm:"column:created_at;autoCreateTime" json:"createdAt"`
	UpdatedAt     time.Time `gorm:"column:updated_at;autoUpdateTime" json:"updatedAt"`
}

func (Menu) TableName() string { return "menus" }

type RoleMenu struct {
	RoleID int64 `gorm:"column:role_id;primaryKey" json:"roleId"`
	MenuID int64 `gorm:"column:menu_id;primaryKey" json:"menuId"`
}

func (RoleMenu) TableName() string { return "role_menus" }

type DictType struct {
	ID        int64     `gorm:"primaryKey;autoIncrement" json:"id"`
	DictCode  string    `gorm:"column:dict_code;size:80;not null;uniqueIndex" json:"dictCode"`
	DictName  string    `gorm:"column:dict_name;size:80;not null" json:"dictName"`
	Status    int16     `gorm:"column:status;not null;default:1" json:"status"`
	Remark    string    `gorm:"column:remark;size:255;default:''" json:"remark"`
	CreatedAt time.Time `gorm:"column:created_at;autoCreateTime" json:"createdAt"`
	UpdatedAt time.Time `gorm:"column:updated_at;autoUpdateTime" json:"updatedAt"`
}

func (DictType) TableName() string { return "dict_types" }

type DictItem struct {
	ID        int64     `gorm:"primaryKey;autoIncrement" json:"id"`
	DictCode  string    `gorm:"column:dict_code;size:80;not null;index" json:"dictCode"`
	Label     string    `gorm:"column:label;size:80;not null" json:"label"`
	Value     string    `gorm:"column:value;size:80;not null" json:"value"`
	Sort      int       `gorm:"column:sort;not null;default:1" json:"sort"`
	Status    int16     `gorm:"column:status;not null;default:1" json:"status"`
	TagStyle  string    `gorm:"column:tag_style;size:30;default:'default'" json:"tagStyle"`
	CreatedAt time.Time `gorm:"column:created_at;autoCreateTime" json:"createdAt"`
	UpdatedAt time.Time `gorm:"column:updated_at;autoUpdateTime" json:"updatedAt"`
}

func (DictItem) TableName() string { return "dict_items" }

type SystemConfig struct {
	ID          int64     `gorm:"primaryKey;autoIncrement" json:"id"`
	ConfigKey   string    `gorm:"column:config_key;size:100;not null;uniqueIndex" json:"configKey"`
	ConfigName  string    `gorm:"column:config_name;size:80;not null" json:"configName"`
	ConfigValue string    `gorm:"column:config_value;type:text;not null;default:''" json:"configValue"`
	Group       string    `gorm:"column:config_group;size:32;not null;default:'system';index" json:"group"`
	ValueType   string    `gorm:"column:value_type;size:20;not null;default:'string'" json:"valueType"`
	IsSystem    bool      `gorm:"column:is_system;not null;default:false" json:"isSystem"`
	Remark      string    `gorm:"column:remark;size:255;default:''" json:"remark"`
	CreatedAt   time.Time `gorm:"column:created_at;autoCreateTime" json:"createdAt"`
	UpdatedAt   time.Time `gorm:"column:updated_at;autoUpdateTime" json:"updatedAt"`
}

func (SystemConfig) TableName() string { return "system_configs" }

type OperationLog struct {
	ID         int64     `gorm:"primaryKey;autoIncrement" json:"id"`
	UserID     int64     `gorm:"column:user_id;not null;default:0;index" json:"userId"`
	Username   string    `gorm:"column:username;size:50;not null;default:''" json:"username"`
	Nickname   string    `gorm:"column:nickname;size:60;not null;default:''" json:"nickname"`
	IP         string    `gorm:"column:ip;size:64;not null;default:''" json:"ip"`
	Method     string    `gorm:"column:method;size:16;not null" json:"method"`
	Path       string    `gorm:"column:path;size:255;not null" json:"path"`
	Action     string    `gorm:"column:action;size:120;not null;default:''" json:"action"`
	Params     string    `gorm:"column:params;type:text;default:'{}'" json:"params"`
	StatusCode int       `gorm:"column:status_code;not null" json:"statusCode"`
	DurationMs int       `gorm:"column:duration_ms;not null;default:0" json:"durationMs"`
	UserAgent  string    `gorm:"column:user_agent;size:512;default:''" json:"userAgent"`
	CreatedAt  time.Time `gorm:"column:created_at;autoCreateTime;index" json:"createdAt"`
}

func (OperationLog) TableName() string { return "operation_logs" }

type Notice struct {
	ID            int64          `gorm:"primaryKey;autoIncrement" json:"id"`
	Title         string         `gorm:"column:title;size:120;not null" json:"title"`
	Content       string         `gorm:"column:content;type:text;not null" json:"content"`
	Type          string         `gorm:"column:type;size:20;not null;default:'notice'" json:"type"`
	Level         string         `gorm:"column:level;size:20;not null;default:'normal'" json:"level"`
	TargetType    string         `gorm:"column:target_type;size:16;not null;default:'all'" json:"targetType"`
	Status        int16          `gorm:"column:status;not null;default:0;index" json:"status"`
	PublisherID   int64          `gorm:"column:publisher_id;not null;default:0" json:"publisherId"`
	PublisherName string         `gorm:"column:publisher_name;size:60;not null;default:''" json:"publisherName"`
	PublishedAt   *time.Time     `gorm:"column:published_at;index" json:"publishedAt"`
	CreatedAt     time.Time      `gorm:"column:created_at;autoCreateTime" json:"createdAt"`
	UpdatedAt     time.Time      `gorm:"column:updated_at;autoUpdateTime" json:"updatedAt"`
	DeletedAt     gorm.DeletedAt `gorm:"column:deleted_at;index" json:"-"`
}

func (Notice) TableName() string { return "notices" }

type NoticeDepartment struct {
	NoticeID int64 `gorm:"column:notice_id;primaryKey" json:"noticeId"`
	DeptID   int64 `gorm:"column:dept_id;primaryKey;index" json:"deptId"`
}

func (NoticeDepartment) TableName() string { return "notice_departments" }

type NoticeRead struct {
	NoticeID int64     `gorm:"column:notice_id;primaryKey" json:"noticeId"`
	UserID   int64     `gorm:"column:user_id;primaryKey;index" json:"userId"`
	ReadAt   time.Time `gorm:"column:read_at;autoCreateTime" json:"readAt"`
}

func (NoticeRead) TableName() string { return "notice_reads" }

type UserSession struct {
	JTI          string     `gorm:"column:jti;size:64;primaryKey" json:"jti"`
	UserID       int64      `gorm:"column:user_id;not null;index" json:"userId"`
	Username     string     `gorm:"column:username;size:50;not null;default:''" json:"username"`
	Nickname     string     `gorm:"column:nickname;size:60;not null;default:''" json:"nickname"`
	DeptID       *int64     `gorm:"column:dept_id" json:"deptId"`
	IP           string     `gorm:"column:ip;size:64;not null;default:''" json:"ip"`
	UserAgent    string     `gorm:"column:user_agent;size:512;not null;default:''" json:"userAgent"`
	Browser      string     `gorm:"column:browser;size:64;not null;default:''" json:"browser"`
	OS           string     `gorm:"column:os;size:64;not null;default:''" json:"os"`
	LoginAt      time.Time  `gorm:"column:login_at;not null" json:"loginAt"`
	LastActiveAt time.Time  `gorm:"column:last_active_at;not null;index" json:"lastActiveAt"`
	ExpiresAt    time.Time  `gorm:"column:expires_at;not null;index" json:"expiresAt"`
	RevokedAt    *time.Time `gorm:"column:revoked_at" json:"revokedAt"`
	RevokedBy    string     `gorm:"column:revoked_by;size:50;not null;default:''" json:"revokedBy"`
	Status       string     `gorm:"column:status;size:16;not null;default:'active';index" json:"status"`
}

func (UserSession) TableName() string { return "user_sessions" }

type LoginLog struct {
	ID        int64     `gorm:"primaryKey;autoIncrement" json:"id"`
	UserID    *int64    `gorm:"column:user_id;index" json:"userId"`
	Username  string    `gorm:"column:username;size:50;not null;default:''" json:"username"`
	Nickname  string    `gorm:"column:nickname;size:60;not null;default:''" json:"nickname"`
	DeptID    *int64    `gorm:"column:dept_id" json:"deptId"`
	IP        string    `gorm:"column:ip;size:64;not null;default:'';index" json:"ip"`
	UserAgent string    `gorm:"column:user_agent;size:512;not null;default:''" json:"userAgent"`
	Browser   string    `gorm:"column:browser;size:64;not null;default:''" json:"browser"`
	OS        string    `gorm:"column:os;size:64;not null;default:''" json:"os"`
	Status    string    `gorm:"column:status;size:20;not null;default:'failed';index" json:"status"`
	Message   string    `gorm:"column:message;size:255;not null;default:''" json:"message"`
	CreatedAt time.Time `gorm:"column:created_at;autoCreateTime;index" json:"createdAt"`
}

func (LoginLog) TableName() string { return "login_logs" }

type IpRule struct {
	ID        int64      `gorm:"primaryKey;autoIncrement" json:"id"`
	IpCidr    string     `gorm:"column:ip_cidr;size:64;not null" json:"ipCidr"`
	RuleType  string     `gorm:"column:rule_type;size:16;not null;index" json:"ruleType"`
	Status    int16      `gorm:"column:status;not null;default:1;index" json:"status"`
	ExpiresAt *time.Time `gorm:"column:expires_at;index" json:"expiresAt"`
	HitCount  int64      `gorm:"column:hit_count;not null;default:0" json:"hitCount"`
	LastHitAt *time.Time `gorm:"column:last_hit_at" json:"lastHitAt"`
	Remark    string     `gorm:"column:remark;size:200;not null;default:''" json:"remark"`
	CreatedBy string     `gorm:"column:created_by;size:50;not null;default:''" json:"createdBy"`
	CreatedAt time.Time  `gorm:"column:created_at;autoCreateTime" json:"createdAt"`
	UpdatedAt time.Time  `gorm:"column:updated_at;autoUpdateTime" json:"updatedAt"`
}

func (IpRule) TableName() string { return "ip_rules" }

type ScheduledJob struct {
	ID             int64      `gorm:"primaryKey;autoIncrement" json:"id"`
	JobName        string     `gorm:"column:job_name;size:60;not null" json:"jobName"`
	JobGroup       string     `gorm:"column:job_group;size:20;not null;default:'system';index" json:"jobGroup"`
	InvokeTarget   string     `gorm:"column:invoke_target;size:80;not null" json:"invokeTarget"`
	CronExpr       string     `gorm:"column:cron_expr;size:64;not null" json:"cronExpr"`
	Status         int16      `gorm:"column:status;not null;default:1;index" json:"status"`
	Remark         string     `gorm:"column:remark;size:200;not null;default:''" json:"remark"`
	RunCount       int64      `gorm:"column:run_count;not null;default:0" json:"runCount"`
	FailCount      int64      `gorm:"column:fail_count;not null;default:0" json:"failCount"`
	LastRunAt      *time.Time `gorm:"column:last_run_at" json:"lastRunAt"`
	LastRunStatus  *string    `gorm:"column:last_run_status;size:16" json:"lastRunStatus"`
	LastRunMessage string     `gorm:"column:last_run_message;size:512;not null;default:''" json:"lastRunMessage"`
	CreatedBy      string     `gorm:"column:created_by;size:50;not null;default:''" json:"createdBy"`
	CreatedAt      time.Time  `gorm:"column:created_at;autoCreateTime" json:"createdAt"`
	UpdatedAt      time.Time  `gorm:"column:updated_at;autoUpdateTime" json:"updatedAt"`
}

func (ScheduledJob) TableName() string { return "jobs" }

type JobLog struct {
	ID           int64     `gorm:"primaryKey;autoIncrement" json:"id"`
	JobID        int64     `gorm:"column:job_id;not null;index" json:"jobId"`
	JobName      string    `gorm:"column:job_name;size:60;not null" json:"jobName"`
	JobGroup     string    `gorm:"column:job_group;size:20;not null;default:'system'" json:"jobGroup"`
	InvokeTarget string    `gorm:"column:invoke_target;size:80;not null" json:"invokeTarget"`
	TriggerType  string    `gorm:"column:trigger_type;size:16;not null;default:'auto'" json:"triggerType"`
	Status       string    `gorm:"column:status;size:16;not null;default:'success';index" json:"status"`
	Message      string    `gorm:"column:message;size:512;not null;default:''" json:"message"`
	DurationMs   int       `gorm:"column:duration_ms;not null;default:0" json:"durationMs"`
	TriggeredBy  string    `gorm:"column:triggered_by;size:50;not null;default:''" json:"triggeredBy"`
	ExecutedAt   time.Time `gorm:"column:executed_at;autoCreateTime;index" json:"executedAt"`
}

func (JobLog) TableName() string { return "job_logs" }

type ApiKey struct {
	ID             int64      `gorm:"primaryKey;autoIncrement" json:"id"`
	Name           string     `gorm:"column:name;size:60;not null" json:"name"`
	KeyPrefix      string     `gorm:"column:key_prefix;size:32;not null;uniqueIndex" json:"keyPrefix"`
	KeyMasked      string     `gorm:"column:key_masked;size:48;not null" json:"keyMasked"`
	KeyHash        string     `gorm:"column:key_hash;size:64;not null;uniqueIndex" json:"-"`
	OwnerID        int64      `gorm:"column:owner_id;not null;index" json:"ownerId"`
	OwnerUsername  string     `gorm:"column:owner_username;size:50;not null;default:''" json:"ownerUsername"`
	ScopesJSON     string     `gorm:"column:scopes_json;type:text;not null;default:'[]'" json:"-"`
	AllowedIPsJSON string     `gorm:"column:allowed_ips_json;type:text;not null;default:'[]'" json:"-"`
	Status         int16      `gorm:"column:status;not null;default:1;index" json:"status"`
	ExpiresAt      *time.Time `gorm:"column:expires_at;index" json:"expiresAt"`
	UsageCount     int64      `gorm:"column:usage_count;not null;default:0" json:"usageCount"`
	LastUsedAt     *time.Time `gorm:"column:last_used_at" json:"lastUsedAt"`
	LastUsedIP     string     `gorm:"column:last_used_ip;size:64;not null;default:''" json:"lastUsedIp"`
	Remark         string     `gorm:"column:remark;size:200;not null;default:''" json:"remark"`
	CreatedBy      string     `gorm:"column:created_by;size:50;not null;default:''" json:"createdBy"`
	CreatedAt      time.Time  `gorm:"column:created_at;autoCreateTime" json:"createdAt"`
	UpdatedAt      time.Time  `gorm:"column:updated_at;autoUpdateTime" json:"updatedAt"`
}

func (ApiKey) TableName() string { return "api_keys" }

type Webhook struct {
	ID                 int64      `gorm:"primaryKey;autoIncrement" json:"id"`
	Name               string     `gorm:"column:name;size:60;not null" json:"name"`
	URL                string     `gorm:"column:url;size:512;not null" json:"url"`
	SecretMasked       string     `gorm:"column:secret_masked;size:48;not null" json:"secretMasked"`
	SecretEnc          string     `gorm:"column:secret_enc;type:text;not null;default:''" json:"-"`
	EventsJSON         string     `gorm:"column:events_json;type:text;not null;default:'[]'" json:"-"`
	Status             int16      `gorm:"column:status;not null;default:1;index" json:"status"`
	Remark             string     `gorm:"column:remark;size:200;not null;default:''" json:"remark"`
	DeliveryCount      int64      `gorm:"column:delivery_count;not null;default:0" json:"deliveryCount"`
	FailCount          int64      `gorm:"column:fail_count;not null;default:0" json:"failCount"`
	LastDeliveryAt     *time.Time `gorm:"column:last_delivery_at" json:"lastDeliveryAt"`
	LastDeliveryStatus *string    `gorm:"column:last_delivery_status;size:16" json:"lastDeliveryStatus"`
	LastStatusCode     *int       `gorm:"column:last_status_code" json:"lastStatusCode"`
	CreatedBy          string     `gorm:"column:created_by;size:50;not null;default:''" json:"createdBy"`
	CreatedAt          time.Time  `gorm:"column:created_at;autoCreateTime" json:"createdAt"`
	UpdatedAt          time.Time  `gorm:"column:updated_at;autoUpdateTime" json:"updatedAt"`
}

func (Webhook) TableName() string { return "webhooks" }

type WebhookDelivery struct {
	ID              int64     `gorm:"primaryKey;autoIncrement" json:"id"`
	WebhookID       int64     `gorm:"column:webhook_id;not null;index" json:"webhookId"`
	WebhookName     string    `gorm:"column:webhook_name;size:60;not null" json:"webhookName"`
	URL             string    `gorm:"column:url;size:512;not null" json:"url"`
	Event           string    `gorm:"column:event;size:64;not null;index" json:"event"`
	DeliveryID      string    `gorm:"column:delivery_id;size:64;not null" json:"deliveryId"`
	TriggerType     string    `gorm:"column:trigger_type;size:16;not null;default:'event'" json:"triggerType"`
	Status          string    `gorm:"column:status;size:16;not null;default:'success';index" json:"status"`
	StatusCode      *int      `gorm:"column:status_code" json:"statusCode"`
	DurationMs      int       `gorm:"column:duration_ms;not null;default:0" json:"durationMs"`
	RequestPayload  string    `gorm:"column:request_payload;type:text;not null;default:'{}'" json:"requestPayload"`
	ResponseSnippet string    `gorm:"column:response_snippet;size:512;not null;default:''" json:"responseSnippet"`
	ErrorMessage    string    `gorm:"column:error_message;size:512;not null;default:''" json:"errorMessage"`
	TriggeredBy     string    `gorm:"column:triggered_by;size:50;not null;default:''" json:"triggeredBy"`
	DeliveredAt     time.Time `gorm:"column:delivered_at;autoCreateTime;index" json:"deliveredAt"`
}

func (WebhookDelivery) TableName() string { return "webhook_deliveries" }
