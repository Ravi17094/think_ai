import api from "./axios";

export const getUsers = (search = "") =>
  api.get(`/admin/users`, { params: search ? { search } : undefined });

export const getUserById = (id) =>
  api.get(`/admin/users/${id}`);

export const createUser = (data) =>
  api.post(`/admin/users`, data);

// The backend exposes partial updates as PATCH.
export const updateUser = (id, data) =>
  api.patch(`/admin/users/${id}`, data);

export const deleteUser = (id) =>
  api.delete(`/admin/users/${id}`);