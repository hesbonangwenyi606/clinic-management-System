export const ADMIN_ROLES: readonly string[];
export const CLINICIAN_ROLES: readonly string[];
export const STAFF_ROLES: readonly string[];
export type RoleSet = string | readonly string[];
/**
 * @param {string} action
 * @returns {string[]}
 */
export function rolesFor(action: string): string[];
export const STAFF_MENU_KEYS: readonly string[];
/** @type {Readonly<Record<string, readonly string[]>>} */
export const WORKSPACE_DESTINATIONS: Readonly<Record<string, readonly string[]>>;
/**
 * @param {RoleSet} role
 * @param {readonly string[] | null} [selected]
 * @returns {string[]}
 */
export function staffMenusFor(role: RoleSet, selected?: readonly string[] | null): string[];
/**
 * @param {RoleSet} role
 * @param {readonly string[]} allowed
 * @returns {boolean}
 */
export function hasAnyRole(role: RoleSet, allowed: readonly string[]): boolean;
/**
 * @param {RoleSet} role
 * @param {string} action
 * @returns {boolean}
 */
export function canPerform(role: RoleSet, action: string): boolean;
/**
 * @param {RoleSet} role
 * @returns {string[]}
 */
export function modulesFor(role: RoleSet): string[];
/**
 * @param {RoleSet} role
 * @param {string} key
 * @returns {boolean}
 */
export function canAccessModule(role: RoleSet, key: string): boolean;
/**
 * @param {RoleSet} role
 * @returns {string[]}
 */
export function careDepartmentsFor(role: RoleSet): string[];
/**
 * @param {RoleSet} role
 * @param {string} from
 * @returns {string[]}
 */
export function visitTransitionsFor(role: RoleSet, from: string): string[];
