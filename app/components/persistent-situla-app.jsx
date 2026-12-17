"use client";

// The active application is rendered by the /new route tree.
// Keep this wrapper as a transparent compatibility boundary for layouts.
export default function PersistentSitulaApp({ children }) {
  return children;
}
