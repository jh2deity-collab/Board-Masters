import React from 'react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  /** Called when the player chooses to leave the failed screen (e.g. return to the lobby). */
  onReset?: () => void;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Catches render errors anywhere below it so one broken screen shows a recovery
 * message instead of leaving the whole app blank. Saved games stay in localStorage,
 * so a reload returns the player to where they were.
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Render error:', error, info.componentStack);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleHome = () => {
    this.props.onReset?.();
    this.setState({ error: null });
  };

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[#131210] text-slate-100">
        <div role="alert" className="max-w-sm w-full text-center space-y-5">
          <h1 className="font-display text-2xl">화면을 불러오지 못했습니다</h1>
          <p className="text-sm text-slate-400">
            일시적인 오류가 발생했습니다. 저장된 대국과 전적은 그대로 남아 있습니다.
          </p>
          <div className="flex gap-3 justify-center">
            <button
              type="button"
              onClick={this.handleHome}
              className="px-4 py-2 rounded-full border border-white/15 text-sm hover:bg-white/[0.06] cursor-pointer"
            >
              로비로 돌아가기
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="px-4 py-2 rounded-full bg-cyan-500/20 border border-cyan-400/40 text-sm hover:bg-cyan-500/30 cursor-pointer"
            >
              새로고침
            </button>
          </div>
        </div>
      </div>
    );
  }
}
