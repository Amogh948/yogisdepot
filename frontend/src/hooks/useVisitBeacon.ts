import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { api } from "../services/api/client";

const VISITOR_STORAGE_KEY = "yd_vid";

function readVisitorId(): string | undefined {
  try {
    const value = localStorage.getItem(VISITOR_STORAGE_KEY);
    return value && value.length >= 16 ? value : undefined;
  } catch {
    return undefined;
  }
}

function writeVisitorId(visitorId: string) {
  try {
    localStorage.setItem(VISITOR_STORAGE_KEY, visitorId);
  } catch {
    // Private mode / blocked storage — cookie from the API still works.
  }
}

/**
 * Fire-and-forget unique visitor beacon on storefront navigations.
 * Uses a first-party anonymous id (localStorage + cookie). No IP is sent.
 */
export function useVisitBeacon() {
  const location = useLocation();
  const lastPath = useRef("");

  useEffect(() => {
    const path = `${location.pathname}${location.search || ""}`.slice(0, 200);
    if (!path || path === lastPath.current) return;
    lastPath.current = path;

    const visitorId = readVisitorId();
    void api
      .post("/visits", { path, visitorId })
      .then((response) => {
        const nextId = (response.data as { data?: { visitorId?: string } } | undefined)?.data?.visitorId;
        if (nextId) writeVisitorId(nextId);
      })
      .catch(() => {
        // Tracking must never break browsing.
      });
  }, [location.pathname, location.search]);
}
