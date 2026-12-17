/*
 * RBAC permission gate (TC-003 / TC-013).
 *
 * Use after a strict auth middleware that sets req.lmsUser (role read from the
 * database). Responds 403 PERMISSION_DENIED and audit-logs the denial when the
 * user's role lacks the permission.
 */
const { hasPermission } = require("../services/permissionService");
const { logAccessDenied } = require("../services/auditLogService");

function requirePermission(permission) {
    return (req, res, next) => {
        const user = req.lmsUser || req.user;
        if (!user) {
            return res.status(401).json({ success: false, code: "AUTH_REQUIRED", message: "Please sign in to continue." });
        }
        if (!hasPermission(user.role, permission)) {
            logAccessDenied({ actorRole: user.role, targetUserId: user.id, route: req.originalUrl, requiredRoles: [permission] });
            return res.status(403).json({
                success: false,
                code: "PERMISSION_DENIED",
                message: `Your role does not have the "${permission}" permission.`,
                requiredPermission: permission,
            });
        }
        return next();
    };
}

module.exports = requirePermission;
