'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import Image from 'next/image';
import {
  canPerform,
  hasAnyRole,
  staffMenusFor,
  STAFF_MENU_KEYS,
  STAFF_ROLES,
  type RoleSet,
} from '@cms/access';
import { AnimatedDialog, LoadingState } from '../../components/motion';
import { api } from '../../lib/api';
import WorkareaIcon from '../../components/workarea-icon';
import RecordPicker from '../../components/record-picker';
import { PasswordVisibilityButton } from '../../app/account';
import {
  menuDestination,
  menuDestinations,
  staffMenuLabels,
} from '../../app/staff-menu-labels';

type AccessShortcut = { target: string; label: string };
type WorkspaceAccess = {
  menuItems: string[] | null;
  labels: Record<string, string>;
  shortcuts: AccessShortcut[];
};
type Employee = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: string;
  additionalRoles?: string[];
  active: boolean;
  employeeIdNumber?: string | null;
  employeeContact?: string | null;
  menuItems?: string[] | null;
};
type EditorMode = 'view' | 'edit' | 'roles' | 'menu' | 'password' | 'delete';
const editorTitles: Record<EditorMode, string> = {
  view: 'Employee details',
  edit: 'Edit employee details',
  roles: 'Edit roles',
  menu: 'Choose visible menus',
  password: 'Reset password',
  delete: 'Delete account',
};
type Delivery = {
  delivered?: boolean;
  queued?: boolean;
  invitationPending?: boolean;
  pendingEmail?: string | null;
};
type LoginDetails = {
  email: string;
  password: string;
  role: string;
  additionalRoles?: string[];
  temporaryPasswordExpiresAt: string;
};
const EMPLOYEES_PER_PAGE = 5;
const directoryColumns = [
  'Name',
  'ID Number',
  'Contact',
  'Email',
  'Role',
  'Status',
  'Actions',
] as const;

const roleNames: Record<string, string> = {
  SUPER_ADMIN: 'Full administrator',
  CLINIC_ADMIN: 'Administrator',
  RECEPTIONIST: 'Receptionist',
  CASHIER: 'Cashier',
  ATTENDANT: 'Attendant / triage',
  PHARMACIST: 'Pharmacist',
  LAB_TECHNICIAN: 'Laboratory technician',
  CLINICIAN_1: 'Clinician 1',
  CLINICIAN_2: 'Clinician 2',
  CLINICIAN_3: 'Clinician 3',
  RECOVERY_NURSE: 'Recovery nurse',
  CATERING_STAFF: 'Catering staff',
  ACCOUNTANT: 'Accountant',
  PROCUREMENT_OFFICER: 'Procurement officer',
  PATIENT: 'Patient portal account',
};
const roleDetails: Record<string, [icon: string, description: string]> = {
  CLINIC_ADMIN: ['audit', 'Manage clinic operations and accounts'],
  RECEPTIONIST: ['patient', 'Register patients and open visits'],
  CASHIER: ['wallet', 'Record charges and payments'],
  ATTENDANT: ['triage', 'Assist patients and record triage'],
  PHARMACIST: ['medicine', 'Manage prescriptions and dispensing'],
  LAB_TECHNICIAN: ['labs', 'Manage laboratory tests and results'],
  CLINICIAN_1: ['clinical', 'Provide clinical care'],
  CLINICIAN_2: ['clinical', 'Provide clinical care'],
  CLINICIAN_3: ['clinical', 'Provide clinical care'],
  RECOVERY_NURSE: ['inpatient', 'Record nursing and recovery care'],
  CATERING_STAFF: ['catering', 'Manage meal orders and diets'],
  ACCOUNTANT: ['reports', 'Review finances and record expenses'],
  PROCUREMENT_OFFICER: ['stock', 'Manage procurement and stock'],
};
function employeeProfileFromForm(form: FormData) {
  return {
    employeeIdNumber: String(form.get('employeeIdNumber') ?? '').trim() || null,
    employeeContact: String(form.get('employeeContact') ?? '').trim() || null,
  };
}

function EmployeeProfileInputs({ employee }: { employee?: Employee }) {
  return (
    <>
      <label>
        ID Number
        <input
          name="employeeIdNumber"
          placeholder="Enter ID number"
          maxLength={50}
          defaultValue={employee?.employeeIdNumber ?? ''}
        />
      </label>
      <label>
        Contact
        <input
          name="employeeContact"
          placeholder="Enter contact number"
          type="tel"
          maxLength={40}
          autoComplete="tel"
          defaultValue={employee?.employeeContact ?? ''}
        />
      </label>
    </>
  );
}

function employeeRoles(employee: Employee) {
  return [employee.role, ...(employee.additionalRoles ?? [])];
}

function roleLabel(roles: string[]) {
  return roles.map((role) => roleNames[role] ?? role).join(', ');
}

