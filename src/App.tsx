import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { ChromeCtx } from './components/game/Chrome';
import { CopyrightLine, LicenseDialog } from './components/LicenseDialog';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  ALL_GAME_IDS,
  Difficulty,
  GAME_CATALOG,
  GameId,
  MatchOutcome,
  PersistedAppData,
  ToastMessage,
  isCardGame,
} from './types/game';
import {
  clearAllAppData,
  loadAppData,
  recordMatchResult,
  saveAppData,
} from './utils/storage';
import { sound } from './utils/sound';
import { Header } from './components/Header';
import { Lobby } from './components/Lobby';
// Game screens are loaded on first use, so the lobby opens without the game code.
const GameWorkspace = lazy(() => import('./components/GameWorkspace').then((m) => ({ default: m.GameWorkspace })));
const CardGameScreen = lazy(() => import('./cardgames/CardGameScreen').then((m) => ({ default: m.CardGameScreen })));
import { StatsModal } from './components/StatsModal';
import { ToastStack } from './components/Toast';
import { UpdateBanner } from './components/UpdateBanner';
import { useAppUpdate } from './utils/pwa';
import { PieceDefs } from './components/pieces/Pieces';
import { levelSpecFor } from './engines/ladders';
import { JanggiFormation } from './engines/janggi';

