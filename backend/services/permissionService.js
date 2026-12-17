/*
 * Role permission matrix (TC-013).
 *
 * Effective permission for a role is resolved in this order:
 *   1. an explicit per-role OVERRIDE ("allow" | "deny") always wins;
 *   2. otherwise a DIRECT grant to the role;
 *   3. otherwise INHERITED: a senior role inherits the direct grants of every
 *      junior role in ROLE_HIERARCHY (Admin > Instructor > TA > Learner).
 *
 * Overrides apply only to the role they are set on, so a child (junior) role
 * can be switched off (e.g. deny copilot:access for Learner) while its parents
 * keep the permission through their own inheritance.
 *
 * Every grant/override change is written to the audit log.
 * State is in-memory (as the original matrix was) and resets on restart.
 */
const { ROLE_HIERARCHY } = require("../config/roleHierarchy");
const { logPermissionChange } = require("./auditLogService");

const PERMISSIONS = Object.freeze([
    "view_courses",
    "edit_courses",
    "delete_courses",
    "view_users",
    "edit_users",
    "assign_roles",
    "view_assessments",
    "grade_assessments",
    "view_audit_log",
    "export_audit_log",
    "manage_notifications",
    "copilot:access",
]);

const DEFAULT_GRANTS = Object.freeze({
    Admin: [
        "view_courses", "edit_courses", "delete_courses",
        "view_users", "edit_users", "assign_roles",
        "view_assessments", "grade_assessments",
        "view_audit_log", "export_audit_log",
        "manage_notifications",
    ],
    Instructor: [
        "view_courses", "edit_courses",
        "view_users",
        "view_assessments", "grade_assessments",
        "manage_notifications",
    ],
    // Client community moderator (forum permissions live in config/forum.config.js).
    Moderator: ["view_courses", "view_users", "view_audit_log", "manage_notifications"],
    TA: ["view_courses", "view_users", "view_assessments", "grade_assessments"],
    // copilot:access is granted at the most junior level, so every role above
    // Learner inherits it.
    Learner: ["view_courses", "view_assessments", "manage_notifications", "copilot:access"],
});

let grants = clone(DEFAULT_GRANTS);
let overrides = {}; // { [role]: { [permission]: "allow" | "deny" } }

function clone(source) {
    return Object.fromEntries(Object.entries(source).map(([role, list]) => [role, [...list]]));
}

const KNOWN_ROLES = () => Object.keys(grants);

/** Maps DB/JWT role spellings ("ADMIN", "superadmin", "ta") onto matrix roles. */
function normalizeRole(role) {
    if (!role) return null;
    const value = String(role).trim().toLowerCase();
    if (value === "superadmin") return "Admin";
    return KNOWN_ROLES().find((known) => known.toLowerCase() === value) || null;
}

function isKnownPermission(permission) {
    return PERMISSIONS.includes(permission);
}

function hasDirectGrant(role, permission) {
    return (grants[role] || []).includes(permission);
}

/** Roles strictly junior to `role` in the hierarchy (empty if not in it). */
function juniorRoles(role) {
    const index = ROLE_HIERARCHY.indexOf(role);
    return index === -1 ? [] : ROLE_HIERARCHY.slice(index + 1);
}

/**
 * Explains how a role's permission was decided.
 * @returns {{ allowed: boolean, source: "override"|"direct"|"inherited"|"none", from?: string }}
 */
function resolve(role, permission) {
    const normalized = normalizeRole(role);
    if (!normalized || !isKnownPermission(permission)) return { allowed: false, source: "none" };

    const override = overrides[normalized]?.[permission];
    if (override) return { allowed: override === "allow", source: "override" };

    if (hasDirectGrant(normalized, permission)) return { allowed: true, source: "direct" };

    const from = juniorRoles(normalized).find((junior) => hasDirectGrant(junior, permission));
    if (from) return { allowed: true, source: "inherited", from };

    return { allowed: false, source: "none" };
}

function hasPermission(role, permission) {
    return resolve(role, permission).allowed;
}

/** Assign or remove a direct grant (the existing matrix toggle). */
function setGrant(role, permission, granted, actorRole) {
    const normalized = normalizeRole(role);
    if (!normalized) return { error: "ROLE_NOT_FOUND" };
    if (!isKnownPermission(permission)) return { error: "UNKNOWN_PERMISSION" };

    const current = new Set(grants[normalized]);
    granted ? current.add(permission) : current.delete(permission);
    grants[normalized] = [...current];

    const auditEntry = logPermissionChange({ actorRole, role: normalized, permission, granted: Boolean(granted) });
    return { role: normalized, permission, granted: Boolean(granted), auditEntry };
}

/**
 * Set ("allow" | "deny") or clear (null) a per-role override.
 */
function setOverride(role, permission, effect, actorRole) {
    const normalized = normalizeRole(role);
    if (!normalized) return { error: "ROLE_NOT_FOUND" };
    if (!isKnownPermission(permission)) return { error: "UNKNOWN_PERMISSION" };
    if (effect !== null && effect !== "allow" && effect !== "deny") return { error: "INVALID_EFFECT" };

    overrides[normalized] = { ...(overrides[normalized] || {}) };
    if (effect === null) delete overrides[normalized][permission];
    else overrides[normalized][permission] = effect;

    const effective = hasPermission(normalized, permission);
    const auditEntry = logPermissionChange({
        actorRole,
        role: normalized,
        permission: `${permission} (override: ${effect || "cleared"})`,
        granted: effective,
    });
    return { role: normalized, permission, effect, effective, auditEntry };
}

/** Full matrix incl. the effective (resolved) permission set per role. */
function getMatrix() {
    const effective = Object.fromEntries(
        KNOWN_ROLES().map((role) => [role, PERMISSIONS.filter((p) => hasPermission(role, p))])
    );
    return {
        permissions: [...PERMISSIONS],
        grants: clone(grants),
        overrides: JSON.parse(JSON.stringify(overrides)),
        effective,
        inheritance: [...ROLE_HIERARCHY],
    };
}

/** Test seam: restore defaults. */
function resetForTests() {
    grants = clone(DEFAULT_GRANTS);
    overrides = {};
}

module.exports = {
    PERMISSIONS,
    normalizeRole,
    isKnownPermission,
    resolve,
    hasPermission,
    setGrant,
    setOverride,
    getMatrix,
    resetForTests,
};
