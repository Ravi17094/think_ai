/*
 * Admin RBAC API (J-04): roles x permissions matrix, including copilot:access.
 *
 *   GET   /api/admin/rbac/matrix       full matrix with effective permissions
 *   PATCH /api/admin/rbac/permissions  grant/revoke or override one permission
 *
 * Auth: strict JWT (role read from the database) + the "assign_roles"
 * permission (Admin). Every change is written to the audit log by
 * permissionService, and the response carries the audit entry.
 */
const express = require("express");
const { z } = require("zod");

const { authenticateToken } = require("../middleware/lmsLegacyAccess");
const requirePermission = require("../middleware/requirePermission");
const permissionService = require("../services/permissionService");
const { ROLE_HIERARCHY } = require("../config/roleHierarchy");

const router = express.Router();
router.use(authenticateToken, requirePermission("assign_roles"));

const patchSchema = z
    .object({
        role: z.string().trim().min(1, "role is required"),
        permission: z.string().trim().min(1, "permission is required"),
        granted: z.boolean().optional(),
        effect: z.enum(["allow", "deny"]).nullable().optional(),
    })
    .refine((body) => body.granted !== undefined || body.effect !== undefined, {
        message: 'Send "granted" (true/false) for a direct grant or "effect" ("allow" | "deny" | null) for an override',
    });

const ERRORS = {
    ROLE_NOT_FOUND: [404, "Role not found"],
    UNKNOWN_PERMISSION: [400, "Unknown permission"],
    INVALID_EFFECT: [400, 'effect must be "allow", "deny" or null'],
};

/**
 * @swagger
 * /api/admin/rbac/matrix:
 *   get:
 *     summary: Roles x permissions matrix with inherited and overridden values
 *     tags: [RBAC]
 *     security:
 *       - bearerAuth: []
 *     description: Requires the `assign_roles` permission (Admin).
 *     responses:
 *       200:
 *         description: Matrix
 *         content:
 *           application/json:
 *             example: { success: true, hierarchy: [Admin, Instructor, TA, Learner], permissions: ["copilot:access"], grants: { Learner: ["copilot:access"] }, overrides: {}, effective: { Admin: ["copilot:access"] }, matrix: { Admin: { "copilot:access": { allowed: true, source: inherited, from: Learner } } } }
 *       401: { description: Missing or invalid token }
 *       403: { description: Lacks assign_roles }
 */
router.get("/matrix", (req, res) => {
    const base = permissionService.getMatrix();
    const roles = Object.keys(base.grants || {});
    const matrix = Object.fromEntries(
        roles.map((role) => [role, Object.fromEntries(permissionService.PERMISSIONS.map((p) => [p, permissionService.resolve(role, p)]))])
    );
    res.json({ success: true, hierarchy: ROLE_HIERARCHY, ...base, matrix });
});

/**
 * @swagger
 * /api/admin/rbac/permissions:
 *   patch:
 *     summary: Assign, revoke or override a permission for a role
 *     tags: [RBAC]
 *     security:
 *       - bearerAuth: []
 *     description: |
 *       `granted` sets a direct grant (inherited by every senior role).
 *       `effect` sets a per-role override that beats inheritance: "allow",
 *       "deny", or null to clear it. Every change is audit-logged.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [role, permission]
 *             properties:
 *               role: { type: string, example: Learner }
 *               permission: { type: string, example: "copilot:access" }
 *               granted: { type: boolean, example: true }
 *               effect: { type: string, enum: [allow, deny], nullable: true, example: deny }
 *     responses:
 *       200:
 *         description: Change applied
 *         content:
 *           application/json:
 *             example: { success: true, role: Learner, permission: "copilot:access", effect: deny, effective: false, auditEntry: { action: PERMISSION_CHANGE } }
 *       400: { description: "Invalid body, unknown permission or invalid effect" }
 *       401: { description: Missing or invalid token }
 *       403: { description: Lacks assign_roles }
 *       404: { description: Role not found }
 */
router.patch("/permissions", (req, res) => {
    const parsed = patchSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
        return res.status(400).json({ success: false, code: "VALIDATION_ERROR", message: parsed.error.issues[0].message });
    }
    const { role, permission, granted, effect } = parsed.data;
    const actor = req.lmsUser.role;

    const results = [];
    if (granted !== undefined) results.push(permissionService.setGrant(role, permission, granted, actor));
    if (effect !== undefined && !results[0]?.error) results.push(permissionService.setOverride(role, permission, effect, actor));

    const failed = results.find((r) => r.error);
    if (failed) {
        const [status, message] = ERRORS[failed.error];
        return res.status(status).json({ success: false, code: failed.error, message });
    }
    const last = results[results.length - 1];
    return res.json({
        success: true,
        ...last,
        granted: granted ?? undefined,
        effective: permissionService.hasPermission(last.role, permission),
        resolution: permissionService.resolve(last.role, permission),
        auditEntries: results.map((r) => r.auditEntry),
    });
});

module.exports = router;
