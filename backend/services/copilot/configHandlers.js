// The handlers report persisted settings as pending until runtime propagation
// is implemented. Authentication and administrator authorization must be
// applied by the router before invoking them.
function createConfigHandlers(store) {
  return {
    async get(_req, res, next) {
      try {
        const settings = await store.read();
        return res.json({ success: true, settings, active: false });
      } catch (error) { return next(error); }
    },
    async patch(req, res, next) {
      try {
        const settings = await store.save(req.lmsUser.id, req.body);
        return res.json({ success: true, settings, active: false, message: 'Saved; runtime activation is not yet available.' });
      } catch (error) {
        if (error.code === 'INVALID_CONFIG') {
          return res.status(400).json({ success: false, code: error.code, fields: error.fields });
        }
        return next(error);
      }
    },
  };
}
module.exports = { createConfigHandlers };
