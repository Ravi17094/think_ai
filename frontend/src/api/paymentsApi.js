import api from "./axios";

/*
 * Backend payments module (/api/payments). Checkout's confirm flow lives in
 * checkoutApi.js; these are the remaining read/receipt endpoints.
 * Gateway secrets and webhook verification are backend-only.
 */

/** GET /api/payments/:orderId/status */
export const getPaymentStatus = (orderId) =>
  api.get(`/payments/${encodeURIComponent(orderId)}/status`).then((res) => res.data);

/** POST /api/payments/receipt: renders the receipt email for an order. */
export const generateReceipt = (receipt) =>
  api.post("/payments/receipt", receipt).then((res) => res.data);

/** POST /api/payments/validate-discount */
export const validateDiscountCode = ({ code, costCenter, department, amount }) =>
  api
    .post("/payments/validate-discount", { code, costCenter, department, amount })
    .then((res) => res.data);
