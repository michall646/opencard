import {
  Atom,
  Award,
  Binary,
  Bone,
  BookOpen,
  Bookmark,
  Brain,
  Briefcase,
  Calculator,
  ClipboardList,
  Code2,
  Compass,
  Cpu,
  Database,
  Dna,
  FileCode,
  FileText,
  Flame,
  FlaskConical,
  FolderKanban,
  Globe,
  GraduationCap,
  HeartPulse,
  Highlighter,
  History,
  Hourglass,
  Key,
  Landmark,
  Languages,
  Layers,
  Leaf,
  Library,
  Lightbulb,
  ListChecks,
  Microscope,
  Music,
  NotebookPen,
  Orbit,
  Palette,
  PenTool,
  Pill,
  Puzzle,
  Rocket,
  Scale,
  ScrollText,
  Shield,
  Sigma,
  Sparkles,
  Star,
  Stethoscope,
  StickyNote,
  Syringe,
  Target,
  Terminal,
  TrendingUp,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import type { RemColor } from '@/types/domain'

export interface RemColorConfig {
  id: RemColor
  label: string
  iconClass: string
  folderFillClass: string
  badgeBgClass: string
  swatchClass: string
}

export const REM_COLOR_OPTIONS: RemColorConfig[] = [
  {
    id: 'slate',
    label: 'Slate',
    iconClass: 'text-slate-600 dark:text-slate-300',
    folderFillClass: 'fill-slate-500/20 dark:fill-slate-400/20',
    badgeBgClass:
      'bg-slate-500/12 border-slate-500/25 hover:bg-slate-500/20',
    swatchClass: 'bg-slate-500',
  },
  {
    id: 'red',
    label: 'Red',
    iconClass: 'text-red-600 dark:text-red-400',
    folderFillClass: 'fill-red-500/20 dark:fill-red-400/20',
    badgeBgClass: 'bg-red-500/12 border-red-500/25 hover:bg-red-500/20',
    swatchClass: 'bg-red-500',
  },
  {
    id: 'orange',
    label: 'Orange',
    iconClass: 'text-orange-600 dark:text-orange-400',
    folderFillClass: 'fill-orange-500/20 dark:fill-orange-400/20',
    badgeBgClass:
      'bg-orange-500/12 border-orange-500/25 hover:bg-orange-500/20',
    swatchClass: 'bg-orange-500',
  },
  {
    id: 'amber',
    label: 'Amber',
    iconClass: 'text-amber-600 dark:text-amber-400',
    folderFillClass: 'fill-amber-500/20 dark:fill-amber-400/20',
    badgeBgClass:
      'bg-amber-500/12 border-amber-500/25 hover:bg-amber-500/20',
    swatchClass: 'bg-amber-500',
  },
  {
    id: 'emerald',
    label: 'Emerald',
    iconClass: 'text-emerald-600 dark:text-emerald-400',
    folderFillClass: 'fill-emerald-500/20 dark:fill-emerald-400/20',
    badgeBgClass:
      'bg-emerald-500/12 border-emerald-500/25 hover:bg-emerald-500/20',
    swatchClass: 'bg-emerald-500',
  },
  {
    id: 'teal',
    label: 'Teal',
    iconClass: 'text-teal-600 dark:text-teal-400',
    folderFillClass: 'fill-teal-500/20 dark:fill-teal-400/20',
    badgeBgClass: 'bg-teal-500/12 border-teal-500/25 hover:bg-teal-500/20',
    swatchClass: 'bg-teal-500',
  },
  {
    id: 'sky',
    label: 'Sky',
    iconClass: 'text-sky-600 dark:text-sky-400',
    folderFillClass: 'fill-sky-500/20 dark:fill-sky-400/20',
    badgeBgClass: 'bg-sky-500/12 border-sky-500/25 hover:bg-sky-500/20',
    swatchClass: 'bg-sky-500',
  },
  {
    id: 'blue',
    label: 'Blue',
    iconClass: 'text-blue-600 dark:text-blue-400',
    folderFillClass: 'fill-blue-500/20 dark:fill-blue-400/20',
    badgeBgClass: 'bg-blue-500/12 border-blue-500/25 hover:bg-blue-500/20',
    swatchClass: 'bg-blue-500',
  },
  {
    id: 'indigo',
    label: 'Indigo',
    iconClass: 'text-indigo-600 dark:text-indigo-400',
    folderFillClass: 'fill-indigo-500/20 dark:fill-indigo-400/20',
    badgeBgClass:
      'bg-indigo-500/12 border-indigo-500/25 hover:bg-indigo-500/20',
    swatchClass: 'bg-indigo-500',
  },
  {
    id: 'purple',
    label: 'Purple',
    iconClass: 'text-purple-600 dark:text-purple-400',
    folderFillClass: 'fill-purple-500/20 dark:fill-purple-400/20',
    badgeBgClass:
      'bg-purple-500/12 border-purple-500/25 hover:bg-purple-500/20',
    swatchClass: 'bg-purple-500',
  },
  {
    id: 'pink',
    label: 'Pink',
    iconClass: 'text-pink-600 dark:text-pink-400',
    folderFillClass: 'fill-pink-500/20 dark:fill-pink-400/20',
    badgeBgClass: 'bg-pink-500/12 border-pink-500/25 hover:bg-pink-500/20',
    swatchClass: 'bg-pink-500',
  },
  {
    id: 'rose',
    label: 'Rose',
    iconClass: 'text-rose-600 dark:text-rose-400',
    folderFillClass: 'fill-rose-500/20 dark:fill-rose-400/20',
    badgeBgClass: 'bg-rose-500/12 border-rose-500/25 hover:bg-rose-500/20',
    swatchClass: 'bg-rose-500',
  },
]

export const REM_ICON_CATEGORIES = [
  'Study & Notes',
  'STEM & Medicine',
  'Humanities & General',
] as const

export type RemIconCategory = (typeof REM_ICON_CATEGORIES)[number]

export type RemIconId =
  // Study & Notes (14)
  | 'file-text'
  | 'book-open'
  | 'graduation-cap'
  | 'notebook-pen'
  | 'bookmark'
  | 'clipboard-list'
  | 'library'
  | 'scroll-text'
  | 'file-code'
  | 'folder-kanban'
  | 'pen-tool'
  | 'highlighter'
  | 'list-checks'
  | 'sticky-note'
  // STEM & Medicine (20)
  | 'brain'
  | 'flask-conical'
  | 'atom'
  | 'dna'
  | 'stethoscope'
  | 'calculator'
  | 'code-2'
  | 'microscope'
  | 'heart-pulse'
  | 'cpu'
  | 'pill'
  | 'syringe'
  | 'bone'
  | 'leaf'
  | 'orbit'
  | 'sigma'
  | 'terminal'
  | 'database'
  | 'binary'
  | 'zap'
  // Humanities & General (22)
  | 'globe'
  | 'languages'
  | 'landmark'
  | 'scale'
  | 'palette'
  | 'music'
  | 'lightbulb'
  | 'target'
  | 'flame'
  | 'star'
  | 'sparkles'
  | 'compass'
  | 'history'
  | 'hourglass'
  | 'briefcase'
  | 'trending-up'
  | 'award'
  | 'puzzle'
  | 'rocket'
  | 'shield'
  | 'key'
  | 'layers'

export interface RemIconOption {
  id: RemIconId
  label: string
  category: RemIconCategory
  keywords: string[]
  icon: LucideIcon
}

export const REM_ICON_OPTIONS: RemIconOption[] = [
  // Study & Notes
  {
    id: 'file-text',
    label: 'Document',
    category: 'Study & Notes',
    keywords: ['note', 'page', 'doc', 'default', 'text'],
    icon: FileText,
  },
  {
    id: 'book-open',
    label: 'Book',
    category: 'Study & Notes',
    keywords: ['reading', 'textbook', 'study', 'chapter'],
    icon: BookOpen,
  },
  {
    id: 'graduation-cap',
    label: 'Academic',
    category: 'Study & Notes',
    keywords: ['exam', 'degree', 'university', 'course'],
    icon: GraduationCap,
  },
  {
    id: 'notebook-pen',
    label: 'Notebook',
    category: 'Study & Notes',
    keywords: ['lecture', 'write', 'journal', 'summary'],
    icon: NotebookPen,
  },
  {
    id: 'bookmark',
    label: 'Bookmark',
    category: 'Study & Notes',
    keywords: ['important', 'key', 'saved', 'reference'],
    icon: Bookmark,
  },
  {
    id: 'clipboard-list',
    label: 'Checklist',
    category: 'Study & Notes',
    keywords: ['syllabus', 'tasks', 'plan', 'list'],
    icon: ClipboardList,
  },
  {
    id: 'library',
    label: 'Library',
    category: 'Study & Notes',
    keywords: ['books', 'archive', 'collection', 'knowledge'],
    icon: Library,
  },
  {
    id: 'scroll-text',
    label: 'Scroll',
    category: 'Study & Notes',
    keywords: ['essay', 'paper', 'manuscript', 'document'],
    icon: ScrollText,
  },
  {
    id: 'file-code',
    label: 'Code Note',
    category: 'Study & Notes',
    keywords: ['script', 'snippet', 'dev', 'syntax'],
    icon: FileCode,
  },
  {
    id: 'folder-kanban',
    label: 'Project Board',
    category: 'Study & Notes',
    keywords: ['kanban', 'sprint', 'study plan', 'modules'],
    icon: FolderKanban,
  },
  {
    id: 'pen-tool',
    label: 'Illustration / Notes',
    category: 'Study & Notes',
    keywords: ['diagram', 'sketch', 'draw', 'essay'],
    icon: PenTool,
  },
  {
    id: 'highlighter',
    label: 'Highlights',
    category: 'Study & Notes',
    keywords: ['review', 'key points', 'summary', 'markup'],
    icon: Highlighter,
  },
  {
    id: 'list-checks',
    label: 'Exam Checklist',
    category: 'Study & Notes',
    keywords: ['rubric', 'verified', 'practice', 'todo'],
    icon: ListChecks,
  },
  {
    id: 'sticky-note',
    label: 'Quick Note',
    category: 'Study & Notes',
    keywords: ['memo', 'reminder', 'cheat sheet', 'flash'],
    icon: StickyNote,
  },

  // STEM & Medicine
  {
    id: 'brain',
    label: 'Neuro / Mind',
    category: 'STEM & Medicine',
    keywords: ['neuroanatomy', 'psychology', 'memory', 'cognition'],
    icon: Brain,
  },
  {
    id: 'flask-conical',
    label: 'Chemistry',
    category: 'STEM & Medicine',
    keywords: ['lab', 'organic', 'biochemistry', 'experiment'],
    icon: FlaskConical,
  },
  {
    id: 'atom',
    label: 'Physics',
    category: 'STEM & Medicine',
    keywords: ['quantum', 'atomic', 'science', 'chemistry'],
    icon: Atom,
  },
  {
    id: 'dna',
    label: 'Biology / Genetics',
    category: 'STEM & Medicine',
    keywords: ['genetics', 'molecular', 'cell', 'evolution'],
    icon: Dna,
  },
  {
    id: 'stethoscope',
    label: 'Medicine',
    category: 'STEM & Medicine',
    keywords: ['clinical', 'pharmacology', 'doctor', 'health'],
    icon: Stethoscope,
  },
  {
    id: 'calculator',
    label: 'Math',
    category: 'STEM & Medicine',
    keywords: ['calculus', 'algebra', 'statistics', 'numbers'],
    icon: Calculator,
  },
  {
    id: 'code-2',
    label: 'Programming',
    category: 'STEM & Medicine',
    keywords: ['algorithms', 'cs', 'software', 'coding'],
    icon: Code2,
  },
  {
    id: 'microscope',
    label: 'Microbiology',
    category: 'STEM & Medicine',
    keywords: ['histology', 'pathology', 'cells', 'lab'],
    icon: Microscope,
  },
  {
    id: 'heart-pulse',
    label: 'Physiology',
    category: 'STEM & Medicine',
    keywords: ['cardiology', 'anatomy', 'vitals', 'medical'],
    icon: HeartPulse,
  },
  {
    id: 'cpu',
    label: 'Hardware / Systems',
    category: 'STEM & Medicine',
    keywords: ['architecture', 'electronics', 'computer', 'ai'],
    icon: Cpu,
  },
  {
    id: 'pill',
    label: 'Pharmacology',
    category: 'STEM & Medicine',
    keywords: ['drugs', 'medication', 'pharmacy', 'rx'],
    icon: Pill,
  },
  {
    id: 'syringe',
    label: 'Immunology / Vaccines',
    category: 'STEM & Medicine',
    keywords: ['injection', 'clinical', 'vaccine', 'blood'],
    icon: Syringe,
  },
  {
    id: 'bone',
    label: 'Anatomy / MSK',
    category: 'STEM & Medicine',
    keywords: ['orthopedics', 'skeleton', 'musculoskeletal', 'joint'],
    icon: Bone,
  },
  {
    id: 'leaf',
    label: 'Botany / Ecology',
    category: 'STEM & Medicine',
    keywords: ['plants', 'environment', 'photosynthesis', 'nature'],
    icon: Leaf,
  },
  {
    id: 'orbit',
    label: 'Astronomy / Mechanics',
    category: 'STEM & Medicine',
    keywords: ['space', 'astrophysics', 'planets', 'gravity'],
    icon: Orbit,
  },
  {
    id: 'sigma',
    label: 'Statistics / Series',
    category: 'STEM & Medicine',
    keywords: ['probability', 'sum', 'calculus', 'proof'],
    icon: Sigma,
  },
  {
    id: 'terminal',
    label: 'CLI / Linux',
    category: 'STEM & Medicine',
    keywords: ['shell', 'bash', 'systems', 'devops'],
    icon: Terminal,
  },
  {
    id: 'database',
    label: 'Databases / SQL',
    category: 'STEM & Medicine',
    keywords: ['storage', 'data', 'backend', 'queries'],
    icon: Database,
  },
  {
    id: 'binary',
    label: 'Discrete Math / Bits',
    category: 'STEM & Medicine',
    keywords: ['logic', 'boolean', 'encoding', 'algorithms'],
    icon: Binary,
  },
  {
    id: 'zap',
    label: 'Electromagnetism / Energy',
    category: 'STEM & Medicine',
    keywords: ['electricity', 'circuits', 'power', 'action potential'],
    icon: Zap,
  },

  // Humanities & General
  {
    id: 'globe',
    label: 'Geography / World',
    category: 'Humanities & General',
    keywords: ['earth', 'politics', 'international', 'culture'],
    icon: Globe,
  },
  {
    id: 'languages',
    label: 'Languages',
    category: 'Humanities & General',
    keywords: ['vocabulary', 'translation', 'grammar', 'linguistics'],
    icon: Languages,
  },
  {
    id: 'landmark',
    label: 'Civilization / Civics',
    category: 'Humanities & General',
    keywords: ['government', 'architecture', 'politics', 'economics'],
    icon: Landmark,
  },
  {
    id: 'scale',
    label: 'Law / Ethics',
    category: 'Humanities & General',
    keywords: ['justice', 'philosophy', 'policy', 'balance'],
    icon: Scale,
  },
  {
    id: 'palette',
    label: 'Art / Design',
    category: 'Humanities & General',
    keywords: ['creative', 'visual', 'color', 'painting'],
    icon: Palette,
  },
  {
    id: 'music',
    label: 'Music',
    category: 'Humanities & General',
    keywords: ['theory', 'audio', 'harmony', 'rhythm'],
    icon: Music,
  },
  {
    id: 'lightbulb',
    label: 'Ideas',
    category: 'Humanities & General',
    keywords: ['insight', 'concept', 'brainstorm', 'tip'],
    icon: Lightbulb,
  },
  {
    id: 'target',
    label: 'Goals',
    category: 'Humanities & General',
    keywords: ['focus', 'objective', 'exam', 'priority'],
    icon: Target,
  },
  {
    id: 'flame',
    label: 'High Yield',
    category: 'Humanities & General',
    keywords: ['hot', 'streak', 'urgent', 'core'],
    icon: Flame,
  },
  {
    id: 'star',
    label: 'Favorite',
    category: 'Humanities & General',
    keywords: ['starred', 'important', 'top', 'best'],
    icon: Star,
  },
  {
    id: 'sparkles',
    label: 'Special',
    category: 'Humanities & General',
    keywords: ['magic', 'highlight', 'polish', 'summary'],
    icon: Sparkles,
  },
  {
    id: 'compass',
    label: 'Guide / Roadmap',
    category: 'Humanities & General',
    keywords: ['overview', 'navigation', 'index', 'map'],
    icon: Compass,
  },
  {
    id: 'history',
    label: 'History / Timeline',
    category: 'Humanities & General',
    keywords: ['past', 'chronology', 'era', 'events'],
    icon: History,
  },
  {
    id: 'hourglass',
    label: 'Deadlines / Pacing',
    category: 'Humanities & General',
    keywords: ['time', 'timer', 'schedule', 'countdown'],
    icon: Hourglass,
  },
  {
    id: 'briefcase',
    label: 'Business / Finance',
    category: 'Humanities & General',
    keywords: ['management', 'career', 'work', 'consulting'],
    icon: Briefcase,
  },
  {
    id: 'trending-up',
    label: 'Economics / Growth',
    category: 'Humanities & General',
    keywords: ['markets', 'stats', 'analytics', 'progress'],
    icon: TrendingUp,
  },
  {
    id: 'award',
    label: 'Honors / Certifications',
    category: 'Humanities & General',
    keywords: ['medal', 'prize', 'achievement', 'board exam'],
    icon: Award,
  },
  {
    id: 'puzzle',
    label: 'Logic / Case Study',
    category: 'Humanities & General',
    keywords: ['problem solving', 'differential', 'riddle', 'strategy'],
    icon: Puzzle,
  },
  {
    id: 'rocket',
    label: 'Launch / Quick Start',
    category: 'Humanities & General',
    keywords: ['fast', 'startup', 'project', 'boost'],
    icon: Rocket,
  },
  {
    id: 'shield',
    label: 'Security / Defense',
    category: 'Humanities & General',
    keywords: ['cybersecurity', 'immunity', 'protection', 'privacy'],
    icon: Shield,
  },
  {
    id: 'key',
    label: 'Key Concepts',
    category: 'Humanities & General',
    keywords: ['unlock', 'password', 'crypto', 'core'],
    icon: Key,
  },
  {
    id: 'layers',
    label: 'Architecture / Decks',
    category: 'Humanities & General',
    keywords: ['stack', 'structure', 'flashcards', 'modules'],
    icon: Layers,
  },
]

const COLOR_MAP = new Map<RemColor, RemColorConfig>(
  REM_COLOR_OPTIONS.map((c) => [c.id, c]),
)

const ICON_MAP = new Map<RemIconId, RemIconOption>(
  REM_ICON_OPTIONS.map((opt) => [opt.id, opt]),
)

export function isValidRemColor(value: unknown): value is RemColor {
  return typeof value === 'string' && COLOR_MAP.has(value as RemColor)
}

export function getRemColorConfig(color?: string | null): RemColorConfig | null {
  if (!color || typeof color !== 'string') return null
  return COLOR_MAP.get(color as RemColor) ?? null
}

export function isValidRemIconId(value: unknown): value is RemIconId {
  return typeof value === 'string' && ICON_MAP.has(value as RemIconId)
}

export function getRemIconOption(iconId?: string | null): RemIconOption | null {
  if (!iconId || typeof iconId !== 'string') return null
  return ICON_MAP.get(iconId as RemIconId) ?? null
}

export function filterRemIcons(query: string): RemIconOption[] {
  const q = query.trim().toLowerCase()
  if (!q) return REM_ICON_OPTIONS
  return REM_ICON_OPTIONS.filter(
    (opt) =>
      opt.label.toLowerCase().includes(q) ||
      opt.id.toLowerCase().includes(q) ||
      opt.category.toLowerCase().includes(q) ||
      opt.keywords.some((kw) => kw.includes(q)),
  )
}