export const App: React.FC = () => {
  const initResultRef = useRef<ReturnType<typeof loadAppData> | null>(null);
  if (!initResultRef.current) {
    initResultRef.current = loadAppData();
  }

  const [appData, setAppData] = useState<PersistedAppData>(initResultRef.current.data);
  const [activeGame, setActiveGame] = useState<GameId | null>(null);
  const [statsOpen, setStatsOpen] = useState(false);
  const [licenseOpen, setLicenseOpen] = useState(false);
  // The top menu bar is hidden while a game is open; games can bring it back (메뉴) or peek on hover.
  const [headerShown, setHeaderShown] = useState(false);
  const [headerPeek, setHeaderPeek] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const { ready: updateReady, apply: applyUpdate } = useAppUpdate();

  const pushToast = useCallback(
    (type: ToastMessage['type'], message: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-2), { id, type, message }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3600);
    },
    []
  );

  // Show any storage load warning once on mount
  useEffect(() => {
    const warn = initResultRef.current?.warning;
    if (warn) pushToast('warning', warn);
  }, [pushToast]);

  // Sync sound manager & persist changes to localStorage
  useEffect(() => {
    sound.setEnabled(appData.settings.soundEnabled);
    const res = saveAppData(appData);
    if (!res.ok && res.error) {
      pushToast('error', res.error);
    } else if (res.ok && res.error) {
      pushToast('warning', res.error);
    }
  }, [appData, pushToast]);

  useEffect(() => {
    setHeaderShown(false);
    setHeaderPeek(false);
    document.title = activeGame
      ? `${GAME_CATALOG[activeGame].name} · Board Masters`
      : 'Board Masters — 보드·카드게임 AI 대국';
    window.scrollTo({ top: 0 });
  }, [activeGame]);

  // Home-screen shortcuts open a game directly: ./?go=gomoku. The parameter is removed afterwards.
  useEffect(() => {
    const url = new URL(window.location.href);
    const go = url.searchParams.get('go');
    if (go === null) return;
    if ((ALL_GAME_IDS as readonly string[]).includes(go)) setActiveGame(go as GameId);
    url.searchParams.delete('go');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  }, []);

  const handleToggleSound = () => {
    setAppData((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        soundEnabled: !prev.settings.soundEnabled,
      },
    }));
  };

  const handleToggleCoordinates = () => {
    setAppData((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        showCoordinates: !prev.settings.showCoordinates,
      },
    }));
  };

  const handleChangeRank = useCallback((gameId: GameId, rank: number) => {
    const spec = levelSpecFor(gameId);
    if (!spec) return;
    setAppData((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        rankByGame: { ...prev.settings.rankByGame, [gameId]: rank },
        difficultyByGame: { ...prev.settings.difficultyByGame, [gameId]: spec.toDifficulty(rank) },
      },
    }));
  }, []);

  const handleChangeJanggiFormation = useCallback((formation: JanggiFormation) => {
    setAppData((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        janggiFormation: formation,
      },
    }));
  }, []);

  const handleSaveSession = useCallback((gameId: GameId, session: unknown | null) => {
    setAppData((prev) => {
      const nextSessions = { ...prev.activeSessions };
      if (session === null) {
        if (!(gameId in nextSessions)) return prev;
        delete nextSessions[gameId];
      } else {
        nextSessions[gameId] = session;
      }
      return {
        ...prev,
        activeSessions: nextSessions,
      };
    });
  }, []);

  const handleRecordResult = useCallback(
    (params: {
      gameId: GameId;
      difficulty: Difficulty;
      levelLabel?: string;
      outcome: MatchOutcome;
      moves: number;
      summary: string;
    }) => {
      setAppData((prev) => recordMatchResult(prev, params));
    },
    []
  );

  const handleResetAll = () => {
    const fresh = clearAllAppData();
    setAppData(fresh);
    setActiveGame(null);
    setStatsOpen(false);
    pushToast('info', '모든 전적과 저장된 대국이 초기화되었습니다.');
  };

  const totalWins = ALL_GAME_IDS.reduce((sum, id) => sum + (appData.stats[id]?.wins ?? 0), 0);

  const savedFlags: Partial<Record<GameId, boolean>> = Object.fromEntries(
    ALL_GAME_IDS.map((id) => [id, Boolean(appData.activeSessions[id])])
  );

  const headerHidden = activeGame !== null && !headerShown;
  const chrome = {
    headerHidden,
    toggleHeader: () => {
      setHeaderShown((v) => !v);
      setHeaderPeek(false);
    },
  };

  const headerEl = (
    <Header
      activeGame={activeGame}
      onSelectGame={(id) => {
        sound.play('click');
        setActiveGame(id);
      }}
      soundEnabled={appData.settings.soundEnabled}
      onToggleSound={handleToggleSound}
      showCoordinates={appData.settings.showCoordinates}
      onToggleCoordinates={handleToggleCoordinates}
      onOpenStats={() => setStatsOpen(true)}
      totalWins={totalWins}
    />
  );

  return (
    <ChromeCtx.Provider value={chrome}>
    <div className="min-h-screen flex flex-col">
      <PieceDefs />
      {!headerHidden ? (
        headerEl
      ) : (
        <>
          {/* hover the top edge (desktop) to peek at the hidden menu bar */}
          <div className="hidden lg:block fixed top-0 inset-x-0 h-2 z-40" onMouseEnter={() => setHeaderPeek(true)} aria-hidden />
          {headerPeek && (
            <div className="fixed top-0 inset-x-0 z-50 animate-fade-in shadow-[0_18px_40px_-16px_rgba(0,0,0,0.85)]" onMouseLeave={() => setHeaderPeek(false)}>
              {headerEl}
            </div>
          )}
        </>
      )}

      <div className="flex-1">
        <ErrorBoundary key={activeGame ?? 'lobby'} onReset={() => setActiveGame(null)}>
        <Suspense fallback={<div className="min-h-[60vh] flex items-center justify-center text-sm text-slate-500" role="status">불러오는 중…</div>}>
        {activeGame === null ? (
          <Lobby
            stats={appData.stats}
            settings={appData.settings}
            savedGames={savedFlags}
            onStartGame={(id) => {
              sound.play('click');
              setActiveGame(id);
            }}
            onChangeJanggiFormation={handleChangeJanggiFormation}
            onChangeRank={handleChangeRank}
            onOpenStats={() => setStatsOpen(true)}
            onOpenLicense={() => setLicenseOpen(true)}
          />
        ) : isCardGame(activeGame) ? (
          <CardGameScreen
            key={activeGame}
            gameId={activeGame}
            level={appData.settings.rankByGame[activeGame] ?? 0}
            onChangeLevel={handleChangeRank}
            savedSession={appData.activeSessions[activeGame]}
            onSaveSession={handleSaveSession}
            onRecordResult={handleRecordResult}
            onToast={pushToast}
            onExit={() => setActiveGame(null)}
          />
        ) : (
          <GameWorkspace
            key={activeGame}
            gameId={activeGame}
            settings={appData.settings}
            savedSession={appData.activeSessions[activeGame]}
            onSaveSession={handleSaveSession}
            onRecordResult={handleRecordResult}
            onChangeJanggiFormation={handleChangeJanggiFormation}
            onChangeRank={handleChangeRank}
            onToast={pushToast}
            onExit={() => setActiveGame(null)}
          />
        )}
        </Suspense>
        </ErrorBoundary>
      </div>

      <footer className={`border-t border-white/[0.05] ${activeGame === null ? 'lg:hidden' : 'hidden'}`}>
        <div className="max-w-6xl mx-auto px-4 sm:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span className="font-display text-slate-400">Board Masters</span>
          <CopyrightLine onOpen={() => setLicenseOpen(true)} className="order-last sm:order-none" />
          <span className="text-[11px]">모든 대국은 이 브라우저에만 저장됩니다</span>
        </div>
      </footer>

      <LicenseDialog open={licenseOpen} onClose={() => setLicenseOpen(false)} />

      <StatsModal
        open={statsOpen}
        onClose={() => setStatsOpen(false)}
        stats={appData.stats}
        history={appData.history}
        onResetAll={handleResetAll}
      />

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
      {updateReady && <UpdateBanner onUpdate={applyUpdate} />}
    </div>
    </ChromeCtx.Provider>
  );
};

export default App;
