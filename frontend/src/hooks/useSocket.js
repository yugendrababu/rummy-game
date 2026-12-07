import { useEffect, useMemo } from "react";
import { io } from "socket.io-client";
import { API_BASE } from "../api";

export function useSocket() {
  const socket = useMemo(() => io(API_BASE || window.location.origin, { transports: ["websocket", "polling"] }), []);
  useEffect(() => () => socket.disconnect(), [socket]);
  return socket;
}
