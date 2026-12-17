import axios from "axios";

/*
 * The single HTTP client for the Thinkz backend.
 *
 * - Base URL: VITE_API_BASE_URL when configured, otherwise same-origin /api.
 * - Sends the login JWT as `Authorization: Bearer <token>`.
 * - On 401 (expired/invalid session) clears the session and goes to /login.
 *
 * Never put provider API keys (OpenAI, payment gateways, ...) in the
 * frontend or in VITE_* variables: they are bundled into public JS. Those
 * calls go through backend endpoints such as /api/voice and /api/payments.
 */

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL?.trim().replace(/\/+$/, '') || '/api';

const apiClient = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
})

export function getAuthToken() {
  try {
    return localStorage.getItem('token')
  } catch {
    return null
  }
}

apiClient.interceptors.request.use((config) => {
  const token = getAuthToken()
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

// Login/register failures are normal 401/400s and must reach the form.
const isAuthAttempt = (url = '') => /\/auth\/(login|register)$/.test(url)

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401 && !isAuthAttempt(error.config?.url)) {
      if (!window.location.pathname.startsWith('/login')) {
        localStorage.removeItem('token')
        localStorage.removeItem('user')
        window.location.replace('/login?expired=1')
      }
    }
    return Promise.reject(error)
  }
)

export default apiClient
