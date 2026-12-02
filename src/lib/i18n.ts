import type { SupportedLocale } from '@/lib/settingsStore'

export const LOCALE_OPTIONS: Array<{
  code: SupportedLocale
  name: string
  nativeName: string
}> = [
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'pl', name: 'Polish', nativeName: 'Polski' },
  { code: 'de', name: 'German', nativeName: 'Deutsch' },
  { code: 'es', name: 'Spanish', nativeName: 'Español' },
  { code: 'fr', name: 'French', nativeName: 'Français' },
]

export type TranslationKey =
  | 'nav.flashcards'
  | 'nav.examMode'
  | 'nav.todaysNote'
  | 'nav.pinned'
  | 'nav.workspace'
  | 'nav.settings'
  | 'nav.search'
  | 'editor.study'
  | 'editor.portal'
  | 'editor.export'
  | 'editor.addBullet'
  | 'review.showAnswer'
  | 'review.forgot'
  | 'review.hard'
  | 'review.good'
  | 'review.easy'
  | 'review.previous'
  | 'review.queueComplete'
  | 'review.backToNotes'
  | 'sync.local'
  | 'sync.synced'
  | 'sync.syncing'
  | 'sync.error'

const DICTIONARIES: Record<SupportedLocale, Record<TranslationKey, string>> = {
  en: {
    'nav.flashcards': 'Flashcards',
    'nav.examMode': 'Exam Mode',
    'nav.todaysNote': "Today's Note",
    'nav.pinned': 'Pinned',
    'nav.workspace': 'Workspace',
    'nav.settings': 'Settings',
    'nav.search': 'Search',
    'editor.study': 'Study',
    'editor.portal': 'Portal',
    'editor.export': 'Export',
    'editor.addBullet': 'Add a bullet',
    'review.showAnswer': 'Show Answer',
    'review.forgot': 'Forgot',
    'review.hard': 'Hard',
    'review.good': 'Good',
    'review.easy': 'Easy',
    'review.previous': 'Previous',
    'review.queueComplete': "Today's goal complete",
    'review.backToNotes': 'Back to Notes',
    'sync.local': 'Local',
    'sync.synced': 'Synced',
    'sync.syncing': 'Syncing',
    'sync.error': 'Sync Error',
  },
  pl: {
    'nav.flashcards': 'Fiszki',
    'nav.examMode': 'Tryb egzaminu',
    'nav.todaysNote': 'Dzisiejsza notatka',
    'nav.pinned': 'Przypięte',
    'nav.workspace': 'Przestrzeń',
    'nav.settings': 'Ustawienia',
    'nav.search': 'Szukaj',
    'editor.study': 'Ucz się',
    'editor.portal': 'Portal',
    'editor.export': 'Eksport',
    'editor.addBullet': 'Dodaj punkt',
    'review.showAnswer': 'Pokaż odpowiedź',
    'review.forgot': 'Zapomniane',
    'review.hard': 'Trudne',
    'review.good': 'Dobre',
    'review.easy': 'Łatwe',
    'review.previous': 'Poprzednia',
    'review.queueComplete': 'Dzisiejszy cel ukończony',
    'review.backToNotes': 'Wróć do notatek',
    'sync.local': 'Lokalnie',
    'sync.synced': 'Zsynchronizowano',
    'sync.syncing': 'Synchronizacja',
    'sync.error': 'Błąd sync',
  },
  de: {
    'nav.flashcards': 'Lernkarten',
    'nav.examMode': 'Prüfungsmodus',
    'nav.todaysNote': 'Heutige Notiz',
    'nav.pinned': 'Angeheftet',
    'nav.workspace': 'Arbeitsbereich',
    'nav.settings': 'Einstellungen',
    'nav.search': 'Suche',
    'editor.study': 'Lernen',
    'editor.portal': 'Portal',
    'editor.export': 'Exportieren',
    'editor.addBullet': 'Punkt hinzufügen',
    'review.showAnswer': 'Antwort zeigen',
    'review.forgot': 'Vergessen',
    'review.hard': 'Schwer',
    'review.good': 'Gut',
    'review.easy': 'Leicht',
    'review.previous': 'Zurück',
    'review.queueComplete': 'Tagesziel erreicht',
    'review.backToNotes': 'Zurück zu Notizen',
    'sync.local': 'Lokal',
    'sync.synced': 'Synchronisiert',
    'sync.syncing': 'Synchronisiere',
    'sync.error': 'Sync-Fehler',
  },
  es: {
    'nav.flashcards': 'Tarjetas',
    'nav.examMode': 'Modo examen',
    'nav.todaysNote': 'Nota de hoy',
    'nav.pinned': 'Fijados',
    'nav.workspace': 'Espacio',
    'nav.settings': 'Ajustes',
    'nav.search': 'Buscar',
    'editor.study': 'Estudiar',
    'editor.portal': 'Portal',
    'editor.export': 'Exportar',
    'editor.addBullet': 'Añadir viñeta',
    'review.showAnswer': 'Mostrar respuesta',
    'review.forgot': 'Olvidé',
    'review.hard': 'Difícil',
    'review.good': 'Bien',
    'review.easy': 'Fácil',
    'review.previous': 'Anterior',
    'review.queueComplete': 'Meta de hoy completada',
    'review.backToNotes': 'Volver a notas',
    'sync.local': 'Local',
    'sync.synced': 'Sincronizado',
    'sync.syncing': 'Sincronizando',
    'sync.error': 'Error sync',
  },
  fr: {
    'nav.flashcards': 'Cartes',
    'nav.examMode': 'Mode examen',
    'nav.todaysNote': "Note d'aujourd'hui",
    'nav.pinned': 'Épinglés',
    'nav.workspace': 'Espace',
    'nav.settings': 'Paramètres',
    'nav.search': 'Rechercher',
    'editor.study': 'Étudier',
    'editor.portal': 'Portail',
    'editor.export': 'Exporter',
    'editor.addBullet': 'Ajouter un point',
    'review.showAnswer': 'Voir la réponse',
    'review.forgot': 'Oublié',
    'review.hard': 'Difficile',
    'review.good': 'Bien',
    'review.easy': 'Facile',
    'review.previous': 'Précédent',
    'review.queueComplete': 'Objectif du jour terminé',
    'review.backToNotes': 'Retour aux notes',
    'sync.local': 'Local',
    'sync.synced': 'Synchronisé',
    'sync.syncing': 'Synchronisation',
    'sync.error': 'Erreur sync',
  },
}

export function t(locale: SupportedLocale, key: TranslationKey): string {
  return DICTIONARIES[locale]?.[key] ?? DICTIONARIES.en[key]
}
