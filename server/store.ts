import fs from 'node:fs';
import path from 'node:path';
import { hashPassword } from './crypto.ts';
import type {
  DatabaseState,
  DictItemRecord,
  DictTypeRecord,
  MenuRecord,
  OperationLogRecord,
  RoleMenuRecord,
  RoleRecord,
  UserRecord,
  UserRoleRecord,
} from './types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');

function daysAgoIso(daysAgo: number, hourOffset = 10, minuteOffset = 15): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - daysAgo);
  d.setUTCHours(hourOffset, minuteOffset, 0, 0);
  return d.toISOString();
}

function createInitialSeed(): DatabaseState {
  const baseTime = daysAgoIso(45, 2, 0);

  const roles: RoleRecord[] = [
    {
      id: 1,
      roleName: '超级管理员',
      roleCode: 'super_admin',
      sort: 1,
      status: 1,
      remark: '拥有系统全部权限，不可删除或修改权限',
      createdAt: baseTime,
      updatedAt: baseTime,
      deletedAt: null,
    },
    {
      id: 2,
      roleName: '运维管理员',
      roleCode: 'ops_admin',
      sort: 2,
      status: 1,
      remark: '负责用户账号、字典配置与日常系统运维',
      createdAt: baseTime,
      updatedAt: baseTime,
      deletedAt: null,
    },
    {
      id: 3,
      roleName: '安全审计员',
      roleCode: 'auditor',
      sort: 3,
      status: 1,
      remark: '仅具备数据大盘与操作日志审计查看权限',
      createdAt: baseTime,
      updatedAt: baseTime,
      deletedAt: null,
    },
    {
      id: 4,
      roleName: '用户查看员',
      roleCode: 'user_viewer',
      sort: 4,
      status: 1,
      remark: '仅可访问数据大盘和用户列表（只读，用于权限验证）',
      createdAt: baseTime,
      updatedAt: baseTime,
      deletedAt: null,
    },
  ];

  const menus: MenuRecord[] = [
    {
      id: 1,
      parentId: 0,
      name: '数据大盘',
      type: 'menu',
      path: '/dashboard',
      component: 'pages/dashboard',
      icon: 'LayoutDashboard',
      permissionKey: 'dashboard:view',
      sort: 1,
      hidden: false,
      keepAlive: true,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 2,
      parentId: 0,
      name: '系统管理',
      type: 'directory',
      path: '/system',
      component: 'Layout',
      icon: 'Settings',
      permissionKey: 'system:directory',
      sort: 2,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    // Users
    {
      id: 10,
      parentId: 2,
      name: '用户管理',
      type: 'menu',
      path: '/system/users',
      component: 'pages/user',
      icon: 'Users',
      permissionKey: 'system:user:list',
      sort: 1,
      hidden: false,
      keepAlive: true,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 11,
      parentId: 10,
      name: '新增用户',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:user:create',
      sort: 1,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 12,
      parentId: 10,
      name: '编辑用户',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:user:update',
      sort: 2,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 13,
      parentId: 10,
      name: '删除用户',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:user:delete',
      sort: 3,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 14,
      parentId: 10,
      name: '启停用户',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:user:status',
      sort: 4,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 15,
      parentId: 10,
      name: '分配角色',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:user:assign_role',
      sort: 5,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 16,
      parentId: 10,
      name: '重置密码',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:user:reset_password',
      sort: 6,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 17,
      parentId: 10,
      name: '导出用户',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:user:export',
      sort: 7,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    // Roles
    {
      id: 20,
      parentId: 2,
      name: '角色管理',
      type: 'menu',
      path: '/system/roles',
      component: 'pages/role',
      icon: 'ShieldCheck',
      permissionKey: 'system:role:list',
      sort: 2,
      hidden: false,
      keepAlive: true,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 21,
      parentId: 20,
      name: '新增角色',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:role:create',
      sort: 1,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 22,
      parentId: 20,
      name: '编辑角色',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:role:update',
      sort: 2,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 23,
      parentId: 20,
      name: '删除角色',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:role:delete',
      sort: 3,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 24,
      parentId: 20,
      name: '分配权限',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:role:assign_menu',
      sort: 4,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    // Menus
    {
      id: 30,
      parentId: 2,
      name: '菜单管理',
      type: 'menu',
      path: '/system/menus',
      component: 'pages/menu',
      icon: 'GitFork',
      permissionKey: 'system:menu:list',
      sort: 3,
      hidden: false,
      keepAlive: true,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 31,
      parentId: 30,
      name: '新增菜单',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:menu:create',
      sort: 1,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 32,
      parentId: 30,
      name: '编辑菜单',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:menu:update',
      sort: 2,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 33,
      parentId: 30,
      name: '删除菜单',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:menu:delete',
      sort: 3,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    // Dicts
    {
      id: 40,
      parentId: 2,
      name: '字典管理',
      type: 'menu',
      path: '/system/dicts',
      component: 'pages/dict',
      icon: 'BookMarked',
      permissionKey: 'system:dict:list',
      sort: 4,
      hidden: false,
      keepAlive: true,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 41,
      parentId: 40,
      name: '新增字典',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:dict:create',
      sort: 1,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 42,
      parentId: 40,
      name: '编辑字典',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:dict:update',
      sort: 2,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 43,
      parentId: 40,
      name: '删除字典',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:dict:delete',
      sort: 3,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    // Logs
    {
      id: 50,
      parentId: 2,
      name: '操作日志',
      type: 'menu',
      path: '/system/logs',
      component: 'pages/log',
      icon: 'ScrollText',
      permissionKey: 'system:log:list',
      sort: 5,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    {
      id: 51,
      parentId: 50,
      name: '导出日志',
      type: 'button',
      path: '',
      component: '',
      icon: '',
      permissionKey: 'system:log:export',
      sort: 1,
      hidden: false,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
    // Profile (hidden from sidebar tree, shown via top-right menu)
    {
      id: 60,
      parentId: 0,
      name: '个人中心',
      type: 'menu',
      path: '/profile',
      component: 'pages/profile',
      icon: 'UserCircle',
      permissionKey: 'profile:view',
      sort: 99,
      hidden: true,
      keepAlive: false,
      status: 1,
      createdAt: baseTime,
      updatedAt: baseTime,
    },
  ];

  // Role -> Menu bindings
  const roleMenus: RoleMenuRecord[] = [
    // super_admin gets all menus
    ...menus.map((m) => ({ roleId: 1, menuId: m.id })),
    // ops_admin: dashboard, users (all except delete), dicts (all), profile
    ...[1, 2, 10, 11, 12, 14, 15, 16, 17, 40, 41, 42, 43, 50, 60].map((menuId) => ({ roleId: 2, menuId })),
    // auditor: dashboard, dicts (read), logs (read + export), profile
    ...[1, 2, 40, 50, 51, 60].map((menuId) => ({ roleId: 3, menuId })),
    // user_viewer: dashboard, users (read ONLY), profile — tests RBAC 403 enforcement!
    ...[1, 2, 10, 60].map((menuId) => ({ roleId: 4, menuId })),
  ];

  const userSpecs = [
    { id: 1, username: 'admin', pw: 'Admin@123', nickname: '系统管理员', phone: '13800138000', email: 'admin@corp.example', gender: '1', status: 1, remark: '默认超级管理员账号', roles: [1], days: 45 },
    { id: 2, username: 'operator', pw: 'Operator@123', nickname: '王敏（查看员）', phone: '13800138001', email: 'wangmin@corp.example', gender: '2', status: 1, remark: '仅拥有用户列表只读权限', roles: [4], days: 40 },
    { id: 3, username: 'auditor', pw: 'Auditor@123', nickname: '陈建国（审计）', phone: '13800138002', email: 'chenjg@corp.example', gender: '1', status: 1, remark: '安全合规与审计日志专员', roles: [3], days: 38 },
    { id: 4, username: 'zhangwei', pw: 'Ops@12345', nickname: '张伟', phone: '13911223344', email: 'zhangwei@corp.example', gender: '1', status: 1, remark: '基础架构运维负责人', roles: [2], days: 35 },
    { id: 5, username: 'linfang', pw: 'Ops@12345', nickname: '林芳', phone: '13911223345', email: 'linfang@corp.example', gender: '2', status: 1, remark: '云平台值班工程师', roles: [2], days: 33 },
    { id: 6, username: 'liuyang', pw: 'User@12345', nickname: '刘洋', phone: '13755667788', email: 'liuyang@corp.example', gender: '1', status: 1, remark: '华东区运营主管', roles: [4], days: 30 },
    { id: 7, username: 'zhaoyun', pw: 'User@12345', nickname: '赵芸', phone: '13755667789', email: 'zhaoyun@corp.example', gender: '2', status: 1, remark: '财务内控对接人', roles: [3], days: 28 },
    { id: 8, username: 'sunhao', pw: 'User@12345', nickname: '孙浩', phone: '13622334455', email: 'sunhao@corp.example', gender: '1', status: 0, remark: '已离职冻结账号', roles: [4], days: 26 },
    { id: 9, username: 'zhoulei', pw: 'User@12345', nickname: '周磊', phone: '13622334456', email: 'zhoulei@corp.example', gender: '1', status: 1, remark: 'SRE 值班工程师', roles: [2, 3], days: 22 },
    { id: 10, username: 'wujing', pw: 'User@12345', nickname: '吴静', phone: '13588990011', email: 'wujing@corp.example', gender: '2', status: 1, remark: '客户支持组长', roles: [4], days: 19 },
    { id: 11, username: 'zhengkai', pw: 'User@12345', nickname: '郑凯', phone: '13588990012', email: 'zhengkai@corp.example', gender: '1', status: 1, remark: '安全合规工程师', roles: [3], days: 15 },
    { id: 12, username: 'huangli', pw: 'User@12345', nickname: '黄丽', phone: '13477889900', email: 'huangli@corp.example', gender: '2', status: 0, remark: '临时外包账号（到期禁用）', roles: [4], days: 11 },
    { id: 13, username: 'xutao', pw: 'User@12345', nickname: '徐涛', phone: '13366778899', email: 'xutao@corp.example', gender: '1', status: 1, remark: '数据研发工程师', roles: [2], days: 7 },
    { id: 14, username: 'gaoxue', pw: 'User@12345', nickname: '高雪', phone: '13366778800', email: 'gaoxue@corp.example', gender: '2', status: 1, remark: '产品运营专员', roles: [4], days: 3 },
  ];

  const users: UserRecord[] = userSpecs.map((u) => {
    const ts = daysAgoIso(u.days, 3, 20);
    return {
      id: u.id,
      username: u.username,
      passwordHash: hashPassword(u.pw),
      nickname: u.nickname,
      phone: u.phone,
      email: u.email,
      gender: u.gender,
      status: u.status,
      remark: u.remark,
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    };
  });

  const userRoles: UserRoleRecord[] = userSpecs.flatMap((u) =>
    u.roles.map((roleId) => ({ userId: u.id, roleId })),
  );

  const dictTypes: DictTypeRecord[] = [
    { id: 1, dictCode: 'sys_user_status', dictName: '用户状态', status: 1, remark: '用户账号启用或禁用状态', createdAt: baseTime, updatedAt: baseTime },
    { id: 2, dictCode: 'sys_common_status', dictName: '通用状态', status: 1, remark: '角色、菜单、字典等通用状态', createdAt: baseTime, updatedAt: baseTime },
    { id: 3, dictCode: 'sys_user_gender', dictName: '用户性别', status: 1, remark: '用户性别字典项', createdAt: baseTime, updatedAt: baseTime },
    { id: 4, dictCode: 'sys_http_method', dictName: '请求方法', status: 1, remark: '操作日志 HTTP 请求方法', createdAt: baseTime, updatedAt: baseTime },
    { id: 5, dictCode: 'sys_menu_type', dictName: '菜单类型', status: 1, remark: '目录、页面菜单、按钮权限', createdAt: baseTime, updatedAt: baseTime },
  ];

  const dictItems: DictItemRecord[] = [
    { id: 1, dictCode: 'sys_user_status', label: '启用', value: '1', sort: 1, status: 1, tagStyle: 'success', createdAt: baseTime, updatedAt: baseTime },
    { id: 2, dictCode: 'sys_user_status', label: '禁用', value: '0', sort: 2, status: 1, tagStyle: 'danger', createdAt: baseTime, updatedAt: baseTime },

    { id: 3, dictCode: 'sys_common_status', label: '正常', value: '1', sort: 1, status: 1, tagStyle: 'success', createdAt: baseTime, updatedAt: baseTime },
    { id: 4, dictCode: 'sys_common_status', label: '停用', value: '0', sort: 2, status: 1, tagStyle: 'muted', createdAt: baseTime, updatedAt: baseTime },

    { id: 5, dictCode: 'sys_user_gender', label: '男', value: '1', sort: 1, status: 1, tagStyle: 'default', createdAt: baseTime, updatedAt: baseTime },
    { id: 6, dictCode: 'sys_user_gender', label: '女', value: '2', sort: 2, status: 1, tagStyle: 'default', createdAt: baseTime, updatedAt: baseTime },
    { id: 7, dictCode: 'sys_user_gender', label: '保密', value: '0', sort: 3, status: 1, tagStyle: 'muted', createdAt: baseTime, updatedAt: baseTime },

    { id: 8, dictCode: 'sys_http_method', label: 'GET', value: 'GET', sort: 1, status: 1, tagStyle: 'info', createdAt: baseTime, updatedAt: baseTime },
    { id: 9, dictCode: 'sys_http_method', label: 'POST', value: 'POST', sort: 2, status: 1, tagStyle: 'success', createdAt: baseTime, updatedAt: baseTime },
    { id: 10, dictCode: 'sys_http_method', label: 'PUT', value: 'PUT', sort: 3, status: 1, tagStyle: 'warning', createdAt: baseTime, updatedAt: baseTime },
    { id: 11, dictCode: 'sys_http_method', label: 'PATCH', value: 'PATCH', sort: 4, status: 1, tagStyle: 'warning', createdAt: baseTime, updatedAt: baseTime },
    { id: 12, dictCode: 'sys_http_method', label: 'DELETE', value: 'DELETE', sort: 5, status: 1, tagStyle: 'danger', createdAt: baseTime, updatedAt: baseTime },

    { id: 13, dictCode: 'sys_menu_type', label: '目录', value: 'directory', sort: 1, status: 1, tagStyle: 'info', createdAt: baseTime, updatedAt: baseTime },
    { id: 14, dictCode: 'sys_menu_type', label: '菜单', value: 'menu', sort: 2, status: 1, tagStyle: 'success', createdAt: baseTime, updatedAt: baseTime },
    { id: 15, dictCode: 'sys_menu_type', label: '按钮', value: 'button', sort: 3, status: 1, tagStyle: 'muted', createdAt: baseTime, updatedAt: baseTime },
  ];

  // Generate 30 days of realistic operation logs (deterministic pattern so charts look great)
  const actions = [
    { method: 'POST', path: '/api/v1/auth/login', action: '账号登录', params: '{"username":"{{u}}","password":"***"}', status: 200 },
    { method: 'POST', path: '/api/v1/users', action: '新增用户', params: '{"username":"new_member","status":1}', status: 200 },
    { method: 'PUT', path: '/api/v1/users/6', action: '编辑用户', params: '{"nickname":"刘洋","phone":"13755667788"}', status: 200 },
    { method: 'PATCH', path: '/api/v1/users/8/status', action: '切换用户状态', params: '{"status":0}', status: 200 },
    { method: 'PUT', path: '/api/v1/users/5/roles', action: '分配角色', params: '{"roleIds":[2]}', status: 200 },
    { method: 'PUT', path: '/api/v1/roles/2/menus', action: '分配菜单权限', params: '{"menuIds":[1,2,10,40,50]}', status: 200 },
    { method: 'PUT', path: '/api/v1/users/9/password', action: '重置用户密码', params: '{"password":"***"}', status: 200 },
    { method: 'GET', path: '/api/v1/users/export', action: '导出用户 CSV', params: '{"status":"1"}', status: 200 },
    { method: 'POST', path: '/api/v1/dicts/sys_common_status/items', action: '新增字典项', params: '{"label":"维护中","value":"2"}', status: 200 },
    { method: 'PUT', path: '/api/v1/menus/10', action: '更新菜单排序', params: '{"sort":1,"hidden":false}', status: 200 },
    { method: 'DELETE', path: '/api/v1/users/12', action: '越权删除尝试', params: '{"id":12}', status: 403 },
    { method: 'POST', path: '/api/v1/roles', action: '重复角色编码校验', params: '{"roleCode":"ops_admin"}', status: 409 },
  ];

  const ips = ['10.24.12.18', '10.24.12.45', '172.16.8.102', '192.168.10.31', '10.24.15.88', '172.16.4.19'];
  const uas = [
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0.0.0',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0',
    'Mozilla/5.0 (X11; Linux x86_64) Firefox/133.0',
  ];

  const operationLogs: OperationLogRecord[] = [];
  let logId = 1;
  for (let day = 29; day >= 0; day -= 1) {
    // Realistic weekday/weekend volume wave
    const count = 4 + ((day * 7 + 3) % 7) + (day < 3 ? 3 : 0);
    for (let i = 0; i < count; i += 1) {
      const actor = users[(day + i * 3) % 9];
      const actIndex = (day * 3 + i * 5) % (i % 9 === 8 ? actions.length : 10);
      const act = actions[actIndex];
      const hour = Math.min(22, 1 + ((i * 2 + day) % 14));
      const minute = (i * 11 + day * 7) % 60;
      operationLogs.push({
        id: logId,
        userId: actor.id,
        username: actor.username,
        nickname: actor.nickname,
        ip: ips[(logId + day) % ips.length],
        method: act.method,
        path: act.path,
        action: act.action,
        params: act.params.replace('{{u}}', actor.username),
        statusCode: act.status,
        durationMs: 14 + ((logId * 17 + i * 13) % 145),
        userAgent: uas[logId % uas.length],
        createdAt: daysAgoIso(day, hour, minute),
      });
      logId += 1;
    }
  }

  return {
    seq: {
      users: users.length,
      roles: roles.length,
      menus: 60,
      dictTypes: dictTypes.length,
      dictItems: dictItems.length,
      operationLogs: operationLogs.length,
    },
    users,
    roles,
    userRoles,
    menus,
    roleMenus,
    dictTypes,
    dictItems,
    operationLogs,
  };
}

let cachedDb: DatabaseState | null = null;

export function getDb(): DatabaseState {
  if (cachedDb) return cachedDb;

  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as DatabaseState;
      if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.roles)) {
        cachedDb = parsed;
        return cachedDb;
      }
    }
  } catch {
    // Fall back to fresh seed if file is corrupted
  }

  cachedDb = createInitialSeed();
  persistDb(cachedDb);
  return cachedDb;
}

export function persistDb(state: DatabaseState = getDb()): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}
