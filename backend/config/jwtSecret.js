const { getTokenSecret } = require('./authConfig');

/**
 * Thin wrapper over authConfig.getTokenSecret() so every verifier uses the
 * same secret that /api/auth/login signs with. Throws when no secret is
 * configured instead of falling back to a hard-coded value.
 */
function getJwtSecret() {
  const secret = getTokenSecret();
  if (!secret) {
    throw new Error('ACCESS_TOKEN_SECRET or JWT_SECRET must be configured.');
  }
  return secret;
}

module.exports = { getJwtSecret };