function AccessConfirmation({
  action,
  label,
  onConfirm,
  onCancel,
}: {
  action: 'add' | 'edit' | 'delete';
  label: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="employee-access-confirmation">
      <p role="status">
        Are you sure you want to {action} <strong>{label}</strong>?
      </p>
      <div className="employee-access-row-actions">
        <button
          type="button"
          className={`quiet-button${action === 'delete' ? ' danger-button' : ''}`}
          aria-label={`Yes, ${action} ${label}`}
          onClick={onConfirm}
        >
          Yes
        </button>
        <button type="button" className="quiet-button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function MenuDropdown({
  roles,
  menuItems,
  onChange,
  disabled,
}: {
  roles: RoleSet;
  menuItems: string[] | null;
  onChange: (keys: string[] | null) => void;
  disabled: boolean;
}) {
  const available = new Set(staffMenusFor(roles));
  const checked = staffMenusFor(roles, menuItems);

  return (
    <details className="employee-menu-dropdown">
      <summary>Access ({checked.length} selected)</summary>
      <fieldset disabled={disabled}>
        <legend>Employee menu</legend>
        {available.size < STAFF_MENU_KEYS.length && (
          <p className="subtle">
            Assign a role that grants access to enable an unavailable menu.
          </p>
        )}
        {STAFF_MENU_KEYS.map((key) => (
          <label key={key}>
            <input
              type="checkbox"
              checked={checked.includes(key)}
              disabled={!available.has(key)}
              onChange={() =>
                onChange(
                  checked.includes(key)
                    ? checked.filter((item) => item !== key)
                    : [...checked, key],
                )
              }
            />
            <span>{staffMenuLabels[key] ?? key}</span>
          </label>
        ))}
        {menuItems !== null && (
          <button
            type="button"
            className="quiet-button"
            onClick={() => onChange(null)}
          >
            Use default menus
          </button>
        )}
      </fieldset>
    </details>
  );
}

