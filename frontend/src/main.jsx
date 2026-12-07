import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { api } from "./api";
import { useSocket } from "./hooks/useSocket";
import PlayPage from "./pages/PlayPage";
import GameTablePage from "./pages/GameTablePage";
import AdminDashboardPage from "./pages/AdminDashboardPage";
import LedgerPage from "./pages/LedgerPage";

function App() {
  const socket = useSocket();
  const savedView = localStorage.getItem("view");
  const [view, setView] = useState(["admin", "ledger"].includes(savedView) ? savedView : "play");
  const [isHost, setIsHost] = useState(Boolean(localStorage.getItem("adminToken")));
  const [user, setUser] = useState(JSON.parse(localStorage.getItem("user") || "null"));
  const querySessionId = new URLSearchParams(window.location.search).get("session") || "";
  const [sessionId, setSessionId] = useState(querySessionId || localStorage.getItem("sessionId") || "");
  const [state, setState] = useState(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    localStorage.setItem("view", view);
  }, [view]);

  useEffect(() => {
    if (user) localStorage.setItem("user", JSON.stringify(user));
    if (sessionId) localStorage.setItem("sessionId", sessionId);
  }, [user, sessionId]);

  useEffect(() => {
    socket.on("game:state", setState);
    socket.on("round:end", () => setNotice("Round ended. Ledger updated."));
    // Host started a new game with the same players: follow it.
    socket.on("game:moved", ({ sessionId: next }) => {
      setSessionId(next);
      if (window.location.search) window.history.replaceState(null, "", `?session=${next}`);
      setNotice(`New game started: code ${next}. Waiting for the host to deal.`);
    });
    return () => {
      socket.off("game:state", setState);
      socket.off("round:end");
      socket.off("game:moved");
    };
  }, [socket]);

  useEffect(() => {
    if (querySessionId) setView("play");
  }, [querySessionId]);

  useEffect(() => {
    if (!user?.id || !sessionId) return undefined;
    const joinCurrentGame = () => {
      socket.emit("player:join", { sessionId, userId: user.id, token: user.token }, (res) => {
        if (res?.ok) setState(res.state);
      });
    };
    if (socket.connected) joinCurrentGame();
    socket.on("connect", joinCurrentGame);
    return () => socket.off("connect", joinCurrentGame);
  }, [socket, user?.id, sessionId]);

  // Back to the Play page (join another game or register a new player).
  function leaveTable() {
    localStorage.removeItem("sessionId");
    setSessionId("");
    setState(null);
    setNotice("");
    if (window.location.search) window.history.replaceState(null, "", window.location.pathname);
  }

  // Players only need Play; Host and Ledger are for whoever runs the game.
  const nav = [["play", "Play"], ["ledger", "Ledger"], ["admin", "Host"]];
  const inGame = Boolean(user && state?.players?.some((p) => p.userId === user.id));

  return (
    <main className="min-h-screen bg-[#102016] text-slate-50">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-black/25 px-4 py-3">
        <div>
          <h1 className="text-xl font-semibold tracking-normal">Thoti Gang Atalu</h1>
          <p className="text-xs text-slate-300">just for fun</p>
        </div>
        <nav className="flex flex-wrap gap-2">
          {nav.map(([key, label]) => (
            <button key={key} onClick={() => setView(key)} className={`rounded px-3 py-2 text-sm ${view === key ? "bg-gold text-ink" : "bg-white/10 hover:bg-white/20"}`}>
              {label}
            </button>
          ))}
        </nav>
      </header>

      {notice && <div className="mx-4 mt-3 rounded border border-gold/50 bg-gold/15 px-3 py-2 text-sm">{notice}</div>}

      {view === "play" && (inGame
        ? <GameTablePage socket={socket} user={user} state={state} sessionId={sessionId} isHost={isHost} onLeave={leaveTable} />
        : <PlayPage api={api} socket={socket} user={user} setUser={setUser} sessionId={sessionId} setSessionId={setSessionId} setState={setState} />)}
      {view === "admin" && <AdminDashboardPage api={api} socket={socket} setSessionId={setSessionId} state={state} setState={setState} setView={setView} setIsHost={setIsHost} />}
      {view === "ledger" && <LedgerPage api={api} socket={socket} sessionId={sessionId} />}
    </main>
  );
}

createRoot(document.getElementById("root")).render(<App />);
