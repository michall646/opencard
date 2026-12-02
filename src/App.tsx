import { useEffect, useMemo, useState } from 'react'
import { Menu, Moon, PanelLeftClose, PanelLeftOpen, Search, Sun, X } from 'lucide-react'
import { CommandPalette } from '@/components/CommandPalette'
import { DocumentEditor } from '@/components/DocumentEditor'
import { ExamView } from '@/components/ExamView'
import { PomodoroWidget } from '@/components/PomodoroWidget'
import { ReviewView } from '@/components/ReviewView'
import { Sidebar } from '@/components/Sidebar'
import { Button } from '@/components/ui/button'
import { buildStudyQueue } from '@/db/cardRepository'
import { db } from '@/db/database'
import { ensureWorkspaceSeed } from '@/db/remRepository'
import { useLiveQuery } from '@/db/useLiveQuery'
import type { Card, ExamPlan, Rem } from '@/types/domain'

const THEME_KEY = 'opencard-theme'
const ACTIVE_REM_KEY = 'opencard-active-rem'

type ActiveView =
  | { kind: 'editor' }
  | {
      kind: 'study'
      scopeRemId: string | null
      examPlan?: ExamPlan | null
      initialCram?: boolean
    }
  | { kind: 'exam' }

export function App() {
  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem(THEME_KEY)
    return saved ? saved === 'dark' : true
  })
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [activeRemId, setActiveRemId] = useState<string | null>(() =>
    localStorage.getItem(ACTIVE_REM_KEY),
  )
  const [view, setView] = useState<ActiveView>({ kind: 'editor' })

  const allRems = useLiveQuery<Rem[]>(() => db.rems.toArray(), [], [])
  const allCards = useLiveQuery<Card[]>(() => db.cards.toArray(), [], [])
  const examPlans = useLiveQuery<ExamPlan[]>(() => db.examPlans.toArray(), [], [])

  const activeExamPlans = useMemo(
    () => examPlans.filter((p) => p.isActive),
    [examPlans],
  )

  const dueCount = useMemo(
    () => buildStudyQueue({ allRems, allCards, activeExamPlans }).length,
    [allRems, allCards, activeExamPlans],
  )

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light')
  }, [dark])

  useEffect(() => {
    void ensureWorkspaceSeed().then((defaultId) => {
      setActiveRemId((current) => current ?? defaultId)
    })
  }, [])

  function handleSelectRem(id: string) {
    setActiveRemId(id)
    localStorage.setItem(ACTIVE_REM_KEY, id)
    setView({ kind: 'editor' })
  }

  function handleDeletedActiveRem(deletedSubtreeIds: Set<string>) {
    const nextDoc = allRems.find(
      (r) =>
        r.deletedAt === null &&
        r.type === 'document' &&
        !deletedSubtreeIds.has(r.id),
    )
    if (nextDoc) {
      handleSelectRem(nextDoc.id)
    } else {
      setActiveRemId(null)
      localStorage.removeItem(ACTIVE_REM_KEY)
    }
  }

  function handleOpenStudy(scopeRemId: string | null, initialCram = false) {
    setView({ kind: 'study', scopeRemId, examPlan: null, initialCram })
  }

  function handleStudyExamPlan(plan: ExamPlan) {
    setView({ kind: 'study', scopeRemId: null, examPlan: plan })
  }

  function handleOpenExam() {
    setView({ kind: 'exam' })
  }

  return (
    <div className="h-dvh w-full bg-background text-foreground flex overflow-hidden">
      {/* Desktop sidebar */}
      {sidebarOpen && (
        <div className="hidden md:flex h-full shrink-0">
          <Sidebar
            allRems={allRems}
            dueCount={dueCount}
            activeRemId={activeRemId}
            activeMode={view.kind}
            onSelectRem={handleSelectRem}
            onDeletedActiveRem={handleDeletedActiveRem}
            onOpenStudy={handleOpenStudy}
            onOpenExam={handleOpenExam}
            onOpenSearch={() => setSearchOpen(true)}
          />
        </div>
      )}

      {/* Mobile slide-over sidebar */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-40 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <div className="relative z-50 h-full bg-background shadow-xl flex">
            <Sidebar
              allRems={allRems}
              dueCount={dueCount}
              activeRemId={activeRemId}
              activeMode={view.kind}
              onSelectRem={handleSelectRem}
              onDeletedActiveRem={handleDeletedActiveRem}
              onOpenStudy={handleOpenStudy}
              onOpenExam={handleOpenExam}
              onOpenSearch={() => {
                setMobileDrawerOpen(false)
                setSearchOpen(true)
              }}
              onCloseMobile={() => setMobileDrawerOpen(false)}
            />
            <button
              type="button"
              aria-label="Close sidebar"
              onClick={() => setMobileDrawerOpen(false)}
              className="absolute top-3 right-3 p-1 rounded text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-12 border-b px-3 sm:px-4 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-1.5">
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden size-8"
              aria-label="Open menu"
              onClick={() => setMobileDrawerOpen(true)}
            >
              <Menu className="size-4" />
            </Button>

            <Button
              variant="ghost"
              size="icon"
              className="hidden md:inline-flex size-8"
              aria-label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
              onClick={() => setSidebarOpen((prev) => !prev)}
            >
              {sidebarOpen ? (
                <PanelLeftClose className="size-4" />
              ) : (
                <PanelLeftOpen className="size-4" />
              )}
            </Button>
          </div>

          <div className="flex items-center gap-2">
            <PomodoroWidget activeRemId={activeRemId} />

            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-2 text-xs text-muted-foreground"
              onClick={() => setSearchOpen(true)}
            >
              <Search className="size-3.5" />
              <span className="hidden sm:inline">Search</span>
              <kbd className="hidden sm:inline rounded border px-1 text-[10px]">
                Ctrl+K
              </kbd>
            </Button>

            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              aria-label="Toggle theme"
              onClick={() => setDark((prev) => !prev)}
            >
              {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </Button>
          </div>
        </header>

        {view.kind === 'study' ? (
          <ReviewView
            allRems={allRems}
            allCards={allCards}
            activeExamPlans={activeExamPlans}
            scopeRemId={view.scopeRemId}
            focusedExamPlan={view.examPlan ?? null}
            initialCram={view.initialCram ?? false}
            onExit={() => setView({ kind: 'editor' })}
          />
        ) : view.kind === 'exam' ? (
          <ExamView
            allRems={allRems}
            allCards={allCards}
            examPlans={examPlans}
            onStudyExamPlan={handleStudyExamPlan}
            onExit={() => setView({ kind: 'editor' })}
          />
        ) : (
          <DocumentEditor
            allRems={allRems}
            allCards={allCards}
            examPlans={examPlans}
            activeRemId={activeRemId}
            onSelectRem={handleSelectRem}
            onStudyScope={handleOpenStudy}
          />
        )}
      </div>

      <CommandPalette
        open={searchOpen}
        onOpenChange={setSearchOpen}
        allRems={allRems}
        dark={dark}
        onToggleTheme={() => setDark((prev) => !prev)}
        onSelectRem={handleSelectRem}
      />
    </div>
  )
}

export default App