export default function Employees({
  role,
  userId,
  showTitle = true,
}: {
  role: RoleSet;
  userId: string;
  showTitle?: boolean;
}) {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selectedRole, setSelectedRole] = useState('');
  const [newMenuItems, setNewMenuItems] = useState<string[] | null>(null);
  const [details, setDetails] = useState<LoginDetails | null>(null);
  const [revealDetails, setRevealDetails] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [editor, setEditor] = useState<{
    employee: Employee;
    mode: EditorMode;
  } | null>(null);
  const [editorError, setEditorError] = useState('');
  const [draftRoles, setDraftRoles] = useState<string[]>([]);
  const [accessOpen, setAccessOpen] = useState(false);
  const [accessMenus, setAccessMenus] = useState<string[] | null>(null);
  const [accessLoaded, setAccessLoaded] = useState(false);
  const [accessLabels, setAccessLabels] = useState<Record<string, string>>({});
  const [accessShortcuts, setAccessShortcuts] = useState<AccessShortcut[]>([]);
  const [editingAccessItem, setEditingAccessItem] = useState<{
    id: string;
    label: string;
  } | null>(null);
  const [accessRowAction, setAccessRowAction] = useState<{
    id: string;
    mode: 'view' | 'delete';
  } | null>(null);
  const [addingAccess, setAddingAccess] = useState(false);
  const [confirmAccessChange, setConfirmAccessChange] = useState(false);
  const [newAccessDestination, setNewAccessDestination] = useState('');
  const [newAccessLabel, setNewAccessLabel] = useState('');
  const visibleAccessItems = accessMenus ?? STAFF_MENU_KEYS;
  const accessRows = [
    ...visibleAccessItems.map((key) => ({
      id: key,
      target: key,
      label: accessLabels[key] ?? staffMenuLabels[key] ?? key,
      shortcutIndex: -1,
    })),
    ...accessShortcuts.map(({ target, label }, index) => ({
      id: `shortcut-${index}`,
      target,
      label,
      shortcutIndex: index,
    })),
  ];
  const [editedMenuItems, setEditedMenuItems] = useState<string[] | null>(null);
  const [deactivateId, setDeactivateId] = useState<string | null>(null);
  const assignable = STAFF_ROLES.filter(
    (value) => hasAnyRole(role, ['SUPER_ADMIN']) || value !== 'CLINIC_ADMIN',
  );

  const load = useCallback(async () => {
    if (!canPerform(role, 'staff.read')) return;
    setLoading(true);
    try {
      setEmployees(await api<Employee[]>('/operations/staff'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load employees.');
    } finally {
      setLoading(false);
    }
  }, [role]);
  useEffect(() => {
    void load();
  }, [load]);

  async function createEmployee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setError('');
    setNotice('');
    if (!selectedRole) {
      setError('Choose an account role before creating the account.');
      return;
    }
    const email = String(data.get('email')).trim().toLowerCase();
    setBusy(true);
    try {
      const credentials = await api<Partial<LoginDetails> & Delivery>(
        '/operations/staff',
        {
          method: 'POST',
          body: JSON.stringify({
            firstName: data.get('firstName'),
            lastName: data.get('lastName'),
            email,
            role: selectedRole,
            assisted: data.has('assisted'),
            ...(selectedRole === 'PATIENT'
              ? { patientId: data.get('patientId') }
              : { ...employeeProfileFromForm(data), menuItems: newMenuItems }),
          }),
        },
      );
      setDetails(credentials.password ? (credentials as LoginDetails) : null);
      setRevealDetails(false);
      form.reset();
      setSelectedRole('');
      setNewMenuItems(null);
      await load();
      setNotice(
        credentials.password
          ? 'Account created. Share the temporary password privately.'
          : credentials.queued
            ? 'Account created and invitation queued.'
            : credentials.delivered
              ? 'Account created and invitation sent.'
              : 'Account created. Email delivery was unavailable. The account holder can request a new invitation.',
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to create employee.');
    } finally {
      setBusy(false);
    }
  }
  async function updateEmployee(path: string, body: object, message: string) {
    setBusy(true);
    setEditorError('');
    setError('');
    setNotice('');
    try {
      await api(path, { method: 'POST', body: JSON.stringify(body) });
      setDeactivateId(null);
      setEditor(null);
      await load();
      setNotice(message);
    } catch (e) {
      setEditorError(
        e instanceof Error ? e.message : 'Unable to update employee.',
      );
    } finally {
      setBusy(false);
    }
  }
  function openEditor(employee: Employee, mode: EditorMode) {
    if (mode === 'roles') setDraftRoles(employeeRoles(employee));
    setEditor({ employee, mode });
    setEditedMenuItems(employee.menuItems ?? null);
    setDeactivateId(null);
    setEditorError('');
  }
  async function openAccess() {
    setAccessOpen(true);
    setAccessMenus(null);
    setAccessLabels({});
    setAccessShortcuts([]);
    setAccessLoaded(false);
    setEditingAccessItem(null);
    setAccessRowAction(null);
    setConfirmAccessChange(false);
    setAddingAccess(false);
    setEditorError('');
    setBusy(true);
    try {
      const result = await api<WorkspaceAccess>('/operations/access/menus');
      setAccessMenus(result.menuItems);
      setAccessLabels(result.labels);
      setAccessShortcuts(result.shortcuts);
      setAccessLoaded(true);
    } catch (error) {
      setEditorError(
        error instanceof Error
          ? error.message
          : 'Unable to load access settings.',
      );
    } finally {
      setBusy(false);
    }
  }
  async function saveAccess(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !accessLoaded ||
      busy ||
      editingAccessItem ||
      addingAccess ||
      accessRowAction?.mode === 'delete'
    )
      return;
    setEditorError('');
    setBusy(true);
    try {
      await api('/operations/access/menus', {
        method: 'PATCH',
        body: JSON.stringify({
          menuItems: accessMenus,
          labels: accessLabels,
          shortcuts: accessShortcuts,
        }),
      });
      setAccessOpen(false);
      setNotice(
        'Workspace access updated. Refresh the workspace to see the changes.',
      );
    } catch (error) {
      setEditorError(
        error instanceof Error
          ? error.message
          : 'Unable to save access settings.',
      );
    } finally {
      setBusy(false);
    }
  }
  async function saveEditor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || busy || editor.mode === 'view') return;
    const form = new FormData(event.currentTarget);
    const { employee, mode } = editor;
    setEditorError('');
    const roles = draftRoles;
    if (mode === 'roles' && roles.length === 0) {
      setEditorError('Choose at least one staff role.');
      return;
    }
    if (
      mode === 'delete' &&
      String(form.get('confirmEmail')).trim().toLowerCase() !==
        employee.email.toLowerCase()
    ) {
      setEditorError('Enter the employee email exactly to confirm deletion.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const path =
        '/operations/staff/' +
        employee.id +
        (mode === 'password'
          ? '/password'
          : mode === 'menu'
            ? '/menu'
            : mode === 'roles'
              ? '/role'
              : '');
      const body =
        mode === 'edit'
          ? {
              firstName: form.get('firstName'),
              lastName: form.get('lastName'),
              email: form.get('email'),
              ...(employee.role === 'PATIENT'
                ? {}
                : employeeProfileFromForm(form)),
            }
          : mode === 'password'
            ? { assisted: form.has('assisted') }
            : mode === 'menu'
              ? { menuItems: editedMenuItems }
              : mode === 'roles'
                ? { roles }
                : undefined;
      const result = await api<
        Partial<LoginDetails> & Delivery & { message?: string }
      >(path, {
        method:
          mode === 'edit' || mode === 'menu'
            ? 'PATCH'
            : mode === 'delete'
              ? 'DELETE'
              : 'POST',
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (mode === 'password') {
        setDetails(result.password ? (result as LoginDetails) : null);
        setRevealDetails(false);
      } else if (details?.email === employee.email) setDetails(null);
      setEditor(null);
      await load();
      setNotice(
        mode === 'edit'
          ? result.pendingEmail
            ? result.queued
              ? 'Verification queued. The current email remains active until confirmed.'
              : result.delivered
                ? 'Verification sent. The current email remains active until confirmed.'
                : 'Email change pending. The new address can request verification again.'
            : result.invitationPending
              ? result.queued
                ? 'Replacement invitation queued for the corrected address.'
                : result.delivered
                  ? 'Replacement invitation sent to the corrected address.'
                  : 'Email updated. The new address can request another invitation.'
              : 'Employee details updated.'
          : mode === 'menu'
            ? 'Employee menu updated.'
            : mode === 'roles'
              ? 'Employee roles updated.'
              : mode === 'password'
                ? result.password
                  ? 'Temporary password issued. Previous sessions ended.'
                  : result.queued
                    ? 'Activation email queued. Previous sessions ended.'
                    : result.delivered
                      ? 'Activation email sent. Previous sessions ended.'
                      : 'Previous sessions ended. Email delivery was unavailable. The account holder can request another invitation.'
                : (result.message ?? 'Employee removed.'),
      );
    } catch (e) {
      setEditorError(
        e instanceof Error ? e.message : 'Unable to update employee.',
      );
    } finally {
      setBusy(false);
    }
  }
  async function copyDetails() {
    if (!details) return;
    try {
      await navigator.clipboard.writeText(
        `Clinic login\n${window.location.origin}\nEmail: ${details.email}\nTemporary password: ${details.password}\nExpires: ${new Date(details.temporaryPasswordExpiresAt).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' })} (Nairobi time)`,
      );
      setNotice(
        'Login details copied. Share them directly with the account holder.',
      );
    } catch {
      setError(
        'Clipboard access is unavailable. Reveal the password and copy the details manually.',
      );
    }
  }
  const canManage = (employee: Employee) =>
    employee.id !== userId &&
    employee.role !== 'SUPER_ADMIN' &&
    (hasAnyRole(role, ['SUPER_ADMIN']) || employee.role !== 'CLINIC_ADMIN');
  const canEditRoles = (employee: Employee) =>
    employee.role !== 'PATIENT' && canManage(employee);
  const visible = employees.filter((employee) => {
    const term = search.trim().toLowerCase();
    return (
      (roleFilter
        ? employeeRoles(employee).includes(roleFilter)
        : employee.role !== 'PATIENT') &&
      (!statusFilter || employee.active === (statusFilter === 'active')) &&
      `${employee.firstName} ${employee.lastName} ${employee.email} ${employee.employeeIdNumber ?? ''} ${employee.employeeContact ?? ''}`
        .toLowerCase()
        .includes(term)
    );
  });
  const pageCount = Math.max(1, Math.ceil(visible.length / EMPLOYEES_PER_PAGE));
  const currentPage = Math.min(page, pageCount);
  const pageStart = (currentPage - 1) * EMPLOYEES_PER_PAGE;
  const pageEnd = Math.min(pageStart + EMPLOYEES_PER_PAGE, visible.length);
  if (!canPerform(role, 'staff.create'))
    return (
      <p className="alert error">
        Employee administration is restricted to administrators.
      </p>
    );

  return (
    <section
      className="employees-page motion-page"
      aria-label="Employee administration"
    >
      {showTitle && <h1>Employees</h1>}
      {error && (
        <p className="alert error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="alert success" role="status">
          {notice}
        </p>
      )}
      {details && (
        <section
          className="panel employee-login-details"
          aria-label="New account login details"
        >
          <div className="panel-heading">
            <h2>Account ready to use</h2>
            <button
              className="quiet-button"
              onClick={() => {
                setDetails(null);
                setRevealDetails(false);
              }}
            >
              Dismiss details
            </button>
          </div>
          <p>
            {roleLabel([details.role, ...(details.additionalRoles ?? [])])} ·{' '}
            <strong>{details.email}</strong>
          </p>
          <div className="employee-password">
            <label>
              Temporary password
              <span className="password-field">
                <input
                  readOnly
                  type={revealDetails ? 'text' : 'password'}
                  value={details.password}
                  autoComplete="off"
                />
                <PasswordVisibilityButton
                  visible={revealDetails}
                  onToggle={() => setRevealDetails((value) => !value)}
                  label="temporary password"
                />
              </span>
            </label>
            <button
              type="button"
              className="quiet-button"
              onClick={() => void copyDetails()}
            >
              Copy email and password
            </button>
          </div>
          <p className="subtle">
            Expires{' '}
            {new Date(details.temporaryPasswordExpiresAt).toLocaleString(
              'en-KE',
              { timeZone: 'Africa/Nairobi' },
            )}{' '}
            (Nairobi time). The account holder sets a new password at sign-in.
          </p>
        </section>
      )}
      <div className="employee-setup-grid">
        <section className="panel employee-create">
          <div className="employee-section-heading">
            <WorkareaIcon area="patient" />
            <div>
              <h2>
                {selectedRole === 'PATIENT'
                  ? 'Create patient portal account'
                  : 'Add an employee'}
              </h2>
              <p>Fill in the details below to create an account.</p>
            </div>
          </div>
          <form className="form-grid" onSubmit={createEmployee}>
            <label>
              First name
              <input
                name="firstName"
                placeholder="Enter first name"
                required
                maxLength={80}
                autoComplete="given-name"
              />
            </label>
            <label>
              Last name
              <input
                name="lastName"
                placeholder="Enter last name"
                required
                maxLength={80}
                autoComplete="family-name"
              />
            </label>
            {selectedRole !== 'PATIENT' && <EmployeeProfileInputs />}
            <label className="full">
              Login email
              <input
                name="email"
                placeholder="Enter email address"
                type="email"
                required
                maxLength={254}
                autoComplete="off"
              />
            </label>
            <label className="full">
              User Role
              <select
                value={selectedRole}
                required
                disabled={busy}
                onChange={(event) => {
                  setSelectedRole(event.target.value);
                  setNewMenuItems(null);
                }}
              >
                <option value="" disabled>
                  Choose an account role
                </option>
                {[...assignable, 'PATIENT'].map((value) => (
                  <option key={value} value={value}>
                    {roleNames[value]}
                  </option>
                ))}
              </select>
            </label>
            {selectedRole && selectedRole !== 'PATIENT' && (
              <div className="full">
                <MenuDropdown
                  roles={selectedRole}
                  menuItems={newMenuItems}
                  onChange={setNewMenuItems}
                  disabled={busy}
                />
              </div>
            )}
            {selectedRole === 'PATIENT' && (
              <RecordPicker
                kind="patients"
                name="patientId"
                label="Patient record"
              />
            )}
            <label className="full">
              <input type="checkbox" name="assisted" /> Use an assisted
              temporary password instead of email
            </label>
            <button
              className="wide-button employee-create-button"
              disabled={busy}
              aria-busy={busy}
            >
              <WorkareaIcon area="patient" />
              {busy
                ? 'Creating account…'
                : selectedRole === 'PATIENT'
                  ? 'Create patient login'
                  : 'Create employee login'}
            </button>
          </form>
        </section>
        <aside className="panel employee-help">
          <div className="employee-help-heading">
            <Image
              className="employee-help-art"
              src="/images/employees-clinic-team.webp"
              alt=""
              width={156}
              height={104}
            />
            <p>
              <WorkareaIcon area="audit" /> How it works
            </p>
            <h2>One account per person</h2>
          </div>
          <ol>
            <li>Enter the employee?s name and email.</li>
            <li>Choose their user role.</li>
            <li>Create the account to send an activation link.</li>
            <li>Copy the login details and share them with the employee.</li>
          </ol>
          <div className="employee-help-notes">
            <p>
              <WorkareaIcon area="patient" />
              Employees use the same sign-in page. Their role controls the
              screens and actions available to them.
            </p>
            <p>
              <WorkareaIcon area="lock" />
              Passwords are stored as hashes and are never listed alongside
              existing accounts.
            </p>
          </div>
        </aside>
      </div>
      <section className="panel employee-directory">
        <div className="panel-heading">
          <div className="employee-section-heading">
            <span className="employee-directory-icon">
              <WorkareaIcon area="team" />
            </span>
            <div>
              <h2>Employee directory</h2>
              <p>Search, view and manage employee accounts</p>
            </div>
          </div>
          <button
            type="button"
            className="quiet-button employee-directory-role-button"
            disabled={busy}
            onClick={() => void openAccess()}
          >
            <WorkareaIcon area="audit" />
            Edit access
          </button>
          <div className="employee-directory-tools">
            <span className="employee-count">
              <WorkareaIcon area="team" />
              {visible.length} shown
            </span>
            <button
              type="button"
              className="quiet-button"
              disabled={loading || busy}
              onClick={() => {
                setError('');
                void load();
              }}
            >
              <WorkareaIcon area="refresh" />
              Refresh list
            </button>
          </div>
        </div>
        <div className="employee-directory-filters">
          <label className="employee-search">
            <span className="employee-search-input">
              <WorkareaIcon area="search" />
              <input
                aria-label="Search employees"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                placeholder="Name, email, ID or contact"
              />
            </span>
          </label>
          <label>
            Role
            <select
              value={roleFilter}
              onChange={(event) => {
                setRoleFilter(event.target.value);
                setPage(1);
              }}
            >
              <option value="">All employees</option>
              {['SUPER_ADMIN', ...STAFF_ROLES, 'PATIENT'].map((value) => (
                <option key={value} value={value}>
                  {roleNames[value]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Status
            <select
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value);
                setPage(1);
              }}
            >
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>
        </div>
        {loading ? (
          <LoadingState label="Loading employee accounts…" />
        ) : (
          <div className="employee-directory-results">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    {directoryColumns.map((label) => (
                      <th key={label} scope="col">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visible.slice(pageStart, pageEnd).map((employee) => (
                    <tr key={employee.id}>
                      <td>
                        <strong>
                          {employee.firstName} {employee.lastName}
                        </strong>
                        {employee.id === userId && <small> (you)</small>}
                      </td>
                      <td>
                        {employee.employeeIdNumber || (
                          <span aria-label="No ID number">—</span>
                        )}
                      </td>
                      <td>
                        <span className="employee-directory-cell">
                          <WorkareaIcon area="call" />
                          {employee.employeeContact || (
                            <span aria-label="No contact">—</span>
                          )}
                        </span>
                      </td>
                      <td>
                        <span className="employee-directory-cell">
                          <WorkareaIcon area="mail" />
                          {employee.email}
                        </span>
                      </td>
                      <td>
                        <span className="employee-directory-cell">
                          <WorkareaIcon area="patient" />
                          {roleLabel(employeeRoles(employee))}
                        </span>
                      </td>
                      <td>
                        <span
                          className="employee-status"
                          data-active={employee.active}
                        >
                          {employee.active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td>
                        <div className="employee-management-buttons">
                          <button
                            type="button"
                            className="quiet-button"
                            disabled={busy}
                            onClick={() => openEditor(employee, 'view')}
                          >
                            <WorkareaIcon area="eye" />
                            View
                          </button>
                          {canManage(employee) && (
                            <>
                              <button
                                type="button"
                                className="quiet-button"
                                disabled={busy}
                                onClick={() => openEditor(employee, 'edit')}
                              >
                                <WorkareaIcon area="edit" />
                                Edit
                              </button>
                              <button
                                type="button"
                                className="quiet-button danger-button"
                                disabled={busy}
                                onClick={() => openEditor(employee, 'delete')}
                              >
                                <WorkareaIcon area="delete" />
                                Delete
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!visible.length && (
                    <tr>
                      <td colSpan={directoryColumns.length} className="empty">
                        No matching accounts.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="employee-directory-pagination">
              <span role="status">
                {visible.length
                  ? `Showing ${pageStart + 1}–${pageEnd} of ${visible.length} employees`
                  : 'Showing 0 employees'}
              </span>
              <nav aria-label="Employee directory pages">
                <button
                  type="button"
                  aria-label="Previous page"
                  disabled={currentPage <= 1}
                  onClick={() => setPage(currentPage - 1)}
                >
                  <WorkareaIcon area="previous" />
                </button>
                <span
                  aria-current="page"
                  aria-label={`Page ${currentPage} of ${pageCount}`}
                >
                  {currentPage}
                </span>
                <button
                  type="button"
                  aria-label="Next page"
                  disabled={currentPage >= pageCount}
                  onClick={() => setPage(currentPage + 1)}
                >
                  <WorkareaIcon area="next" />
                </button>
              </nav>
            </div>
          </div>
        )}
      </section>
      {!showTitle && (
        <footer className="employee-footer">
          <WorkareaIcon area="audit" />
          Applewood Medical Centre
        </footer>
      )}
      {accessOpen && (
        <AnimatedDialog
          title="Edit access"
          className="employee-access-dialog"
          closeLabel="Close"
          dismissible={!busy}
          onClose={() => setAccessOpen(false)}
        >
          <h2>Edit access</h2>
          <p>Rename workspace menus or add shortcuts to existing areas.</p>
          {editorError && (
            <p className="alert error" role="alert">
              {editorError}
            </p>
          )}
          <form className="form-stack employee-editor" onSubmit={saveAccess}>
            <ul className="employee-access-list" aria-label="Access list">
              {accessRows.map(({ id, target, label, shortcutIndex }) => (
                <li
                  key={id}
                  data-editing={
                    editingAccessItem?.id === id || accessRowAction?.id === id
                  }
                >
                  <WorkareaIcon area="team" />
                  {editingAccessItem?.id === id ? (
                    <div className="employee-access-inline">
                      <label>
                        Display name
                        <input
                          maxLength={60}
                          value={editingAccessItem.label}
                          disabled={confirmAccessChange}
                          onChange={(event) =>
                            setEditingAccessItem({
                              id,
                              label: event.target.value,
                            })
                          }
                        />
                      </label>
                      {confirmAccessChange ? (
                        <AccessConfirmation
                          action="edit"
                          label={label}
                          onCancel={() => setConfirmAccessChange(false)}
                          onConfirm={() => {
                            const name = editingAccessItem.label.trim();
                            if (shortcutIndex < 0)
                              setAccessLabels((values) => ({
                                ...values,
                                [target]: name,
                              }));
                            else
                              setAccessShortcuts((items) =>
                                items.map((item, index) =>
                                  index === shortcutIndex
                                    ? { ...item, label: name }
                                    : item,
                                ),
                              );
                            setEditingAccessItem(null);
                            setConfirmAccessChange(false);
                          }}
                        />
                      ) : (
                        <div className="employee-access-row-actions">
                          <button
                            type="button"
                            className="quiet-button"
                            disabled={!editingAccessItem.label.trim()}
                            onClick={() => setConfirmAccessChange(true)}
                          >
                            Apply name
                          </button>
                          <button
                            type="button"
                            className="quiet-button"
                            onClick={() => setEditingAccessItem(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      <span className="employee-access-name">
                        <strong>{label}</strong>
                        {shortcutIndex >= 0 && (
                          <small>
                            Shortcut to {staffMenuLabels[target] ?? target}
                          </small>
                        )}
                      </span>
                      <div className="employee-access-row-actions employee-access-buttons">
                        <button
                          type="button"
                          className="employee-access-edit"
                          disabled={
                            busy ||
                            !accessLoaded ||
                            !!editingAccessItem ||
                            addingAccess
                          }
                          aria-label={`View ${label} access`}
                          aria-expanded={
                            accessRowAction?.id === id &&
                            accessRowAction.mode === 'view'
                          }
                          onClick={() =>
                            setAccessRowAction((current) =>
                              current?.id === id && current.mode === 'view'
                                ? null
                                : { id, mode: 'view' },
                            )
                          }
                        >
                          <WorkareaIcon area="eye" />
                          View
                        </button>
                        <button
                          type="button"
                          className="employee-access-edit"
                          disabled={
                            busy ||
                            !accessLoaded ||
                            !!editingAccessItem ||
                            addingAccess
                          }
                          aria-label={`Edit ${label} access`}
                          onClick={() => {
                            setAccessRowAction(null);
                            setEditingAccessItem({ id, label });
                          }}
                        >
                          <WorkareaIcon area="edit" />
                          Edit
                        </button>
                        {(target !== 'staff' || shortcutIndex >= 0) && (
                          <button
                            type="button"
                            className="employee-access-edit employee-access-delete"
                            disabled={
                              busy ||
                              !accessLoaded ||
                              !!editingAccessItem ||
                              addingAccess
                            }
                            aria-label={`Delete ${label} access`}
                            onClick={() =>
                              setAccessRowAction({ id, mode: 'delete' })
                            }
                          >
                            <WorkareaIcon area="delete" />
                            Delete
                          </button>
                        )}
                      </div>
                      {accessRowAction?.id === id && (
                        <div className="employee-access-inline">
                          {accessRowAction.mode === 'view' ? (
                            <dl className="employee-access-details">
                              <div>
                                <dt>Display name</dt>
                                <dd>{label}</dd>
                              </div>
                              <div>
                                <dt>Destination</dt>
                                <dd>{menuDestination(target)}</dd>
                              </div>
                            </dl>
                          ) : (
                            <AccessConfirmation
                              action="delete"
                              label={label}
                              onCancel={() => setAccessRowAction(null)}
                              onConfirm={() => {
                                if (shortcutIndex < 0)
                                  setAccessMenus(
                                    visibleAccessItems.filter(
                                      (item) => item !== target,
                                    ),
                                  );
                                else
                                  setAccessShortcuts((items) =>
                                    items.filter(
                                      (_, index) => index !== shortcutIndex,
                                    ),
                                  );
                                setAccessRowAction(null);
                              }}
                            />
                          )}
                        </div>
                      )}
                    </>
                  )}
                </li>
              ))}
            </ul>
            <div className="employee-access-tools">
              <button
                type="button"
                className="quiet-button employee-access-add"
                aria-expanded={addingAccess}
                disabled={busy || !accessLoaded || !!editingAccessItem}
                onClick={() => {
                  setAccessRowAction(null);
                  setNewAccessLabel('');
                  setNewAccessDestination('');
                  setConfirmAccessChange(false);
                  setAddingAccess((current) => !current);
                }}
              >
                ＋ Add access
              </button>
              {visibleAccessItems.length < STAFF_MENU_KEYS.length && (
                <button
                  type="button"
                  className="quiet-button"
                  disabled={busy || !!editingAccessItem || addingAccess}
                  onClick={() => setAccessMenus(null)}
                >
                  Show all standard menus
                </button>
              )}
            </div>
            {addingAccess && (
              <div className="employee-access-new">
                <label>
                  Destination
                  <select
                    value={newAccessDestination}
                    disabled={confirmAccessChange}
                    onChange={(event) =>
                      setNewAccessDestination(event.target.value)
                    }
                  >
                    <option value="" disabled>
                      Choose a destination
                    </option>
                    {menuDestinations.map((title) => (
                      <option key={title} value={title}>
                        {title}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Display name
                  <input
                    value={newAccessLabel}
                    maxLength={60}
                    disabled={confirmAccessChange}
                    placeholder="Enter a menu name"
                    onChange={(event) => setNewAccessLabel(event.target.value)}
                  />
                </label>
                {confirmAccessChange ? (
                  <AccessConfirmation
                    action="add"
                    label={newAccessLabel.trim()}
                    onCancel={() => setConfirmAccessChange(false)}
                    onConfirm={() => {
                      setAccessShortcuts((items) => [
                        ...items,
                        {
                          target: newAccessDestination,
                          label: newAccessLabel.trim(),
                        },
                      ]);
                      setAddingAccess(false);
                      setConfirmAccessChange(false);
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    className="quiet-button"
                    disabled={
                      !newAccessDestination ||
                      !newAccessLabel.trim() ||
                      accessShortcuts.length >= 25
                    }
                    onClick={() => setConfirmAccessChange(true)}
                  >
                    Add to list
                  </button>
                )}
              </div>
            )}
            <button
              type="submit"
              className="wide-button employee-access-save"
              disabled={
                busy ||
                !accessLoaded ||
                !!editingAccessItem ||
                addingAccess ||
                accessRowAction?.mode === 'delete'
              }
            >
              {busy && accessLoaded ? 'Saving…' : 'Save access'}
            </button>
          </form>
        </AnimatedDialog>
      )}
      {editor && (
        <AnimatedDialog
          title={editorTitles[editor.mode]}
          className={
            editor.mode === 'roles' ? 'employee-roles-dialog' : undefined
          }
          closeLabel="Close"
          dismissible={!busy}
          onClose={() => {
            setEditor(null);
          }}
        >
          {editor.mode === 'roles' ? (
            <>
              <header className="employee-roles-heading">
                <span className="employee-directory-icon">
                  <WorkareaIcon area="team" />
                </span>
                <div>
                  <h2>Edit roles</h2>
                  <p>Update the roles for this user</p>
                </div>
              </header>
            </>
          ) : (
            <>
              <h2>{editorTitles[editor.mode]}</h2>
              <p className="subtle">
                {editor.employee.firstName} {editor.employee.lastName} ·{' '}
                {editor.employee.email}
              </p>
            </>
          )}
          {editorError && (
            <p className="alert error" role="alert">
              {editorError}
            </p>
          )}
          {editor.mode === 'view' ? (
            <>
              {editor.employee.role !== 'PATIENT' && (
                <>
                  <p>
                    <strong>ID Number</strong>{' '}
                    {editor.employee.employeeIdNumber || 'Not provided'}
                  </p>
                  <p>
                    <strong>Contact</strong>{' '}
                    {editor.employee.employeeContact || 'Not provided'}
                  </p>
                </>
              )}
              <p>
                <strong>Assigned roles</strong>{' '}
                {roleLabel(employeeRoles(editor.employee))}
              </p>
              {editor.employee.role !== 'PATIENT' && (
                <p>
                  <strong>Visible menus</strong>{' '}
                  {staffMenusFor(
                    employeeRoles(editor.employee),
                    editor.employee.menuItems,
                  )
                    .map((key) => staffMenuLabels[key] ?? key)
                    .join(', ') || 'Dashboard only'}
                </p>
              )}
              <p>
                <strong>Account status</strong>{' '}
                {editor.employee.active ? 'Active' : 'Inactive'}
              </p>
              {canManage(editor.employee) && (
                <div className="employee-management-buttons">
                  {canEditRoles(editor.employee) && (
                    <button
                      type="button"
                      className="quiet-button"
                      disabled={busy}
                      onClick={() => openEditor(editor.employee, 'roles')}
                    >
                      Edit roles
                    </button>
                  )}
                  {editor.employee.role !== 'PATIENT' && (
                    <button
                      type="button"
                      className="quiet-button"
                      disabled={busy}
                      onClick={() => openEditor(editor.employee, 'menu')}
                    >
                      Edit menu
                    </button>
                  )}
                  <button
                    type="button"
                    className="quiet-button"
                    disabled={busy}
                    onClick={() => openEditor(editor.employee, 'password')}
                  >
                    Reset password
                  </button>
                  {editor.employee.active ? (
                    deactivateId === editor.employee.id ? (
                      <>
                        <button
                          type="button"
                          className="quiet-button"
                          disabled={busy}
                          onClick={() =>
                            void updateEmployee(
                              `/operations/staff/${editor.employee.id}/deactivate`,
                              {},
                              'Employee account deactivated.',
                            )
                          }
                        >
                          Confirm deactivation
                        </button>
                        <button
                          type="button"
                          className="quiet-button"
                          disabled={busy}
                          onClick={() => setDeactivateId(null)}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="quiet-button"
                        disabled={busy}
                        onClick={() => setDeactivateId(editor.employee.id)}
                      >
                        Deactivate
                      </button>
                    )
                  ) : (
                    <button
                      type="button"
                      className="quiet-button"
                      disabled={busy}
                      onClick={() =>
                        void updateEmployee(
                          `/operations/staff/${editor.employee.id}/reactivate`,
                          {},
                          'Employee account reactivated.',
                        )
                      }
                    >
                      Reactivate
                    </button>
                  )}
                </div>
              )}
            </>
          ) : (
            <form className="form-stack employee-editor" onSubmit={saveEditor}>
              {editor.mode === 'roles' && (
                <section
                  className="employee-roles-access"
                  aria-labelledby="employee-roles-access-title"
                >
                  <h3 id="employee-roles-access-title">
                    <WorkareaIcon area="menu" />
                    Access
                  </h3>
                  <ul>
                    {STAFF_MENU_KEYS.map((key) => {
                      const allowed = staffMenusFor(draftRoles).includes(key);
                      const visible =
                        allowed &&
                        (editor.employee.menuItems == null ||
                          editor.employee.menuItems.includes(key));
                      return (
                        <li key={key}>
                          <span>{staffMenuLabels[key] ?? key}</span>
                          <span
                            className="employee-status"
                            data-active={visible}
                          >
                            {visible
                              ? 'Visible'
                              : allowed
                                ? 'Hidden'
                                : 'Requires role'}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}
              {editor.mode === 'roles' && (
                <div className="employee-roles-panel">
                  <div className="employee-roles-panel-heading">
                    <h3 id="employee-assigned-roles">
                      <WorkareaIcon area="audit" />
                      Assigned roles
                    </h3>
                    <span>
                      <WorkareaIcon area="sliders" />
                      Select one or more roles
                    </span>
                  </div>
                  <fieldset
                    aria-labelledby="employee-assigned-roles"
                    disabled={busy}
                  >
                    <div className="employee-roles-columns" aria-hidden="true">
                      <span>Select</span>
                      <span>Role</span>
                      <span>Description</span>
                      <span>Status</span>
                      <span>Actions</span>
                    </div>
                    {[
                      ...new Set([
                        ...employeeRoles(editor.employee),
                        ...assignable,
                      ]),
                    ].map((value) => {
                      const selected = draftRoles.includes(value);
                      const [icon, description] = roleDetails[value];
                      const toggle = () =>
                        setDraftRoles((current) =>
                          current.includes(value)
                            ? current.filter((item) => item !== value)
                            : value === 'CLINIC_ADMIN'
                              ? [value, ...current]
                              : [...current, value],
                        );
                      return (
                        <div
                          key={value}
                          className="employee-role-option"
                          data-selected={selected}
                        >
                          <input
                            aria-label={roleNames[value]}
                            id={`employee-role-${value}`}
                            type="checkbox"
                            name="roles"
                            value={value}
                            checked={selected}
                            onChange={toggle}
                          />
                          <label htmlFor={`employee-role-${value}`}>
                            <WorkareaIcon area={icon} />
                            <strong>{roleNames[value]}</strong>
                          </label>
                          <span className="employee-role-description">
                            {description}
                          </span>
                          <span
                            className="employee-status"
                            data-active={selected}
                          >
                            {selected ? 'Assigned' : 'Available'}
                          </span>
                          <button
                            type="button"
                            className="quiet-button employee-role-action"
                            aria-label={`${selected ? 'Remove' : 'Add'} ${roleNames[value]}`}
                            onClick={toggle}
                          >
                            <WorkareaIcon area="edit" />
                            Edit
                          </button>
                        </div>
                      );
                    })}
                  </fieldset>
                </div>
              )}
              {editor.mode === 'menu' && (
                <MenuDropdown
                  roles={employeeRoles(editor.employee)}
                  menuItems={editedMenuItems}
                  onChange={setEditedMenuItems}
                  disabled={busy}
                />
              )}
              {editor.mode === 'edit' && (
                <>
                  <label>
                    First name
                    <input
                      name="firstName"
                      defaultValue={editor.employee.firstName}
                      required
                      maxLength={80}
                    />
                  </label>
                  <label>
                    Last name
                    <input
                      name="lastName"
                      defaultValue={editor.employee.lastName}
                      required
                      maxLength={80}
                    />
                  </label>
                  {editor.employee.role !== 'PATIENT' && (
                    <EmployeeProfileInputs employee={editor.employee} />
                  )}
                  <label>
                    Login email
                    <input
                      name="email"
                      type="email"
                      defaultValue={editor.employee.email}
                      required
                      maxLength={254}
                    />
                  </label>
                </>
              )}
              {editor.mode === 'password' && (
                <label>
                  <input type="checkbox" name="assisted" /> Use an assisted
                  temporary password instead of email
                </label>
              )}
              {editor.mode === 'delete' && (
                <>
                  <p className="alert error">
                    Unused accounts are permanently deleted. Accounts with
                    clinic activity are deactivated and their history is
                    preserved.
                  </p>
                  <label>
                    Type {editor.employee.email} to confirm
                    <input
                      name="confirmEmail"
                      type="email"
                      required
                      autoComplete="off"
                    />
                  </label>
                </>
              )}
              {editor.mode === 'roles' ? (
                <div className="employee-roles-actions">
                  <button
                    type="button"
                    className="quiet-button"
                    disabled={busy}
                    onClick={() => setEditor(null)}
                  >
                    <WorkareaIcon area="refresh" />
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="wide-button"
                    disabled={busy}
                    aria-busy={busy}
                  >
                    <WorkareaIcon area="save" />
                    {busy ? 'Saving…' : 'Update Roles'}
                  </button>
                </div>
              ) : (
                <button
                  type="submit"
                  className={`wide-button${editor.mode === 'delete' ? ' danger-button' : ''}`}
                  disabled={busy}
                  aria-busy={busy}
                >
                  {busy
                    ? 'Saving…'
                    : editor.mode === 'edit'
                      ? 'Save employee details'
                      : editor.mode === 'menu'
                        ? 'Save menu'
                        : editor.mode === 'password'
                          ? 'Generate temporary password'
                          : 'Confirm removal'}
                </button>
              )}
            </form>
          )}
        </AnimatedDialog>
      )}
    </section>
  );
}
