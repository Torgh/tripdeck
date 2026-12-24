import { useSyncExternalStore } from "react";

function subscribe(changed: () => void) {
  window.addEventListener("online", changed);
  window.addEventListener("offline", changed);
  return () => {
    window.removeEventListener("online", changed);
    window.removeEventListener("offline", changed);
  };
}

/** Whether the phone has a connection. Android tells the app only with ACCESS_NETWORK_STATE. */
export const useOnline = () => useSyncExternalStore(subscribe, () => navigator.onLine);
