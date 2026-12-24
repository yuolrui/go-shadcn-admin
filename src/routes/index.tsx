import { Navigate, Route, Routes } from 'react-router-dom';
import { BlankLayout } from '@/src/layouts/blank-layout';
import { DefaultLayout } from '@/src/layouts/default-layout';
import { ApiKeyPage } from '@/src/pages/api-key';
import { ConfigPage } from '@/src/pages/config';
import { DashboardPage } from '@/src/pages/dashboard';
import { DeptPage } from '@/src/pages/dept';
import { DictPage } from '@/src/pages/dict';
import { ForbiddenPage } from '@/src/pages/error/forbidden';
import { IpRulePage } from '@/src/pages/ip-rule';
import { JobPage } from '@/src/pages/job';
import { NotFoundPage } from '@/src/pages/error/not-found';
import { LogPage } from '@/src/pages/log';
import { LoginLogPage } from '@/src/pages/login-log';
import { LoginPage } from '@/src/pages/login';
import { MenuPage } from '@/src/pages/menu';
import { NoticePage } from '@/src/pages/notice';
import { ProfilePage } from '@/src/pages/profile';
import { RolePage } from '@/src/pages/role';
import { SessionPage } from '@/src/pages/session';
import { UserPage } from '@/src/pages/user';
import { WebhookPage } from '@/src/pages/webhook';
import { RequireAuth, RequirePermission } from './guard';

export function AppRoutes() {
  return (
    <Routes>
      {/* Public blank layout */}
      <Route element={<BlankLayout />}>
        <Route path="/login" element={<LoginPage />} />
      </Route>

      {/* Protected admin layout */}
      <Route
        element={
          <RequireAuth>
            <DefaultLayout />
          </RequireAuth>
        }
      >
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<DashboardPage />} />

        <Route
          path="/system/users"
          element={
            <RequirePermission permission="system:user:list">
              <UserPage />
            </RequirePermission>
          }
        />
        <Route
          path="/system/depts"
          element={
            <RequirePermission permission="system:dept:list">
              <DeptPage />
            </RequirePermission>
          }
        />
        <Route
          path="/system/roles"
          element={
            <RequirePermission permission="system:role:list">
              <RolePage />
            </RequirePermission>
          }
        />
        <Route
          path="/system/menus"
          element={
            <RequirePermission permission="system:menu:list">
              <MenuPage />
            </RequirePermission>
          }
        />
        <Route
          path="/system/dicts"
          element={
            <RequirePermission permission="system:dict:list">
              <DictPage />
            </RequirePermission>
          }
        />
        <Route
          path="/system/logs"
          element={
            <RequirePermission permission="system:log:list">
              <LogPage />
            </RequirePermission>
          }
        />
        <Route
          path="/system/configs"
          element={
            <RequirePermission permission="system:config:list">
              <ConfigPage />
            </RequirePermission>
          }
        />
        <Route
          path="/system/notices"
          element={
            <RequirePermission permission="system:notice:list">
              <NoticePage />
            </RequirePermission>
          }
        />
        <Route
          path="/system/sessions"
          element={
            <RequirePermission permission="system:session:list">
              <SessionPage />
            </RequirePermission>
          }
        />
        <Route
          path="/system/login-logs"
          element={
            <RequirePermission permission="system:login_log:list">
              <LoginLogPage />
            </RequirePermission>
          }
        />
        <Route
          path="/system/ip-rules"
          element={
            <RequirePermission permission="system:ip_rule:list">
              <IpRulePage />
            </RequirePermission>
          }
        />
        <Route
          path="/system/jobs"
          element={
            <RequirePermission permission="system:job:list">
              <JobPage />
            </RequirePermission>
          }
        />
        <Route
          path="/system/api-keys"
          element={
            <RequirePermission permission="system:api_key:list">
              <ApiKeyPage />
            </RequirePermission>
          }
        />
        <Route
          path="/system/webhooks"
          element={
            <RequirePermission permission="system:webhook:list">
              <WebhookPage />
            </RequirePermission>
          }
        />

        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/403" element={<ForbiddenPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
