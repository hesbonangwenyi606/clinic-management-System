'use client';
import {
  createContext,
  useContext,
  useMemo,
  useState,
  useCallback,
  type ReactNode,
} from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { canPerform, modulesFor, staffMenusFor } from '@cms/access';
import Account from '../../app/account';
import ReceptionAlerts from '../../app/reception-alerts';
import WorkareaIcon from '../../components/workarea-icon';
import ApplewoodLogo from '../../components/applewood-logo';
import { Button } from '../../components/ui/button';
import {
  departmentLabels,
  menuDestination,
  menuDestinations,
  sidebarGroups,
} from '../../app/staff-menu-labels';
import { useSession, accessRoles, type User } from '../auth/session-provider';
import { departmentPath, workspaceRoute } from './routes';

type StaffContext = {
  user: User;
  role: string[];
  visibleMenus: string[];
  availableModules: string[];
  showPatientDesk: boolean;
  deskTarget: string;
  setDeskTarget: (target: string) => void;
  setTab: (screen: string) => void;
  openDepartment: (key: string) => void;
};
const Staff = createContext<StaffContext | null>(null);
export function useStaff() {
  const value = useContext(Staff);
  if (!value) throw new Error('Staff feature requires the staff layout.');
  return value;
}
export default function StaffShell({
  user,
  children,
}: {
  user: User;
  children: ReactNode;
}) {
  const { signOut, finishPasswordChange, updateProfilePhoto } = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const route = workspaceRoute(pathname);
  const { tab } = route;
  const department = route.department ?? 'inpatient';
  const setTab = useCallback(
    (screen: string) => {
      const path = screen === 'desk' ? '/patients' : '/' + screen;
      if (path !== window.location.pathname) router.push(path);
    },
    [router],
  );
  const [deskTarget, setDeskTarget] = useState('');
  const [menuOpen, setMenuOpen] = useState(true);
  function openDepartment(key: string) {
    const path = departmentPath(key);
    if (path && path !== pathname) router.push(path);
  }
  const [stockMenuOpen, setStockMenuOpen] = useState(false);
  const [openSidebarGroups, setOpenSidebarGroups] = useState<string[]>([]);
  const role = useMemo(() => accessRoles(user), [user]);
  const visibleMenus = staffMenusFor(role, user.menuItems);
  const departmentTitle =
    user.menuLabels?.[department] ?? departmentLabels[department];
  const availableModules = modulesFor(role).filter((key) =>
    visibleMenus.includes(key),
  );
  const showPatientDesk = visibleMenus.includes('desk');
  const routeAllowed =
    tab === 'dashboard' ||
    (tab === 'desk' && showPatientDesk) ||
    (tab === 'departments' && availableModules.includes(department)) ||
    (tab === 'reports' &&
      visibleMenus.includes('reports') &&
      canPerform(role, 'reports.read')) ||
    (tab === 'employees' &&
      visibleMenus.includes('staff') &&
      canPerform(role, 'staff.read'));

  function sidebarAccess(key: string) {
    if (key === 'inventory')
      return (
        visibleMenus.includes('stock') || visibleMenus.includes('movements')
      );
    return visibleMenus.includes(key);
  }
  function sidebarDepartmentButton(
    key: string,
    label: string,
    icon: string,
    highlight = true,
    shortcutKey?: string,
  ) {
    if (!sidebarAccess(key)) return null;
    const displayLabel = shortcutKey
      ? label
      : (user?.menuLabels?.[key] ?? label);
    const target =
      key === 'desk' || key === 'reports'
        ? key
        : key === 'staff'
          ? 'employees'
          : 'departments';
    const active =
      highlight &&
      tab === target &&
      (target !== 'departments' || department === key);
    return (
      <button
        key={shortcutKey ?? key}
        type="button"
        className={active ? 'active' : ''}
        aria-current={active ? 'page' : undefined}
        onClick={() => {
          if (target === 'departments') {
            openDepartment(key);
            return;
          }
          setTab(target);
        }}
      >
        <WorkareaIcon area={icon} />
        {displayLabel}
      </button>
    );
  }
  return (
    <Staff.Provider
      value={{
        user,
        role,
        visibleMenus,
        availableModules,
        showPatientDesk,
        deskTarget,
        setDeskTarget,
        setTab,
        openDepartment,
      }}
    >
      <main
        className={`workspace${tab === 'desk' || tab === 'dashboard' ? ' workspace-photo' : ''}${tab === 'dashboard' ? ' workspace-dashboard-photo reference-dashboard' : ''}${tab === 'desk' ? ' desk-reference' : ''}${tab !== 'desk' && tab !== 'dashboard' ? ' workarea-reference' : ''}${tab === 'employees' ? ' employees-workspace' : ''}`}
      >
        <a className="clinic-skip-link panel" href="#clinic-main-content">
          Skip to work area
        </a>
        {canPerform(role, 'staff.read') && <ReceptionAlerts key={user.id} />}
        <aside className="reference-sidebar">
          <ApplewoodLogo className="sidebar-logo" />
          <nav aria-label="Main navigation" className="grouped-sidebar">
            <button
              className={tab === 'dashboard' ? 'active' : ''}
              aria-current={tab === 'dashboard' ? 'page' : undefined}
              onClick={() => setTab('dashboard')}
            >
              <WorkareaIcon area="dashboard" />
              Dashboard
            </button>
            {user.menuShortcuts
              ?.filter(({ target }) => menuDestinations.includes(target))
              .map(({ target, label }, index) => {
                const groupId =
                  'sidebar-' + target.toLowerCase().replace(/[^a-z]+/g, '-');
                return (
                  <button
                    key={`destination-shortcut-${index}`}
                    type="button"
                    aria-controls={groupId}
                    onClick={() => {
                      setOpenSidebarGroups((groups) =>
                        groups.includes(target) ? groups : [...groups, target],
                      );
                      document.getElementById(`${groupId}-heading`)?.focus();
                    }}
                  >
                    <WorkareaIcon area="next" />
                    {label}
                  </button>
                );
              })}
            {sidebarGroups.map(({ title, items }) => {
              const visible = items.filter(([key]) => sidebarAccess(key));
              const shortcuts =
                user.menuShortcuts?.filter(
                  ({ target }) =>
                    menuDestination(target) === title && sidebarAccess(target),
                ) ?? [];
              if (!visible.length && !shortcuts.length) return null;
              const open = openSidebarGroups.includes(title);
              const linksId =
                'sidebar-' + title.toLowerCase().replace(/[^a-z]+/g, '-');
              return (
                <div
                  className="sidebar-group"
                  key={title}
                  role="group"
                  aria-label={title}
                >
                  <button
                    type="button"
                    id={`${linksId}-heading`}
                    className="sidebar-heading"
                    aria-expanded={open}
                    aria-controls={linksId}
                    onClick={() =>
                      setOpenSidebarGroups((groups) =>
                        groups.includes(title)
                          ? groups.filter((group) => group !== title)
                          : [...groups, title],
                      )
                    }
                  >
                    {title}
                  </button>
                  <div id={linksId} className="sidebar-collapse" inert={!open}>
                    <div className="sidebar-group-links">
                      {visible.map(([key, label, icon]) =>
                        key === 'inventory' ? (
                          <div key={key} className="sidebar-inventory">
                            <button
                              type="button"
                              className="sidebar-inventory-toggle"
                              aria-expanded={stockMenuOpen}
                              aria-controls="sidebar-stock-links"
                              onClick={() => setStockMenuOpen((open) => !open)}
                            >
                              <WorkareaIcon area={icon} />
                              {label}
                            </button>
                            <div
                              id="sidebar-stock-links"
                              className="sidebar-collapse"
                              inert={!stockMenuOpen}
                            >
                              <div className="sidebar-group-links">
                                {sidebarDepartmentButton(
                                  'stock',
                                  'Stock Inventory',
                                  'stock',
                                  false,
                                )}
                                {sidebarDepartmentButton(
                                  'movements',
                                  'Stock Usage History',
                                  'movements',
                                )}
                              </div>
                            </div>
                          </div>
                        ) : (
                          sidebarDepartmentButton(key, label, icon)
                        ),
                      )}
                      {shortcuts.map(({ target, label }, index) =>
                        sidebarDepartmentButton(
                          target,
                          label,
                          'next',
                          false,
                          `shortcut-${index}`,
                        ),
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </nav>
          {routeAllowed && tab === 'employees' && (
            <div className="employee-sidebar-account">
              <span aria-hidden="true">{user.firstName.charAt(0)}</span>
              <strong>
                {user.firstName} {user.lastName}
              </strong>
            </div>
          )}
        </aside>
        <header className="topbar">
          {tab !== 'dashboard' && tab !== 'desk' && (
            <h1 className="workspace-page-title">
              {tab === 'employees' && <WorkareaIcon area="patient" />}
              {tab === 'departments'
                ? departmentTitle
                : tab === 'employees'
                  ? 'Employees'
                  : 'Reports'}
            </h1>
          )}
          <div className="user-area">
            <span>
              {user.firstName} {user.lastName}
            </span>
            <Account
              onChanged={finishPasswordChange}
              onSignOut={signOut}
              photo={user.profilePhoto}
              onPhotoChanged={updateProfilePhoto}
            />
          </div>
        </header>

        <nav
          className="module-tabs workspace-navigation"
          aria-label="Workspace"
        >
          <button
            type="button"
            className={`workspace-menu-icon${menuOpen ? ' selected' : ''}`}
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            aria-controls="workspace-menu"
            title="Menu"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            <span aria-hidden="true">
              <i></i>
              <i></i>
              <i></i>
            </span>
          </button>
          <button
            className={tab === 'dashboard' ? 'selected' : ''}
            onClick={() => {
              setTab('dashboard');
            }}
          >
            Dashboard
          </button>
          {menuOpen && (
            <div id="workspace-menu" className="workspace-menu">
              <p>WORK AREAS</p>
              {showPatientDesk && (
                <button
                  type="button"
                  className={tab === 'desk' ? 'selected' : ''}
                  onClick={() => {
                    setTab('desk');
                  }}
                >
                  Patient desk
                </button>
              )}
              {availableModules.map((key) => (
                <button
                  type="button"
                  key={key}
                  className={
                    tab === 'departments' && department === key
                      ? 'selected'
                      : ''
                  }
                  onClick={() => {
                    openDepartment(key);
                  }}
                >
                  {departmentLabels[key] ?? key}
                </button>
              ))}
            </div>
          )}
        </nav>

        <div id="clinic-main-content" tabIndex={-1} className="motion-page">
          {routeAllowed ? (
            children
          ) : (
            <section className="panel clinic-workarea-error" role="alert">
              <h1>Work area unavailable</h1>
              <p>Your account does not have access to this work area.</p>
              <Button onClick={() => setTab('dashboard')}>
                Return to dashboard
              </Button>
            </section>
          )}
        </div>
        <footer>
          Clinic operations foundation · Secure access is role-controlled and
          patient actions are audit logged.
        </footer>
      </main>
    </Staff.Provider>
  );
}
