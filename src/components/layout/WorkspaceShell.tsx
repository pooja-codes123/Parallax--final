import {
  ArrowLeft,
  ChevronRight,
  ClipboardCheck,
  FileSearch,
  FileText,
  Gauge,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  MessageSquarePlus,
  MessageSquareReply,
  Play,
  Plus,
  X,
} from 'lucide-react';
import { ReactNode, useState } from 'react';
import { DemoSessionInfo, HealthResponse, PageId, ScopeAnalysis } from '../../types/parallax';

interface WorkspaceShellProps {
  currentPage: PageId;
  onNavigate: (page: PageId) => void;
  analyses: ScopeAnalysis[];
  activeAnalysis: ScopeAnalysis;
  onSelectAnalysis: (id: string) => void;
  health: HealthResponse;
  isCheckingHealth?: boolean;
  onRetryHealth?: () => void;
  demoModeActive?: boolean;
  onStartDemo?: () => void;
  demoSession?: DemoSessionInfo | null;
  onOpenDemoLogin?: () => void;
  onLogoutDemo?: () => void;
  demoGuide?: ReactNode;
  children: ReactNode;
}

const NAV_ITEMS: Array<{
  id: PageId;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'new-analysis', label: 'New Analysis', icon: MessageSquarePlus },
  { id: 'results', label: 'Analysis Results', icon: FileSearch },
  { id: 'intelligence', label: 'Scope Intelligence', icon: Gauge },
  { id: 'clarification', label: 'Client Clarification', icon: MessageSquareReply },
  { id: 'reply', label: 'Reply Resolution', icon: ClipboardCheck },
  { id: 'brief', label: 'Project Brief', icon: FileText },
];

