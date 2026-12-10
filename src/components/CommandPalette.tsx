import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Command } from 'cmdk'
import {
  BookOpen,
  CalendarClock,
  CalendarDays,
  Cloud,
  Compass,
  GraduationCap,
  Hash,
  Layers,
  Moon,
  Palette,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Sun,
  Tag,
  Trash2,
} from 'lucide-react'
import { FormattedText } from '@/components/FormattedText'
import { RemIcon } from '@/components/RemIcon'
import { getCardsForTag } from '@/db/cardRepository'
import {
  createRem,
  getOrCreateDailyNote,
} from '@/db/remRepository'
import { getOnboardingCopy } from '@/lib/onboarding/onboardingI18n'
import type { SupportedLocale } from '@/lib/settingsStore'
import type { ThemeDefinition } from '@/lib/theme/types'
import type { Card, Rem } from '@/types/domain'

interface CommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  allRems: Rem[]
  allCards?: Card[]
  initialQuery?: string
  dark: boolean
  onToggleTheme: () => void
  themes?: ThemeDefinition[]
  activeThemeId?: string
  onSelectTheme?: (theme: ThemeDefinition) => void
  onSelectRem: (id: string) => void
  onOpenFlashcards?: () => void
  onOpenExams?: () => void
  onOpenQuiz?: () => void
  onOpenTrash?: () => void
  onOpenSettings?: () => void
  onOpenSyncSettings?: () => void
  onStudyTag?: (tag: string) => void
  onStartTeachBack?: () => void
  language?: SupportedLocale
  onReplayTour?: () => void
  onReplaySetup?: () => void
}

interface QuickActionDef {
  id: string
  label: string
  keywords: string
  icon: ReactNode
  onSelect: () => void
}

