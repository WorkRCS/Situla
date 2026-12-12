"use client";

import { useEffect, useState } from "react";
import { Wifi, WifiOff } from "lucide-react";

export default function NetworkStatus() {
  const [status, setStatus] = useState("checking");

  useEffect(() => {
    let reconnectTimer;
    const handleOffline = () => {
      clearTimeout(reconnectTimer);
      setStatus("offline");
    };
    const handleOnline = () => {
      setStatus("online");
      clearTimeout(reconnectTimer);
      reconnectTimer = window.setTimeout(() => setStatus("connected"), 2500);
    };

    setStatus(navigator.onLine ? "connected" : "offline");
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);

    return () => {
      clearTimeout(reconnectTimer);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  if (status === "checking" || status === "connected") return null;

  const offline = status === "offline";
  return (
    <div className={"network-status " + (offline ? "is-offline" : "is-online")} role="status" aria-live="polite">
      {offline ? <WifiOff size={16} aria-hidden="true" /> : <Wifi size={16} aria-hidden="true" />}
      <span>{offline ? "You're offline. Some content may be unavailable." : "You're back online."}</span>
    </div>
  );
}
