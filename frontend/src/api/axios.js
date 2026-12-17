// Shared backend client (base URL, auth token, 401 handling).
// Kept as a module so existing `import api from "./axios"` calls keep working.
import apiClient from "../services/apiClient";

export default apiClient;
