import { useEffect, useMemo, useState } from 'react'
import { Menu, Moon, PanelLeftClose, PanelLeftOpen, Search, Sun, X } from 'lucide-react'
import { CommandPalette } from '@/components/CommandPalette'
import { DocumentEditor } from '@/components/DocumentEditor'
import { ReviewView } from '@/components/ReviewView'
import { Sidebar } from '@/components/Sidebar'
import { Button } from '@/components/ui/button'
import { buildStudyQueue } from '@/db/cardRepository'
import { db } from '@/db/database'
import { ensureWorkspaceSeed } from '@/db/remRepository'
import { useLiveQuery } from '@/db/useLiveQuery'
import type { Card, Rem } from '@/types/domain'

const THEME_KEY = 'opencard-theme'
const ACTIVE_REM_KEY = 'opencard-active-rem'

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
  const [studyState, setStudyState] = useState<{
    active: boolean
    scopeRemId: string | null
  }>({ active: false, scopeRemId: null })

  const allRems = useLiveQuery<Rem[]>(() => db.rems.toArray(), [], [])
  const allCards = useLiveQuery<Card[]>(() => db.cards.toArray(), [], [])

  const dueCount = useMemo(
    () => buildStudyQueue({ allRems, allCards }).length,
    [allRems, allCards],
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
    setStudyState({ active: false, scopeRemId: null })
  }

  function handleOpenStudy(scopeRemId: string | null) {
    setStudyState({ active: true, scopeRemId })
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
            isStudying={studyState.active}
            onSelectRem={handleSelectRem}
            onOpenStudy={handleOpenStudy}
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
              isStudying={studyState.active}
              onSelectRem={handleSelectRem}
              onOpenStudy={handleOpenStudy}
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

          <div className="flex items-center gap-1.5">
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

        {studyState.active ? (
          <ReviewView
            allRems={allRems}
            allCards={allCards}
            scopeRemId={studyState.scopeRemId}
            onExit={() => setStudyState({ active: false, scopeRemId: null })}
          />
        ) : (
          <DocumentEditor
            allRems={allRems}
            allCards={allCards}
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
