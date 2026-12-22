export type MenuType = 'directory' | 'menu' | 'button';

export interface UserRecord {
  id: number;
  username: string;
  passwordHash: string;
  nickname: string;
  phone: string;
  email: string;
  gender: string;
  status: number; // 1 enabled, 0 disabled
  remark: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface RoleRecord {
  id: number;
  roleName: string;
  roleCode: string;
  sort: number;
  status: number; // 1 enabled, 0 disabled
  remark: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface UserRoleRecord {
  userId: number;
  roleId: number;
}

export interface MenuRecord {
  id: number;
  parentId: number; // 0 for root
  name: string;
  type: MenuType;
  path: string;
  component: string;
  icon: string;
  permissionKey: string;
  sort: number;
  hidden: boolean;
  keepAlive: boolean;
  status: number; // 1 enabled, 0 disabled
  createdAt: string;
  updatedAt: string;
}

export interface MenuTreeNode extends MenuRecord {
  children: MenuTreeNode[];
}

export interface RoleMenuRecord {
  roleId: number;
  menuId: number;
}

export interface DictTypeRecord {
  id: number;
  dictCode: string;
  dictName: string;
  status: number; // 1 enabled, 0 disabled
  remark: string;
  createdAt: string;
  updatedAt: string;
}

export interface DictItemRecord {
  id: number;
  dictCode: string;
  label: string;
  value: string;
  sort: number;
  status: number; // 1 enabled, 0 disabled
  tagStyle: string;
  createdAt: string;
  updatedAt: string;
}

export interface OperationLogRecord {
  id: number;
  userId: number;
  username: string;
  nickname: string;
  ip: string;
  method: string;
  path: string;
  action: string;
  params: string;
  statusCode: number;
  durationMs: number;
  userAgent: string;
  createdAt: string;
}

export interface DatabaseState {
  seq: {
    users: number;
    roles: number;
    menus: number;
    dictTypes: number;
    dictItems: number;
    operationLogs: number;
  };
  users: UserRecord[];
  roles: RoleRecord[];
  userRoles: UserRoleRecord[];
  menus: MenuRecord[];
  roleMenus: RoleMenuRecord[];
  dictTypes: DictTypeRecord[];
  dictItems: DictItemRecord[];
  operationLogs: OperationLogRecord[];
}
