import api from "./axios";

// Paths match backend/routes/analytics.js (mounted at /api/analytics).

export const getEnrollmentTrends = (params = {}) =>
  api.get("/analytics/enrollments", { params });

export const getCourseEnrollments = (params = {}) =>
  api.get("/analytics/course-enrollments", { params });

export const getCourseCompletionRates = (params = {}) =>
  api.get("/analytics/course-completion", { params });

export const getAssessmentAnalytics = (params = {}) =>
  api.get("/analytics/assessment", { params });

export const getHeatmap = (params = {}) =>
  api.get("/analytics/heatmap", { params });