export function WorkspaceShell({
  currentPage,
  onNavigate,
  analyses,
  activeAnalysis,
  onSelectAnalysis,
  health,
  isCheckingHealth,
  onRetryHealth,
  demoModeActive,
  onStartDemo,
  demoSession,
  onOpenDemoLogin,
  onLogoutDemo,
  demoGuide,
  children,
}: WorkspaceShellProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const unresolvedCount = activeAnalysis.requirements.filter((r) => r.status !== 'Confirmed').length;
  const currentNavLabel = NAV_ITEMS.find((item) => item.id === currentPage)?.label || 'Workspace';

  const handleNavClick = (page: PageId) => {
    setDrawerOpen(false);
    onNavigate(page);
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col justify-between bg-white border-r border-[#E5E2D9]">
      <div>
        {/* Brand header */}
        <div className="flex items-center justify-between border-b border-[#E5E2D9] px-5 py-4">
          <button
            type="button"
            onClick={() => handleNavClick('landing')}
            className="font-display text-lg font-bold tracking-tight text-[#343B38] whitespace-nowrap"
          >
            PARALLAX
          </button>
          <button
            type="button"
            onClick={() => handleNavClick('landing')}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#777A73] hover:text-[#343B38] transition-colors whitespace-nowrap"
            title="Return to landing page"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Home</span>
          </button>
        </div>

        {/* Active Request Switcher */}
        <div className="border-b border-[#E5E2D9] px-4 py-3.5">
          <label
            htmlFor="active-analysis-select"
            className="block text-xs font-medium text-[#777A73] mb-1.5"
          >
            {demoModeActive ? 'Active Request (DEMO DATA)' : 'Active Request'}
          </label>
          {demoModeActive ? (
            <div className="w-full rounded-lg border border-[#B9D1C2] bg-[#DCE8DF]/60 px-2.5 py-2 text-xs font-medium text-[#365445] truncate">
              {activeAnalysis.title}
            </div>
          ) : (
            <select
              id="active-analysis-select"
              value={activeAnalysis.id}
              onChange={(e) => onSelectAnalysis(e.target.value)}
              className="w-full rounded-lg border border-[#E5E2D9] bg-[#F7F5EF] px-2.5 py-2 text-xs font-medium text-[#343B38] focus:border-[#557665] focus:outline-none"
            >
              {analyses.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Navigation Links */}
        <nav className="px-3 py-4 space-y-1" aria-label="Workspace navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = currentPage === item.id;
            const showUnresolved =
              (item.id === 'intelligence' || item.id === 'clarification' || item.id === 'reply') &&
              unresolvedCount > 0;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors min-h-[42px] ${
                  isActive
                    ? 'bg-[#DCE8DF] text-[#343B38]'
                    : 'text-[#777A73] hover:bg-[#F7F5EF] hover:text-[#343B38]'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${isActive ? 'text-[#557665]' : 'text-[#777A73]'}`}
                    aria-hidden="true"
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {showUnresolved && (
                  <span className="font-mono text-xs tabular-nums text-[#8C5A2B]">
                    {unresolvedCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Demo Session + Mode Clarity Footer */}
      <div className="border-t border-[#E5E2D9] p-4 bg-[#F7F5EF]/60 space-y-2.5">
        {demoSession && (
          <div className="rounded-lg border border-[#B9D1C2] bg-[#DCE8DF]/60 p-2.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#365445]">
                {demoSession.auth_mode === 'credentialed'
                  ? 'Pre-Created Demo Account'
                  : 'Temporary Demo Session'}
              </span>
              <span className="font-mono text-[10px] text-[#365445]">{demoSession.role}</span>
            </div>
            <p className="truncate text-[11px] text-[#365445]/90" title={demoSession.email}>
              {demoSession.email}
            </p>
            <p className="text-[10px] leading-snug text-[#365445]/80">
              Restricted judge scope · Ephemeral session memory (real browser workspace isolated).
            </p>
            {onLogoutDemo && (
              <button
                type="button"
                onClick={onLogoutDemo}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-[#557665]/30 bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#343B38] hover:bg-[#F7F5EF] transition-colors"
              >
                <LogOut className="h-3 w-3 text-[#557665]" aria-hidden="true" />
                <span>Sign Out Demo</span>
              </button>
            )}
          </div>
        )}
        <p className="text-xs font-medium text-[#343B38]">
          {health.mode === 'api'
            ? health.aiConfigured
              ? 'Backend API · Gemini AI'
              : 'Backend Connected'
            : 'Backend Offline · Demo Ready'}
        </p>
        <p className="text-xs leading-relaxed text-[#777A73]">
          {health.mode === 'api'
            ? 'Analysis, reply verification, and brief generation run via live backend endpoints.'
            : 'Backend server unreachable. Start the backend server or use clearly labeled Demo Mode.'}
        </p>
        {onRetryHealth && (
          <button
            type="button"
            onClick={onRetryHealth}
            disabled={isCheckingHealth}
            className="text-xs font-medium text-[#557665] hover:underline disabled:opacity-50"
          >
            {isCheckingHealth ? 'Checking connection...' : 'Refresh connection'}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F7F5EF] text-[#343B38] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer Overlay */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#343B38]/35"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-50 w-72 max-w-[85vw] h-full shadow-lg">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="absolute right-3 top-3.5 inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#343B38] hover:bg-[#F7F5EF]"
              aria-label="Close workspace navigation"
            >
              <X className="h-5 w-5" />
            </button>
            {renderSidebarContent()}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Context Header (compact on mobile to stay well below 15% height cap) */}
        <header className="sticky top-0 z-20 border-b border-[#E5E2D9] bg-white/95 backdrop-blur-sm">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-2.5 sm:px-6 lg:py-3.5">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="inline-flex lg:hidden items-center justify-center rounded-lg border border-[#E5E2D9] bg-[#F7F5EF] p-2 text-[#343B38] min-h-[40px] min-w-[40px] shrink-0"
                aria-label="Open workspace navigation"
              >
                <Menu className="h-4 w-4" />
              </button>

              {/* Breadcrumbs */}
              <div className="flex items-center gap-1.5 text-xs sm:text-sm min-w-0">
                <button
                  type="button"
                  onClick={() => onNavigate('dashboard')}
                  className="hidden sm:inline text-[#777A73] hover:text-[#343B38] whitespace-nowrap shrink-0"
                >
                  Workspace
                </button>
                <ChevronRight className="hidden sm:inline h-3.5 w-3.5 text-[#777A73] shrink-0" aria-hidden="true" />
                <span className="hidden md:inline truncate max-w-[200px] text-[#777A73]">
                  {activeAnalysis.title}
                </span>
                <ChevronRight className="hidden md:inline h-3.5 w-3.5 text-[#777A73] shrink-0" aria-hidden="true" />
                <span className="font-display font-semibold text-[#343B38] truncate">
                  {currentNavLabel}
                </span>
              </div>
            </div>

            {/* Header Actions */}
            <div className="flex items-center gap-2.5 shrink-0">
              {demoSession ? (
                onLogoutDemo && (
                  <button
                    type="button"
                    onClick={onLogoutDemo}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#B9D1C2] bg-[#DCE8DF]/60 px-3 py-2 text-xs font-medium text-[#365445] hover:bg-[#DCE8DF] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
                    title={`Signed in as ${demoSession.email} (${demoSession.role})`}
                  >
                    <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="hidden sm:inline">Demo Judge · Sign Out</span>
                    <span className="sm:hidden">Sign Out</span>
                  </button>
                )
              ) : (
                onOpenDemoLogin && (
                  <button
                    type="button"
                    onClick={onOpenDemoLogin}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E2D9] bg-white px-3 py-2 text-xs font-medium text-[#343B38] hover:bg-[#E8EEE8] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
                  >
                    <Lock className="h-3.5 w-3.5 text-[#557665] shrink-0" aria-hidden="true" />
                    <span className="hidden sm:inline">Demo Account</span>
                    <span className="sm:hidden">Sign In</span>
                  </button>
                )
              )}
              {!demoModeActive && onStartDemo && (
                <button
                  type="button"
                  onClick={onStartDemo}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E2D9] bg-white px-3 py-2 text-xs font-medium text-[#343B38] hover:bg-[#E8EEE8] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
                >
                  <Play className="h-3.5 w-3.5 text-[#557665] shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">Try Interactive Demo</span>
                  <span className="sm:hidden">Demo</span>
                </button>
              )}
              {currentPage !== 'new-analysis' && (
                <button
                  type="button"
                  onClick={() => onNavigate('new-analysis')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#557665] px-3.5 py-2 text-xs sm:text-sm font-medium text-white hover:bg-[#466253] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
                >
                  <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>New Analysis</span>
                </button>
              )}
            </div>
          </div>
        </header>

        {demoGuide}

        {/* Page Viewport */}
        <main className="flex-1 mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