function CommandPaletteDialog({
  onOpenChange,
  allRems,
  allCards = [],
  initialQuery = '',
  dark,
  onToggleTheme,
  themes = [],
  activeThemeId,
  onSelectTheme,
  onSelectRem,
  onOpenFlashcards,
  onOpenExams,
  onOpenQuiz,
  onOpenTrash,
  onOpenSettings,
  onOpenSyncSettings,
  onStudyTag,
  onStartTeachBack,
  language = 'en',
  onReplayTour,
  onReplaySetup,
}: Omit<CommandPaletteProps, 'open'>) {
  const [query, setQuery] = useState(initialQuery)

  const activeRems = useMemo(
    () => allRems.filter((r) => r.deletedAt === null),
    [allRems],
  )

  const remById = useMemo(
    () => new Map(activeRems.map((r) => [r.id, r])),
    [activeRems],
  )

  const parentDocLabelById = useMemo(() => {
    const map = new Map<string, string>()
    for (const rem of activeRems) {
      if (rem.type !== 'bullet') continue
      let curParentId = rem.parentId
      const seen = new Set<string>()
      let docTitle = ''
      while (curParentId && !seen.has(curParentId)) {
        seen.add(curParentId)
        const parent = remById.get(curParentId)
        if (!parent) break
        if (parent.type === 'document' || parent.type === 'folder') {
          docTitle = parent.content.trim() || 'Untitled'
          break
        }
        curParentId = parent.parentId
      }
      if (docTitle) map.set(rem.id, docTitle)
    }
    return map
  }, [activeRems, remById])

  const documents = useMemo(
    () =>
      activeRems.filter(
        (r) => r.type === 'document' || r.type === 'folder',
      ),
    [activeRems],
  )

  const bullets = useMemo(
    () =>
      activeRems.filter(
        (r) => r.type === 'bullet' && r.content.trim().length > 0,
      ),
    [activeRems],
  )

  const tagEntries = useMemo(() => {
    const counts = new Map<string, number>()
    for (const rem of activeRems) {
      const seenOnRem = new Set<string>()
      for (const rawTag of rem.tags) {
        const norm = rawTag.trim().replace(/^#/, '').toLowerCase()
        if (!norm || seenOnRem.has(norm)) continue
        seenOnRem.add(norm)
        counts.set(norm, (counts.get(norm) ?? 0) + 1)
      }
    }
    return Array.from(counts.entries())
      .map(([tag, remCount]) => ({
        tag,
        remCount,
        cardCount: getCardsForTag(allRems, allCards, tag).length,
      }))
      .sort((a, b) => b.remCount - a.remCount || a.tag.localeCompare(b.tag))
  }, [activeRems, allRems, allCards])

  const quickActions = useMemo<QuickActionDef[]>(() => {
    async function handleNewDocument() {
      const doc = await createRem({
        parentId: null,
        type: 'document',
        content: 'Untitled Document',
      })
      await createRem({
        parentId: doc.id,
        type: 'bullet',
        content: '',
      })
      onSelectRem(doc.id)
      onOpenChange(false)
    }

    async function handleDailyNote() {
      const id = await getOrCreateDailyNote()
      onSelectRem(id)
      onOpenChange(false)
    }

    const actions: QuickActionDef[] = [
      {
        id: 'daily-note',
        label: "Open Today's Daily Note",
        keywords: 'today daily journal note calendar',
        icon: <CalendarDays className="size-4 text-muted-foreground" />,
        onSelect: () => void handleDailyNote(),
      },
      {
        id: 'new-doc',
        label: 'Create New Document',
        keywords: 'new document create note page',
        icon: <Plus className="size-4 text-muted-foreground" />,
        onSelect: () => void handleNewDocument(),
      },
    ]

    if (onOpenFlashcards) {
      actions.push({
        id: 'open-flashcards',
        label: 'Open Flashcards',
        keywords: 'flashcards review study cards home',
        icon: <Layers className="size-4 text-muted-foreground" />,
        onSelect: () => {
          onOpenFlashcards()
          onOpenChange(false)
        },
      })
    }
    if (onOpenExams) {
      actions.push({
        id: 'open-exams',
        label: 'Open Exams Calendar',
        keywords: 'exams calendar schedule forecast',
        icon: <CalendarClock className="size-4 text-muted-foreground" />,
        onSelect: () => {
          onOpenExams()
          onOpenChange(false)
        },
      })
    }
    if (onOpenQuiz) {
      actions.push({
        id: 'open-quiz',
        label: 'Open Practice Quiz',
        keywords: 'exam quiz test practice',
        icon: <GraduationCap className="size-4 text-muted-foreground" />,
        onSelect: () => {
          onOpenQuiz()
          onOpenChange(false)
        },
      })
    }
    if (onStartTeachBack) {
      actions.push({
        id: 'ai-teach-back',
        label: 'Start Feynman Teach-Back',
        keywords: 'feynman teach back ai coach weak cards exam tutor',
        icon: <GraduationCap className="size-4 text-primary" />,
        onSelect: () => {
          onStartTeachBack()
          onOpenChange(false)
        },
      })
    }
    if (onOpenTrash) {
      actions.push({
        id: 'open-trash',
        label: 'Open Trash',
        keywords: 'trash deleted restore bin',
        icon: <Trash2 className="size-4 text-muted-foreground" />,
        onSelect: () => {
          onOpenTrash()
          onOpenChange(false)
        },
      })
    }
    if (onOpenSettings) {
      actions.push({
        id: 'open-settings',
        label: 'Open Settings',
        keywords: 'settings preferences appearance scheduler backup',
        icon: <Settings className="size-4 text-muted-foreground" />,
        onSelect: () => {
          onOpenSettings()
          onOpenChange(false)
        },
      })
    }
    if (onOpenSyncSettings) {
      actions.push({
        id: 'open-sync',
        label: 'Open Sync Settings',
        keywords: 'sync github cloud local folder backup',
        icon: <Cloud className="size-4 text-muted-foreground" />,
        onSelect: () => {
          onOpenSyncSettings()
          onOpenChange(false)
        },
      })
    }

    const onboardingCopy = getOnboardingCopy(language)
    if (onReplayTour) {
      actions.push({
        id: 'replay-tour',
        label: onboardingCopy.replay.cmdReplayTour,
        keywords: 'onboarding tour guide tutorial help walkthrough',
        icon: <Compass className="size-4 text-muted-foreground" />,
        onSelect: () => {
          onOpenChange(false)
          onReplayTour()
        },
      })
    }
    if (onReplaySetup) {
      actions.push({
        id: 'replay-setup',
        label: onboardingCopy.replay.cmdReplaySetup,
        keywords: 'onboarding welcome setup wizard tutorial help',
        icon: <RotateCcw className="size-4 text-muted-foreground" />,
        onSelect: () => {
          onOpenChange(false)
          onReplaySetup()
        },
      })
    }

    actions.push({
      id: 'toggle-theme',
      label: `Toggle ${dark ? 'Light' : 'Dark'} Theme`,
      keywords: 'theme dark light appearance mode',
      icon: dark ? (
        <Sun className="size-4 text-muted-foreground" />
      ) : (
        <Moon className="size-4 text-muted-foreground" />
      ),
      onSelect: () => {
        onToggleTheme()
        onOpenChange(false)
      },
    })

    return actions
  }, [
    dark,
    language,
    onOpenChange,
    onOpenExams,
    onOpenFlashcards,
    onOpenQuiz,
    onOpenSettings,
    onOpenSyncSettings,
    onOpenTrash,
    onReplaySetup,
    onReplayTour,
    onSelectRem,
    onStartTeachBack,
    onToggleTheme,
  ])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const isTagQuery = q.startsWith('#')
    const tagQuery = isTagQuery ? q.slice(1) : q

    const studyTagMatch =
      isTagQuery && tagQuery.length > 0 && onStudyTag
        ? tagEntries.find(
            (e) => e.tag === tagQuery && e.cardCount > 0,
          ) ??
          tagEntries.find(
            (e) => e.tag.includes(tagQuery) && e.cardCount > 0,
          ) ??
          null
        : null

    const matchedActions = isTagQuery
      ? []
      : quickActions.filter(
          (a) =>
            !q ||
            a.label.toLowerCase().includes(q) ||
            a.keywords.includes(q),
        )

    const matchedThemes =
      !isTagQuery && onSelectTheme && themes.length > 0
        ? themes
            .filter(
              (th) =>
                !q ||
                th.name.toLowerCase().includes(q) ||
                (th.description?.toLowerCase().includes(q) ?? false) ||
                th.colorScheme.includes(q) ||
                'theme'.includes(q),
            )
            .slice(0, q ? 16 : 6)
        : []

    const matchedTags = tagEntries
      .filter((entry) => !tagQuery || entry.tag.includes(tagQuery))
      .slice(0, q ? 15 : 8)

    const matchedDocs = documents
      .filter((doc) => {
        if (!q) return true
        if (isTagQuery) {
          return (
            doc.tags.some((t) => t.toLowerCase().includes(tagQuery)) ||
            doc.content.toLowerCase().includes(q)
          )
        }
        return (
          doc.content.toLowerCase().includes(q) ||
          doc.tags.some((t) => t.toLowerCase().includes(q))
        )
      })
      .slice(0, 30)

    const allMatchedBullets = bullets.filter((bullet) => {
      if (!q) return true
      if (isTagQuery) {
        return (
          bullet.tags.some((t) => t.toLowerCase().includes(tagQuery)) ||
          bullet.content.toLowerCase().includes(q)
        )
      }
      return (
        bullet.content.toLowerCase().includes(q) ||
        bullet.tags.some((t) => t.toLowerCase().includes(q))
      )
    })

    const matchedBullets = allMatchedBullets.slice(0, 40)

    return {
      studyTagMatch,
      matchedActions,
      matchedThemes,
      matchedTags,
      matchedDocs,
      matchedBullets,
      totalMatchedBullets: allMatchedBullets.length,
    }
  }, [query, quickActions, themes, onSelectTheme, tagEntries, documents, bullets, onStudyTag])

  const hasNoResults =
    !filtered.studyTagMatch &&
    filtered.matchedActions.length === 0 &&
    filtered.matchedThemes.length === 0 &&
    filtered.matchedTags.length === 0 &&
    filtered.matchedDocs.length === 0 &&
    filtered.matchedBullets.length === 0

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-start justify-center pt-[max(2rem,env(safe-area-inset-top))] sm:pt-[15vh] px-3 sm:px-4"
      onClick={() => onOpenChange(false)}
    >
      <div
        className="w-full max-w-lg rounded-xl border bg-popover text-popover-foreground shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <Command shouldFilter={false} className="w-full">
          <div className="flex items-center border-b px-3">
            <Search className="size-4 text-muted-foreground shrink-0 mr-2" />
            <Command.Input
              autoFocus
              value={query}
              onValueChange={setQuery}
              placeholder="Search notes, #tags, or actions..."
              className="flex h-11 w-full bg-transparent py-3 text-base sm:text-sm outline-none placeholder:text-muted-foreground"
            />
          </div>

          <Command.List className="max-h-[60dvh] sm:max-h-80 overflow-y-auto p-2 space-y-2">
            {hasNoResults && (
              <div className="py-6 text-center text-sm text-muted-foreground">
                No matching results.
              </div>
            )}

            {filtered.studyTagMatch && onStudyTag && (
              <Command.Group
                heading="Study Tag"
                className="text-[11px] font-medium text-muted-foreground px-1"
              >
                <Command.Item
                  value={`study-tag-${filtered.studyTagMatch.tag}`}
                  onSelect={() => {
                    onStudyTag(filtered.studyTagMatch!.tag)
                    onOpenChange(false)
                  }}
                  className="flex items-center justify-between gap-2 rounded-md px-2 py-2.5 sm:py-2 text-sm text-foreground cursor-pointer aria-selected:bg-accent"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <BookOpen className="size-4 text-primary shrink-0" />
                    <span className="truncate font-medium">
                      Study #{filtered.studyTagMatch.tag}
                    </span>
                  </div>
                  <span className="text-xs text-muted-foreground shrink-0 tabular-nums">
                    {filtered.studyTagMatch.cardCount} cards
                  </span>
                </Command.Item>
              </Command.Group>
            )}

            {filtered.matchedActions.length > 0 && (
              <Command.Group
                heading="Quick Actions"
                className="text-[11px] font-medium text-muted-foreground px-1"
              >
                {filtered.matchedActions.map((action) => (
                  <Command.Item
                    key={action.id}
                    value={action.id}
                    onSelect={action.onSelect}
                    className="flex items-center gap-2 rounded-md px-2 py-2.5 sm:py-2 text-sm text-foreground cursor-pointer aria-selected:bg-accent"
                  >
                    {action.icon}
                    <span>{action.label}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {filtered.matchedThemes.length > 0 && onSelectTheme && (
              <Command.Group
                heading="Themes"
                className="text-[11px] font-medium text-muted-foreground px-1"
              >
                {filtered.matchedThemes.map((th) => {
                  const isActive = th.id === activeThemeId
                  return (
                    <Command.Item
                      key={`theme-${th.id}`}
                      value={`theme-${th.id}`}
                      onSelect={() => {
                        onSelectTheme(th)
                        onOpenChange(false)
                      }}
                      className="flex items-center justify-between gap-2 rounded-md px-2 py-2 sm:py-1.5 text-sm text-foreground cursor-pointer aria-selected:bg-accent"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Palette className="size-3.5 text-muted-foreground shrink-0" />
                        <span className="flex items-center gap-0.5 shrink-0">
                          <span
                            className="size-2.5 rounded-full border border-border/60"
                            style={{ backgroundColor: th.colors.background }}
                          />
                          <span
                            className="size-2.5 rounded-full border border-border/60"
                            style={{ backgroundColor: th.colors.primary }}
                          />
                        </span>
                        <span className="truncate">{th.name}</span>
                      </div>
                      <span className="text-[11px] text-muted-foreground shrink-0 capitalize">
                        {isActive ? 'Active' : th.colorScheme}
                      </span>
                    </Command.Item>
                  )
                })}
              </Command.Group>
            )}

            {filtered.matchedTags.length > 0 && (
              <Command.Group
                heading="Tags"
                className="text-[11px] font-medium text-muted-foreground px-1"
              >
                {filtered.matchedTags.map((entry) => (
                  <Command.Item
                    key={`tag-${entry.tag}`}
                    value={`tag-${entry.tag}`}
                    onSelect={() => setQuery(`#${entry.tag}`)}
                    className="flex items-center justify-between gap-2 rounded-md px-2 py-2 sm:py-1.5 text-sm text-foreground cursor-pointer aria-selected:bg-accent"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Tag className="size-3.5 text-muted-foreground shrink-0" />
                      <span className="truncate">#{entry.tag}</span>
                    </div>
                    <span className="text-[11px] text-muted-foreground shrink-0 tabular-nums">
                      {entry.remCount} {entry.remCount === 1 ? 'note' : 'notes'}
                      {entry.cardCount > 0 ? ` · ${entry.cardCount} cards` : ''}
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {filtered.matchedDocs.length > 0 && (
              <Command.Group
                heading="Documents & Folders"
                className="text-[11px] font-medium text-muted-foreground px-1"
              >
                {filtered.matchedDocs.map((item) => (
                  <Command.Item
                    key={item.id}
                    value={`doc-${item.id}`}
                    onSelect={() => {
                      onSelectRem(item.id)
                      onOpenChange(false)
                    }}
                    className="flex items-center gap-2 rounded-md px-2 py-2.5 sm:py-2 text-sm text-foreground cursor-pointer aria-selected:bg-accent"
                  >
                    <RemIcon rem={item} className="size-4 shrink-0" />
                    <span className="truncate">
                      {item.content || 'Untitled'}
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {filtered.matchedBullets.length > 0 && (
              <Command.Group
                heading={
                  filtered.totalMatchedBullets > filtered.matchedBullets.length
                    ? `Bullets (${filtered.matchedBullets.length} of ${filtered.totalMatchedBullets})`
                    : 'Bullets'
                }
                className="text-[11px] font-medium text-muted-foreground px-1"
              >
                {filtered.matchedBullets.map((bullet) => {
                  const parentTitle = parentDocLabelById.get(bullet.id)
                  return (
                    <Command.Item
                      key={bullet.id}
                      value={`bullet-${bullet.id}`}
                      onSelect={() => {
                        onSelectRem(bullet.id)
                        onOpenChange(false)
                      }}
                      className="flex items-start gap-2 rounded-md px-2 py-2 sm:py-1.5 text-sm text-foreground cursor-pointer aria-selected:bg-accent"
                    >
                      <Hash className="size-3.5 text-muted-foreground shrink-0 mt-1" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate">
                          <FormattedText
                            text={bullet.content}
                            interactive={false}
                            compact
                          />
                        </div>
                        {parentTitle && (
                          <div className="text-[11px] text-muted-foreground truncate">
                            {parentTitle}
                          </div>
                        )}
                      </div>
                    </Command.Item>
                  )
                })}
              </Command.Group>
            )}
          </Command.List>
        </Command>
      </div>
    </div>
  )
}

export function CommandPalette({
  open,
  onOpenChange,
  initialQuery = '',
  ...rest
}: CommandPaletteProps) {
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        onOpenChange(!open)
        return
      }
      if (open && e.key === 'Escape') {
        e.preventDefault()
        onOpenChange(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onOpenChange])

  if (!open) return null

  return (
    <CommandPaletteDialog
      key={initialQuery}
      initialQuery={initialQuery}
      onOpenChange={onOpenChange}
      {...rest}
    />
  )
}
