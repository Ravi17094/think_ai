import api from "./axios";

// Staff-only: every enrollment (admin / instructor / TA pages).
export const getEnrollments = () => api.get("/enrollments");

// Learners: only the signed-in user's enrollments (ownership enforced by the
// LMS API; the legacy /enrollments routes are staff-only).
export const getMyEnrollments = () => api.get("/lms/enrollments");

export const getEnrollmentById = (id) =>
  api.get(`/enrollments/${id}`);

export const createEnrollment = (data) =>
  api.post("/enrollments", data);

export const updateEnrollment = (id, data) =>
  api.put(`/enrollments/${id}`, data);

export const deleteEnrollment = (id) =>
  api.delete(`/enrollments/${id}`);
