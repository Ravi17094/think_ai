const { isDemoAuthEnabled } = require("../config/authConfig");

function roleFilter(allowedRoles) {
  return (req, res, next) => {
    // The x-demo-role override is only honoured when ALLOW_DEMO_AUTH=true.
    const userRole = req.user?.role || (isDemoAuthEnabled() ? req.headers['x-demo-role'] : undefined);
    if (!userRole || !allowedRoles.includes(userRole)) {
      return res.status(403).json({ error: 'Access denied for this role' });
    }
    next();
  };
}

module.exports = roleFilter;
