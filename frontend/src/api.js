// Same origin always: in dev, Vite proxies /api and /socket.io to the game server, so phones on the LAN work too.
export const API_BASE = "";

export async function api(path, options = {}) {
  const adminToken = localStorage.getItem("adminToken");
  const response = await fetch(`${API_BASE}/api${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(adminToken ? { "x-admin-token": adminToken } : {}),
      ...(options.headers || {})
    }
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error?.message || data?.error || "Request failed");
  return data;
}
