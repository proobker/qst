"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import {
  getLocalAiState,
  loadLocalAiModel,
  subscribeLocalAiState,
  type LocalAiState,
} from "@/lib/ai";
import { getActiveUser, subscribeLocalDb } from "@/lib/local-db";
import type { UserProfile } from "@/lib/types";

type LocalAppContextValue = {
  user: UserProfile | null;
  loading: boolean;
  dbVersion: number;
  refreshUser: () => Promise<void>;
  aiState: LocalAiState;
  loadAiModel: () => void;
};

const LocalAppContext = createContext<LocalAppContextValue | null>(null);

export function LocalAppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [dbVersion, setDbVersion] = useState(0);
  const [aiState, setAiState] = useState<LocalAiState>(() => getLocalAiState());

  const refreshUser = useCallback(async () => {
    try {
      const active = await getActiveUser();
      setUser(active);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
    const unsubDb = subscribeLocalDb(() => {
      setDbVersion((v) => v + 1);
      void refreshUser();
    });
    const unsubAi = subscribeLocalAiState((next) => {
      setAiState(next);
    });
    return () => {
      unsubDb();
      unsubAi();
    };
  }, [refreshUser]);

  const loadAiModel = useCallback(() => {
    loadLocalAiModel();
  }, []);

  return (
    <LocalAppContext.Provider
      value={{
        user,
        loading,
        dbVersion,
        refreshUser,
        aiState,
        loadAiModel,
      }}
    >
      {children}
    </LocalAppContext.Provider>
  );
}

export function useLocalApp() {
  const ctx = useContext(LocalAppContext);
  if (!ctx) {
    throw new Error("useLocalApp must be used inside LocalAppProvider");
  }
  return ctx;
}
