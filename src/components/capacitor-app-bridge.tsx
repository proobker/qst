"use client";

import { useEffect } from "react";

export function CapacitorAppBridge() {
  useEffect(() => {
    async function setupNativeShell() {
      const { Capacitor } = await import("@capacitor/core");
      if (!Capacitor.isNativePlatform()) {
        return;
      }

      document.documentElement.classList.add("capacitor-native");

      const { StatusBar, Style } = await import("@capacitor/status-bar");
      await Promise.allSettled([
        StatusBar.setStyle({ style: Style.Dark }),
        StatusBar.setBackgroundColor({ color: "#0f172a" }),
        StatusBar.setOverlaysWebView({ overlay: false }),
      ]);
    }

    void setupNativeShell();
  }, []);

  return null;
}
