import { useEffect, useState } from 'react'
import { BookOpen, Clock, FolderTree, Layers, Moon, Sun } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function App() {
  const [dark, setDark] = useState(true)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
  }, [dark])

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <header className="border-b px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5 font-semibold tracking-tight">
          <Layers className="size-5" />
          <span>openCard</span>
          <span className="text-xs font-normal text-muted-foreground border rounded px-1.5 py-0.5">
            Slice 0
          </span>
        </div>

        <Button
          variant="ghost"
          size="icon"
          aria-label="Toggle theme"
          onClick={() => setDark((prev) => !prev)}
        >
          {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </Button>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-6 py-12 space-y-8">
        <div className="space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight">
            Workspace Initialized
          </h1>
          <p className="text-muted-foreground">
            openCard is configured with React, TypeScript, Tailwind CSS v4,
            shadcn/ui, Dexie (IndexedDB), FSRS v5, and PWA support.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-lg border bg-card p-4 space-y-1.5">
            <FolderTree className="size-4 text-muted-foreground" />
            <h2 className="font-medium text-sm">Outliner & Folders</h2>
            <p className="text-xs text-muted-foreground">
              Unified Rem tree persisted locally with fractional indexing.
            </p>
          </div>
          <div className="rounded-lg border bg-card p-4 space-y-1.5">
            <BookOpen className="size-4 text-muted-foreground" />
            <h2 className="font-medium text-sm">FSRS + Exam Mode</h2>
            <p className="text-xs text-muted-foreground">
              Spaced repetition scheduling and timed self-testing.
            </p>
          </div>
          <div className="rounded-lg border bg-card p-4 space-y-1.5">
            <Clock className="size-4 text-muted-foreground" />
            <h2 className="font-medium text-sm">Pomodoro & Sync</h2>
            <p className="text-xs text-muted-foreground">
              Study telemetry and offline-first multi-device sync ready.
            </p>
          </div>
        </div>
      </main>
    </div>
  )
}

export default App
