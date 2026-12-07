// This router is intentionally not mounted until runtime propagation is
// implemented and the database migration has been verified.
const express = require('express');
const db = require('../config/database');
const { authenticateToken, authorizeRoles } = require('../middleware/lmsLegacyAccess');
const { createConfigStore } = require('../services/copilot/configStore');
const { createConfigHandlers } = require('../services/copilot/configHandlers');

const router = express.Router();
const handlers = createConfigHandlers(createConfigStore(db));
router.use(authenticateToken, authorizeRoles('Admin'));
router.get('/', handlers.get);
router.patch('/', handlers.patch);

module.exports = router;
