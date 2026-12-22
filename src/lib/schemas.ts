import { z } from 'zod';

export const loginFormSchema = z.object({
  username: z.string().trim().min(1, '请输入用户名'),
  password: z.string().min(1, '请输入密码'),
});

export const userCreateSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, '用户名至少 3 个字符')
    .max(32, '用户名最多 32 个字符')
    .regex(/^[a-zA-Z0-9_.-]+$/, '仅支持字母、数字、下划线、点或短横线'),
  password: z.string().min(6, '密码至少 6 位').max(64, '密码最多 64 位'),
  nickname: z.string().trim().min(1, '请输入昵称').max(40),
  phone: z.string().trim().max(20),
  email: z.string().trim().email('邮箱格式不正确').or(z.literal('')),
  gender: z.enum(['0', '1', '2']),
  status: z.enum(['0', '1']),
  deptId: z.string(),
  remark: z.string().trim().max(200),
  roleIds: z.array(z.number()),
});

export const userUpdateSchema = z.object({
  nickname: z.string().trim().min(1, '请输入昵称').max(40),
  phone: z.string().trim().max(20),
  email: z.string().trim().email('邮箱格式不正确').or(z.literal('')),
  gender: z.enum(['0', '1', '2']),
  status: z.enum(['0', '1']),
  deptId: z.string(),
  remark: z.string().trim().max(200),
});

export const resetPasswordSchema = z
  .object({
    password: z.string().min(6, '新密码至少 6 位').max(64, '新密码最多 64 位'),
    confirmPassword: z.string().min(1, '请确认新密码'),
  })
  .refine((v) => v.password === v.confirmPassword, {
    message: '两次输入的密码不一致',
    path: ['confirmPassword'],
  });

export const changePasswordSchema = z
  .object({
    oldPassword: z.string().min(1, '请输入原密码'),
    newPassword: z.string().min(6, '新密码至少 6 位').max(64, '新密码最多 64 位'),
    confirmPassword: z.string().min(1, '请确认新密码'),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    message: '两次输入的新密码不一致',
    path: ['confirmPassword'],
  });

export const roleFormSchema = z.object({
  roleName: z.string().trim().min(1, '请输入角色名称').max(40),
  roleCode: z
    .string()
    .trim()
    .min(2, '角色编码至少 2 个字符')
    .max(40)
    .regex(/^[a-zA-Z0-9_]+$/, '仅支持字母、数字和下划线'),
  sort: z.number().int().min(0).max(9999),
  status: z.enum(['0', '1']),
  remark: z.string().trim().max(200),
});

export const menuFormSchema = z.object({
  parentId: z.number().int().min(0),
  name: z.string().trim().min(1, '请输入名称').max(40),
  type: z.enum(['directory', 'menu', 'button']),
  path: z.string().trim().max(120),
  component: z.string().trim().max(120),
  icon: z.string().trim().max(40),
  permissionKey: z.string().trim().max(80),
  sort: z.number().int().min(0).max(9999),
  hidden: z.boolean(),
  keepAlive: z.boolean(),
  status: z.enum(['0', '1']),
});

export const dictTypeFormSchema = z.object({
  dictCode: z
    .string()
    .trim()
    .min(2, '字典编码至少 2 个字符')
    .max(60)
    .regex(/^[a-zA-Z0-9_]+$/, '仅支持字母、数字和下划线'),
  dictName: z.string().trim().min(1, '请输入字典名称').max(60),
  status: z.enum(['0', '1']),
  remark: z.string().trim().max(200),
});

export const dictItemFormSchema = z.object({
  label: z.string().trim().min(1, '请输入标签').max(60),
  value: z.string().trim().min(1, '请输入键值').max(60),
  sort: z.number().int().min(0).max(9999),
  status: z.enum(['0', '1']),
  tagStyle: z.enum(['default', 'success', 'warning', 'danger', 'info', 'muted']),
});

export const profileFormSchema = z.object({
  nickname: z.string().trim().min(1, '请输入昵称').max(40),
  phone: z.string().trim().max(20),
  email: z.string().trim().email('邮箱格式不正确').or(z.literal('')),
  gender: z.enum(['0', '1', '2']),
});

export const configFormSchema = z.object({
  configKey: z
    .string()
    .trim()
    .min(2, '配置键名至少 2 个字符')
    .max(80)
    .regex(/^[a-zA-Z0-9._-]+$/, '仅支持字母、数字、点、下划线和短横线'),
  configName: z.string().trim().min(1, '请输入配置名称').max(60),
  configValue: z.string().max(500),
  group: z.enum(['site', 'security', 'system']),
  valueType: z.enum(['string', 'number', 'boolean', 'select']),
  remark: z.string().trim().max(200),
});

export const deptFormSchema = z.object({
  parentId: z.number().int().min(0),
  deptName: z.string().trim().min(1, '请输入部门名称').max(50),
  deptCode: z
    .string()
    .trim()
    .min(2, '部门编码至少 2 个字符')
    .max(40)
    .regex(/^[a-zA-Z0-9_-]+$/, '仅支持字母、数字、下划线和短横线'),
  leader: z.string().trim().max(40),
  phone: z.string().trim().max(20),
  sort: z.number().int().min(0).max(9999),
  status: z.enum(['0', '1']),
  remark: z.string().trim().max(200),
});

export const noticeFormSchema = z.object({
  title: z.string().trim().min(2, '标题至少 2 个字符').max(120, '标题最多 120 个字符'),
  content: z.string().trim().min(1, '请输入公告内容').max(5000, '内容最多 5000 字'),
  type: z.enum(['notice', 'announcement', 'alert']),
  level: z.enum(['normal', 'important', 'urgent']),
  targetType: z.enum(['all', 'dept']),
  targetDeptIds: z.array(z.number()),
  status: z.enum(['0', '1']),
});
