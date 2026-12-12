import type { SupportedLocale } from '@/lib/settingsStore'

export interface OnboardingSpotlightStopCopy {
  title: string
  desktopBody: string
  mobileBody: string
}

export interface OnboardingChecklistItemCopy {
  title: string
  desktopHint: string
  mobileHint: string
  ctaLabel: string
  secondaryCtaLabel?: string
}

export interface OnboardingCopy {
  wizard: {
    stepOf: (step: number, total: number) => string
    skipSetup: string
    back: string
    next: string
    getStartedCta: string
    finishStarter: string
    finishBlank: string
    openWorkspace: string
    startTourCta: string
    replayBadge: string
    step1Title: string
    step1Subtitle: string
    heroNoteFront: string
    heroNoteBack: string
    heroShowAnswer: string
    heroCard1Syntax: string
    heroCard2Syntax: string
    heroClozeBefore: string
    heroClozeAnswer: string
    heroClozeAfter: string
    heroRatings: {
      forgot: { label: string; interval: string }
      hard: { label: string; interval: string }
      good: { label: string; interval: string }
      easy: { label: string; interval: string }
    }
    languageLabel: string
    step2ThemeTitle: string
    step2ThemeSubtitle: string
    appearanceLabel: string
    themeModes: {
      system: string
      light: string
      dark: string
    }
    themePresetsLabel: string
    step3ProfileTitle: string
    step3ProfileSubtitle: string
    displayNameLabel: string
    displayNamePlaceholder: string
    accentLabel: string
    dailyGoalLabel: string
    cardsPerDay: string
    step4PaceTitle: string
    step4PaceSubtitle: string
    fsrsPaceLabel: string
    fsrsPresets: {
      balanced: { label: string; description: string; badge: string }
      light: { label: string; description: string; badge: string }
      high_recall: { label: string; description: string; badge: string }
      pure_fsrs: { label: string; description: string; badge: string }
    }
    step5StartTitle: string
    step5StartSubtitle: string
    recommendedBadge: string
    paths: {
      starter: { title: string; description: string }
      blank: { title: string; description: string }
      import: { title: string; description: string }
      sync: { title: string; description: string }
    }
    importPanel: {
      title: string
      subtitle: string
      ankiButton: string
      markdownButton: string
      jsonButton: string
      importing: string
      readyHint: string
    }
    syncPanel: {
      title: string
      subtitle: string
      syncedStatus: (notes: number) => string
      waitingHint: string
    }
    replayPanel: {
      title: string
      description: string
      addStarterLabel: string
      addStarterDesc: string
      startTourLabel: string
      startTourDesc: string
      toolsSectionLabel: string
      startTourCta: string
    }
  }
  spotlight: {
    stepCounter: (step: number, total: number) => string
    skipTour: string
    back: string
    next: string
    finishTour: string
    stops: {
      sidebar: OnboardingSpotlightStopCopy
      editor: OnboardingSpotlightStopCopy
      study: OnboardingSpotlightStopCopy
      headerTools: OnboardingSpotlightStopCopy
    }
  }
  checklist: {
    title: string
    progressLabel: (done: number, total: number) => string
    collapse: string
    expand: string
    dismiss: string
    replayTour: string
    allDoneTitle: string
    allDoneSubtitle: string
    doneButton: string
    items: {
      create_card: OnboardingChecklistItemCopy
      first_review: OnboardingChecklistItemCopy
      create_note: OnboardingChecklistItemCopy
      explore_power_tool: OnboardingChecklistItemCopy
    }
  }
  replay: {
    sectionTitle: string
    sectionDescription: string
    replayTourBtn: string
    replaySetupBtn: string
    cmdReplayTour: string
    cmdReplaySetup: string
  }
  starterDoc: {
    title: string
    blankDocTitle: string
    bullets: {
      outlineParent: string
      outlineChild: string
      forwardCard: string
      clozeCard: string
      bidiCard: string
      tryYourOwn: string
    }
  }
}

const EN_COPY: OnboardingCopy = {
  wizard: {
    stepOf: (step, total) => `Step ${step} of ${total}`,
    skipSetup: 'Skip',
    back: 'Back',
    next: 'Continue',
    getStartedCta: 'Get Started',
    finishStarter: 'Start with Guide',
    finishBlank: 'Open Blank Workspace',
    openWorkspace: 'Open Workspace',
    startTourCta: 'Continue',
    replayBadge: 'Setup Replay',
    step1Title: 'Welcome to openCard',
    step1Subtitle:
      'Write structured notes, turn any bullet into an FSRS flashcard, and keep everything local-first.',
    heroNoteFront: 'Spaced repetition',
    heroNoteBack: 'FSRS v5',
    heroShowAnswer: 'Show Answer',
    heroCard1Syntax: 'Note :: Card',
    heroCard2Syntax: 'Cloze {{...}}',
    heroClozeBefore: 'Active recall strengthens ',
    heroClozeAnswer: 'long-term memory',
    heroClozeAfter: '.',
    heroRatings: {
      forgot: { label: 'Forgot', interval: '1m' },
      hard: { label: 'Hard', interval: '10m' },
      good: { label: 'Good', interval: '1d' },
      easy: { label: 'Easy', interval: '4d' },
    },
    languageLabel: 'Language',
    step2ThemeTitle: 'Choose your look',
    step2ThemeSubtitle:
      'Pick light or dark mode and a palette that feels comfortable for long study sessions.',
    appearanceLabel: 'Theme Mode',
    themeModes: {
      system: 'System',
      light: 'Light',
      dark: 'Dark',
    },
    themePresetsLabel: 'Theme Palette',
    step3ProfileTitle: 'Make it yours',
    step3ProfileSubtitle:
      'Add an optional name and set a realistic daily flashcard target.',
    displayNameLabel: 'Display Name (optional)',
    displayNamePlaceholder: 'Student',
    accentLabel: 'Profile Accent',
    dailyGoalLabel: 'Daily Review Goal',
    cardsPerDay: 'cards / day',
    step4PaceTitle: 'Your memory rhythm',
    step4PaceSubtitle:
      'FSRS adapts to your memory curve. Choose how tightly to schedule reviews — changeable anytime.',
    fsrsPaceLabel: 'FSRS Scheduling Preset',
    fsrsPresets: {
      balanced: {
        label: 'Balanced',
        description: 'Recommended default with 1m, 10m learning steps',
        badge: '90%',
      },
      light: {
        label: 'Light',
        description: 'Fewer daily reviews with longer intervals',
        badge: '85%',
      },
      high_recall: {
        label: 'High Recall',
        description: 'Tighter intervals for exams or dense material',
        badge: '94%',
      },
      pure_fsrs: {
        label: 'Pure FSRS',
        description: 'No short-term intra-day learning steps',
        badge: 'FSRS',
      },
    },
    step5StartTitle: 'How would you like to begin?',
    step5StartSubtitle:
      'Choose a starting workspace. Importing or syncing skips starter clutter and loads your own notes cleanly.',
    recommendedBadge: 'Recommended',
    paths: {
      starter: {
        title: 'Interactive Starter Guide',
        description:
          'A short hands-on note with 3 ready-to-study flashcards and a quick UI tour.',
      },
      blank: {
        title: 'Start Blank',
        description:
          'Open a clean empty document and start writing immediately.',
      },
      import: {
        title: 'Import Notes or Decks',
        description:
          'Bring in Anki (.apkg, .csv, .tsv), Markdown (.md), or an openCard JSON backup.',
      },
      sync: {
        title: 'Sync From Another Device',
        description:
          'Connect a private GitHub repo or cloud folder file and pull your existing workspace.',
      },
    },
    importPanel: {
      title: 'Import into your fresh workspace',
      subtitle:
        'Pick a file below. Your notes and flashcards will load directly without adding starter clutter.',
      ankiButton: 'Import Anki (.apkg / .csv)',
      markdownButton: 'Import Markdown (.md)',
      jsonButton: 'Restore Backup (.json)',
      importing: 'Importing...',
      readyHint: 'Import at least one file to open your workspace.',
    },
    syncPanel: {
      title: 'Connect & pull from another device',
      subtitle:
        'Configure GitHub or a synced local folder below, then run Sync to pull your notes.',
      syncedStatus: (notes) =>
        `Synced — ${notes} ${notes === 1 ? 'note' : 'notes'} ready in this workspace.`,
      waitingHint: 'Complete a sync above to load your remote workspace.',
    },
    replayPanel: {
      title: 'Keep your existing workspace',
      description:
        'Re-running setup will never overwrite or delete your current notes and review history.',
      addStarterLabel: 'Add a fresh Starter Guide note',
      addStarterDesc:
        'Creates a practice guide alongside your existing documents.',
      startTourLabel: 'Launch the 4-stop UI spotlight tour',
      startTourDesc:
        'Highlight navigation, inline flashcards, Study, and Search.',
      toolsSectionLabel: 'Import or sync notes',
      startTourCta: 'Start Guided Tour',
    },
  },
  spotlight: {
    stepCounter: (step, total) => `${step} of ${total}`,
    skipTour: 'Skip tour',
    back: 'Back',
    next: 'Next',
    finishTour: 'Get Started',
    stops: {
      sidebar: {
        title: 'Your workspace & study modes',
        desktopBody:
          'Switch between Flashcards, Exam Mode, Daily Notes, and your folder tree from the sidebar.',
        mobileBody:
          'Tap the Menu button anytime to open Flashcards, Exam Mode, Daily Notes, and your documents.',
      },
      editor: {
        title: 'Outline & create cards inline',
        desktopBody:
          'Type :: for a card, <> for both ways, or {{c1::cloze}} to hide text. Press Tab to nest bullets.',
        mobileBody:
          'Write bullets naturally and use the bottom toolbar to insert :: flashcards, clozes, or indent.',
      },
      study: {
        title: 'Study with FSRS spaced repetition',
        desktopBody:
          'Click Study to review due cards from this note. Rate Forgot, Hard, Good, or Easy.',
        mobileBody:
          'Tap Study to launch a focused review session for this note with adaptive FSRS intervals.',
      },
      headerTools: {
        title: 'Search, Pomodoro, Sync & Settings',
        desktopBody:
          'Jump anywhere with Ctrl+K, run a Pomodoro timer, check Sync status, or customize themes.',
        mobileBody:
          'Search your workspace, start a Pomodoro timer, check Sync status, or tweak settings anytime.',
      },
    },
  },
  checklist: {
    title: 'Getting started',
    progressLabel: (done, total) => `${done}/${total}`,
    collapse: 'Collapse checklist',
    expand: 'Expand checklist',
    dismiss: 'Dismiss checklist',
    replayTour: 'Replay tour',
    allDoneTitle: "You're all set!",
    allDoneSubtitle: 'You have completed the core openCard study loop.',
    doneButton: 'Done',
    items: {
      create_card: {
        title: 'Create your first flashcard',
        desktopHint: 'Type Question :: Answer or {{c1::cloze}} in any bullet',
        mobileHint: 'Tap :: or Cloze in the bottom bar while editing',
        ctaLabel: 'Focus editor',
      },
      first_review: {
        title: 'Complete 1 flashcard review',
        desktopHint: 'Click Study and rate at least one card',
        mobileHint: 'Tap Study and rate at least one card',
        ctaLabel: 'Study',
      },
      create_note: {
        title: 'Create a note or folder',
        desktopHint: 'Organize a topic with a new document or folder',
        mobileHint: 'Create a new document for your own notes',
        ctaLabel: 'New note',
      },
      explore_power_tool: {
        title: 'Try Search, Exam Mode, or Sync',
        desktopHint: 'Press Ctrl+K to search or schedule an upcoming exam',
        mobileHint: 'Open Search or try Exam Mode & Pomodoro',
        ctaLabel: 'Search',
        secondaryCtaLabel: 'Exams',
      },
    },
  },
  replay: {
    sectionTitle: 'Onboarding & Guided Tour',
    sectionDescription:
      'Replay the UI spotlight tour or reopen the welcome setup without touching your existing notes.',
    replayTourBtn: 'Replay Guided Tour',
    replaySetupBtn: 'Re-run Welcome Setup',
    cmdReplayTour: 'Replay Guided Tour',
    cmdReplaySetup: 'Open Welcome Setup',
  },
  starterDoc: {
    title: 'Welcome to openCard',
    blankDocTitle: 'Untitled Note',
    bullets: {
      outlineParent:
        'Organize ideas in nested bullets — press Tab / Shift+Tab (or use the bottom bar on mobile) to indent',
      outlineChild:
        'Click any bullet dot to zoom in (hoist) and focus on just that branch',
      forwardCard: 'Spaced repetition algorithm used in openCard :: FSRS v5',
      clozeCard:
        'Wrap any phrase in {{c1::double curly braces}} to turn it into a cloze flashcard',
      bidiCard:
        'Front and back both tested <> Bidirectional flashcard syntax',
      tryYourOwn:
        'Try creating your own card below: `Question :: Answer` (then tap Study above!)',
    },
  },
}

const PL_COPY: OnboardingCopy = {
  wizard: {
    stepOf: (step, total) => `Krok ${step} z ${total}`,
    skipSetup: 'Pomiń',
    back: 'Wstecz',
    next: 'Dalej',
    getStartedCta: 'Rozpocznij',
    finishStarter: 'Rozpocznij z przewodnikiem',
    finishBlank: 'Otwórz pustą przestrzeń',
    openWorkspace: 'Otwórz przestrzeń',
    startTourCta: 'Dalej',
    replayBadge: 'Powtórka konfiguracji',
    step1Title: 'Witaj w openCard',
    step1Subtitle:
      'Twórz notatki konspektowe, zamieniaj punkty w fiszki FSRS i trzymaj wszystko lokalnie.',
    heroNoteFront: 'Powtórki rozłożone w czasie',
    heroNoteBack: 'FSRS v5',
    heroShowAnswer: 'Pokaż odpowiedź',
    heroCard1Syntax: 'Notatka :: Fiszka',
    heroCard2Syntax: 'Luka {{...}}',
    heroClozeBefore: 'Aktywne przypominanie wzmacnia ',
    heroClozeAnswer: 'pamięć długotrwałą',
    heroClozeAfter: '.',
    heroRatings: {
      forgot: { label: 'Zapomniane', interval: '1m' },
      hard: { label: 'Trudne', interval: '10m' },
      good: { label: 'Dobre', interval: '1d' },
      easy: { label: 'Łatwe', interval: '4d' },
    },
    languageLabel: 'Język',
    step2ThemeTitle: 'Wybierz swój wygląd',
    step2ThemeSubtitle:
      'Dopasuj tryb jasny lub ciemny oraz paletę wygodną do dłuższej nauki.',
    appearanceLabel: 'Tryb motywu',
    themeModes: {
      system: 'Systemowy',
      light: 'Jasny',
      dark: 'Ciemny',
    },
    themePresetsLabel: 'Paleta kolorów',
    step3ProfileTitle: 'Dostosuj profil',
    step3ProfileSubtitle:
      'Dodaj opcjonalne imię i ustaw realistyczny dzienny cel fiszek.',
    displayNameLabel: 'Nazwa wyświetlana (opcjonalnie)',
    displayNamePlaceholder: 'Student',
    accentLabel: 'Kolor profilu',
    dailyGoalLabel: 'Dzienny cel powtórek',
    cardsPerDay: 'fiszek / dzień',
    step4PaceTitle: 'Twój rytm pamięci',
    step4PaceSubtitle:
      'FSRS dopasowuje się do krzywej zapominania. Wybierz tempo — zmienisz je w każdej chwili.',
    fsrsPaceLabel: 'Tryb harmonogramu FSRS',
    fsrsPresets: {
      balanced: {
        label: 'Zbalansowany',
        description: 'Domyślny tryb z krokami nauki 1m, 10m',
        badge: '90%',
      },
      light: {
        label: 'Lekki',
        description: 'Mniej powtórek dziennie i dłuższe odstępy',
        badge: '85%',
      },
      high_recall: {
        label: 'Wysoka pamięć',
        description: 'Częstsze powtórki przed egzaminami',
        badge: '94%',
      },
      pure_fsrs: {
        label: 'Czysty FSRS',
        description: 'Bez krótkich kroków w ciągu jednego dnia',
        badge: 'FSRS',
      },
    },
    step5StartTitle: 'Jak chcesz zacząć?',
    step5StartSubtitle:
      'Wybierz punkt startowy. Import lub synchronizacja pominą przykładową notatkę i wczytają Twoje dane.',
    recommendedBadge: 'Polecane',
    paths: {
      starter: {
        title: 'Interaktywny przewodnik',
        description:
          'Krótka notatka startowa z 3 gotowymi fiszkami i szybkim oprowadzeniem po interfejsie.',
      },
      blank: {
        title: 'Pusta przestrzeń',
        description: 'Otwórz czysty dokument i zacznij pisać od razu.',
      },
      import: {
        title: 'Importuj notatki lub talie',
        description:
          'Wczytaj pliki Anki (.apkg, .csv, .tsv), Markdown (.md) lub kopię JSON openCard.',
      },
      sync: {
        title: 'Synchronizuj z innego urządzenia',
        description:
          'Połącz prywatne repozytorium GitHub lub plik w folderze chmury i pobierz swoje notatki.',
      },
    },
    importPanel: {
      title: 'Zaimportuj do nowej przestrzeni',
      subtitle:
        'Wybierz plik poniżej. Notatki i fiszki zostaną wczytane bez dodawania zbędnych przykładów.',
      ankiButton: 'Importuj Anki (.apkg / .csv)',
      markdownButton: 'Importuj Markdown (.md)',
      jsonButton: 'Przywróć kopię (.json)',
      importing: 'Importowanie...',
      readyHint: 'Zaimportuj co najmniej jeden plik, aby otworzyć przestrzeń.',
    },
    syncPanel: {
      title: 'Połącz i pobierz z innego urządzenia',
      subtitle:
        'Skonfiguruj GitHub lub lokalny folder chmury poniżej, a następnie uruchom synchronizację.',
      syncedStatus: (notes) =>
        `Zsynchronizowano — gotowe notatki: ${notes}.`,
      waitingHint: 'Uruchom synchronizację powyżej, aby pobrać swoje notatki.',
    },
    replayPanel: {
      title: 'Zachowaj obecną przestrzeń',
      description:
        'Ponowna konfiguracja nigdy nie nadpisze ani nie usunie Twoich notatek i historii powtórek.',
      addStarterLabel: 'Dodaj nowy dokument Przewodnika startowego',
      addStarterDesc:
        'Tworzy nową notatkę ćwiczebną obok obecnych dokumentów.',
      startTourLabel: 'Uruchom 4-etapowe oprowadzenie po interfejsie',
      startTourDesc:
        'Pokaż nawigację, fiszki w treści, naukę FSRS i wyszukiwanie.',
      toolsSectionLabel: 'Importuj lub zsynchronizuj notatki',
      startTourCta: 'Rozpocznij przewodnik',
    },
  },
  spotlight: {
    stepCounter: (step, total) => `${step} z ${total}`,
    skipTour: 'Pomiń przewodnik',
    back: 'Wstecz',
    next: 'Dalej',
    finishTour: 'Zaczynamy',
    stops: {
      sidebar: {
        title: 'Przestrzeń i tryby nauki',
        desktopBody:
          'Przełączaj między Fiszkami, Trybem egzaminu, Dzisiejszą notatką i drzewem dokumentów w panelu bocznym.',
        mobileBody:
          'Dotknij ikony menu w dowolnym momencie, aby otworzyć Fiszki, Tryb egzaminu, Dzisiejszą notatkę i dokumenty.',
      },
      editor: {
        title: 'Konspekt i fiszki w treści',
        desktopBody:
          'Wpisz :: dla fiszki, <> dla dwustronnej lub {{c1::lukę}} do zakrycia tekstu. Użyj Tab, aby zagnieżdżać punkty.',
        mobileBody:
          'Twórz punkty i używaj dolnego paska, aby szybko wstawić fiszkę ::, lukę lub wcięcie.',
      },
      study: {
        title: 'Nauka z algorytmem FSRS',
        desktopBody:
          'Kliknij Ucz się, aby powtórzyć fiszki z tej notatki. Oceniaj: Zapomniane, Trudne, Dobre lub Łatwe.',
        mobileBody:
          'Dotknij Ucz się, aby uruchomić sesję powtórek dla tej notatki z adaptacyjnymi odstępami FSRS.',
      },
      headerTools: {
        title: 'Szukaj, Pomodoro, Sync i Ustawienia',
        desktopBody:
          'Przeskakuj skrótem Ctrl+K, włącz minutnik Pomodoro, sprawdź stan synchronizacji lub zmień motyw.',
        mobileBody:
          'Przeszukuj notatki, uruchom minutnik Pomodoro, sprawdź synchronizację lub zmień ustawienia.',
      },
    },
  },
  checklist: {
    title: 'Pierwsze kroki',
    progressLabel: (done, total) => `${done}/${total}`,
    collapse: 'Zwiń listę',
    expand: 'Rozwiń listę',
    dismiss: 'Ukryj listę',
    replayTour: 'Powtórz przewodnik',
    allDoneTitle: 'Wszystko gotowe!',
    allDoneSubtitle: 'Podstawowy cykl nauki openCard opanowany.',
    doneButton: 'Gotowe',
    items: {
      create_card: {
        title: 'Utwórz pierwszą fiszkę',
        desktopHint: 'Wpisz Pytanie :: Odpowiedź lub {{c1::luka}} w punkcie',
        mobileHint: 'Dotknij :: lub Luka na dolnym pasku podczas edycji',
        ctaLabel: 'Przejdź do edytora',
      },
      first_review: {
        title: 'Ukończ 1 powtórkę fiszki',
        desktopHint: 'Kliknij Ucz się i oceń przynajmniej jedną fiszkę',
        mobileHint: 'Dotknij Ucz się i oceń przynajmniej jedną fiszkę',
        ctaLabel: 'Ucz się',
      },
      create_note: {
        title: 'Utwórz notatkę lub folder',
        desktopHint: 'Uporządkuj temat w nowym dokumencie lub folderze',
        mobileHint: 'Utwórz nowy dokument na własne notatki',
        ctaLabel: 'Nowa notatka',
      },
      explore_power_tool: {
        title: 'Wypróbuj Szukaj, Egzamin lub Sync',
        desktopHint: 'Naciśnij Ctrl+K lub zaplanuj nadchodzący egzamin',
        mobileHint: 'Otwórz Szukaj albo sprawdź Tryb egzaminu i Pomodoro',
        ctaLabel: 'Szukaj',
        secondaryCtaLabel: 'Egzaminy',
      },
    },
  },
  replay: {
    sectionTitle: 'Wprowadzenie i przewodnik',
    sectionDescription:
      'Powtórz oprowadzenie po interfejsie lub otwórz kreator powitalny bez naruszania obecnych notatek.',
    replayTourBtn: 'Powtórz przewodnik UI',
    replaySetupBtn: 'Uruchom kreator powitalny',
    cmdReplayTour: 'Powtórz przewodnik po aplikacji',
    cmdReplaySetup: 'Otwórz kreator powitalny',
  },
  starterDoc: {
    title: 'Witaj w openCard',
    blankDocTitle: 'Nowa notatka',
    bullets: {
      outlineParent:
        'Porządkuj myśli w zagnieżdżonych punktach — użyj Tab / Shift+Tab (lub dolnego paska na telefonie), aby zmienić wcięcie',
      outlineChild:
        'Kliknij kropkę dowolnego punktu, aby przybliżyć widok i skupić się na jednej gałęzi',
      forwardCard: 'Algorytm powtórek używany w openCard :: FSRS v5',
      clozeCard:
        'Otocz fragment tekstu {{c1::podwójnymi nawiasami klamrowymi}}, aby utworzyć fiszkę z luką',
      bidiCard:
        'Pytanie i odpowiedź testowane w obie strony <> Składnia fiszki dwustronnej',
      tryYourOwn:
        'Utwórz własną fiszkę poniżej: `Pytanie :: Odpowiedź` (a potem kliknij Ucz się powyżej!)',
    },
  },
}

const DE_COPY: OnboardingCopy = {
  wizard: {
    stepOf: (step, total) => `Schritt ${step} von ${total}`,
    skipSetup: 'Überspringen',
    back: 'Zurück',
    next: 'Weiter',
    getStartedCta: 'Los geht’s',
    finishStarter: 'Mit Anleitung starten',
    finishBlank: 'Leeren Bereich öffnen',
    openWorkspace: 'Arbeitsbereich öffnen',
    startTourCta: 'Weiter',
    replayBadge: 'Einrichtung wiederholen',
    step1Title: 'Willkommen bei openCard',
    step1Subtitle:
      'Strukturierte Notizen, sofortige FSRS-Lernkarten aus jedem Punkt und alles lokal gespeichert.',
    heroNoteFront: 'Spaced Repetition',
    heroNoteBack: 'FSRS v5',
    heroShowAnswer: 'Antwort zeigen',
    heroCard1Syntax: 'Notiz :: Karte',
    heroCard2Syntax: 'Lücke {{...}}',
    heroClozeBefore: 'Aktives Abrufen stärkt das ',
    heroClozeAnswer: 'Langzeitgedächtnis',
    heroClozeAfter: '.',
    heroRatings: {
      forgot: { label: 'Vergessen', interval: '1m' },
      hard: { label: 'Schwer', interval: '10m' },
      good: { label: 'Gut', interval: '1d' },
      easy: { label: 'Leicht', interval: '4d' },
    },
    languageLabel: 'Sprache',
    step2ThemeTitle: 'Wähle deinen Stil',
    step2ThemeSubtitle:
      'Entscheide dich für Hell oder Dunkel und eine angenehme Farbpalette für langes Lernen.',
    appearanceLabel: 'Design-Modus',
    themeModes: {
      system: 'System',
      light: 'Hell',
      dark: 'Dunkel',
    },
    themePresetsLabel: 'Farbpalette',
    step3ProfileTitle: 'Mach es zu deinem',
    step3ProfileSubtitle:
      'Füge optional deinen Namen hinzu und setze ein realistisches Tagesziel.',
    displayNameLabel: 'Anzeigename (optional)',
    displayNamePlaceholder: 'Student',
    accentLabel: 'Profilfarbe',
    dailyGoalLabel: 'Tägliches Lernziel',
    cardsPerDay: 'Karten / Tag',
    step4PaceTitle: 'Dein Erinnerungsrhythmus',
    step4PaceSubtitle:
      'FSRS passt sich deinem Gedächtnis an. Wähle, wie eng Wiederholungen geplant werden.',
    fsrsPaceLabel: 'FSRS-Zeitplan-Vorlage',
    fsrsPresets: {
      balanced: {
        label: 'Ausgewogen',
        description: 'Empfohlener Standard mit 1m, 10m Lernschritten',
        badge: '90%',
      },
      light: {
        label: 'Leicht',
        description: 'Weniger tägliche Karten und längere Intervalle',
        badge: '85%',
      },
      high_recall: {
        label: 'Hohe Merkquote',
        description: 'Kürzere Intervalle für Prüfungen',
        badge: '94%',
      },
      pure_fsrs: {
        label: 'Reines FSRS',
        description: 'Ohne kurzfristige Lernschritte am selben Tag',
        badge: 'FSRS',
      },
    },
    step5StartTitle: 'Wie möchtest du starten?',
    step5StartSubtitle:
      'Wähle deinen Einstieg. Import oder Sync lädt direkt deine eigenen Inhalte ohne Startnotiz.',
    recommendedBadge: 'Empfohlen',
    paths: {
      starter: {
        title: 'Interaktive Startanleitung',
        description:
          'Eine kompakte Einstiegsnotiz mit 3 fertigen Lernkarten und kurzer UI-Tour.',
      },
      blank: {
        title: 'Leer starten',
        description: 'Öffne ein leeres Dokument und schreibe sofort los.',
      },
      import: {
        title: 'Notizen oder Decks importieren',
        description:
          'Importiere Anki (.apkg, .csv, .tsv), Markdown (.md) oder ein openCard-JSON-Backup.',
      },
      sync: {
        title: 'Von anderem Gerät synchronisieren',
        description:
          'Verbinde ein privates GitHub-Repo oder eine Cloud-Ordner-Datei und lade deinen Stand.',
      },
    },
    importPanel: {
      title: 'In neuen Arbeitsbereich importieren',
      subtitle:
        'Wähle unten eine Datei aus. Deine Notizen und Karten werden direkt ohne Beispieldaten geladen.',
      ankiButton: 'Anki importieren (.apkg / .csv)',
      markdownButton: 'Markdown importieren (.md)',
      jsonButton: 'Backup wiederherstellen (.json)',
      importing: 'Importiere...',
      readyHint: 'Importiere mindestens eine Datei, um fortzufahren.',
    },
    syncPanel: {
      title: 'Verbinden & vom anderen Gerät laden',
      subtitle:
        'Richte unten GitHub oder einen lokalen Cloud-Ordner ein und starte dann die Synchronisierung.',
      syncedStatus: (notes) =>
        `Synchronisiert — ${notes} ${notes === 1 ? 'Notiz' : 'Notizen'} bereit.`,
      waitingHint: 'Führe oben eine Synchronisierung aus, um deine Notizen zu laden.',
    },
    replayPanel: {
      title: 'Bestehenden Arbeitsbereich behalten',
      description:
        'Die erneute Einrichtung überschreibt oder löscht niemals vorhandene Notizen oder Lernstände.',
      addStarterLabel: 'Neue Startanleitung hinzufügen',
      addStarterDesc:
        'Legt eine frische Übungsnotiz neben deinen Dokumenten an.',
      startTourLabel: '4-schrittige UI-Tour anschließend starten',
      startTourDesc:
        'Zeigt Navigation, Karten-Syntax, Lernen und Suche.',
      toolsSectionLabel: 'Notizen importieren oder synchronisieren',
      startTourCta: 'Tour starten',
    },
  },
  spotlight: {
    stepCounter: (step, total) => `${step} von ${total}`,
    skipTour: 'Tour überspringen',
    back: 'Zurück',
    next: 'Weiter',
    finishTour: 'Los geht’s',
    stops: {
      sidebar: {
        title: 'Arbeitsbereich & Lernmodi',
        desktopBody:
          'Wechsle in der Seitenleiste zwischen Lernkarten, Prüfungsmodus, heutiger Notiz und Ordnern.',
        mobileBody:
          'Tippe jederzeit auf das Menü-Symbol für Lernkarten, Prüfungsmodus, heutige Notiz und Dokumente.',
      },
      editor: {
        title: 'Gliedern & Karten direkt erstellen',
        desktopBody:
          'Tippe :: für eine Karte, <> für beidseitig oder {{c1::Lücke}}. Mit Tab rückst du Punkte ein.',
        mobileBody:
          'Schreibe Punkte und nutze die untere Leiste für :: Karten, Lückentexte oder Einrückungen.',
      },
      study: {
        title: 'Mit FSRS-Spaced-Repetition lernen',
        desktopBody:
          'Klicke auf Lernen, um fällige Karten dieser Notiz mit Vergessen, Schwer, Gut oder Leicht zu üben.',
        mobileBody:
          'Tippe auf Lernen, um fällige Karten dieser Notiz mit adaptiven FSRS-Intervallen zu üben.',
      },
      headerTools: {
        title: 'Suche, Pomodoro, Sync & Einstellungen',
        desktopBody:
          'Springe mit Strg+K überallhin, starte einen Pomodoro-Timer, prüfe Sync oder passe Themes an.',
        mobileBody:
          'Durchsuche Notizen, starte Pomodoro, prüfe den Sync-Status oder öffne die Einstellungen.',
      },
    },
  },
  checklist: {
    title: 'Erste Schritte',
    progressLabel: (done, total) => `${done}/${total}`,
    collapse: 'Checkliste einklappen',
    expand: 'Checkliste ausklappen',
    dismiss: 'Checkliste schließen',
    replayTour: 'Tour wiederholen',
    allDoneTitle: 'Alles erledigt!',
    allDoneSubtitle: 'Du kennst jetzt den zentralen openCard-Lernfluss.',
    doneButton: 'Fertig',
    items: {
      create_card: {
        title: 'Erste Lernkarte erstellen',
        desktopHint: 'Tippe Frage :: Antwort oder {{c1::Lücke}} in einen Punkt',
        mobileHint: 'Tippe beim Bearbeiten unten auf :: oder Lücke',
        ctaLabel: 'Zum Editor',
      },
      first_review: {
        title: '1 Karte wiederholen',
        desktopHint: 'Klicke auf Lernen und bewerte mindestens eine Karte',
        mobileHint: 'Tippe auf Lernen und bewerte mindestens eine Karte',
        ctaLabel: 'Lernen',
      },
      create_note: {
        title: 'Notiz oder Ordner anlegen',
        desktopHint: 'Strukturiere ein Thema mit einer neuen Notiz oder einem Ordner',
        mobileHint: 'Erstelle eine neue Notiz für eigene Inhalte',
        ctaLabel: 'Neue Notiz',
      },
      explore_power_tool: {
        title: 'Suche, Prüfung oder Sync testen',
        desktopHint: 'Drücke Strg+K oder plane einen Prüfungstermin',
        mobileHint: 'Öffne die Suche oder teste Prüfungsmodus & Pomodoro',
        ctaLabel: 'Suche',
        secondaryCtaLabel: 'Prüfungen',
      },
    },
  },
  replay: {
    sectionTitle: 'Einführung & Geführte Tour',
    sectionDescription:
      'Wiederhole die UI-Tour oder öffne die Willkommenseinrichtung ohne bestehende Notizen zu verändern.',
    replayTourBtn: 'Geführte Tour wiederholen',
    replaySetupBtn: 'Einrichtung neu öffnen',
    cmdReplayTour: 'Geführte Tour wiederholen',
    cmdReplaySetup: 'Willkommenseinrichtung öffnen',
  },
  starterDoc: {
    title: 'Willkommen bei openCard',
    blankDocTitle: 'Unbenannte Notiz',
    bullets: {
      outlineParent:
        'Strukturiere Gedanken in verschachtelten Punkten — nutze Tab / Umschalt+Tab (oder die untere Leiste mobil)',
      outlineChild:
        'Klicke auf einen Punkt, um in diesen Zweig hineinzuzoomen',
      forwardCard: 'Spaced-Repetition-Algorithmus in openCard :: FSRS v5',
      clozeCard:
        'Umschließe Text mit {{c1::doppelten geschweiften Klammern}} für eine Lückentext-Karte',
      bidiCard:
        'Vorder- und Rückseite werden beide abgefragt <> Beidseitige Lernkarte',
      tryYourOwn:
        'Erstelle unten deine eigene Karte: `Frage :: Antwort` (und klicke oben auf Lernen!)',
    },
  },
}

const ES_COPY: OnboardingCopy = {
  wizard: {
    stepOf: (step, total) => `Paso ${step} de ${total}`,
    skipSetup: 'Omitir',
    back: 'Atrás',
    next: 'Continuar',
    getStartedCta: 'Empezar',
    finishStarter: 'Empezar con la guía',
    finishBlank: 'Abrir espacio vacío',
    openWorkspace: 'Abrir espacio',
    startTourCta: 'Continuar',
    replayBadge: 'Repetir configuración',
    step1Title: 'Bienvenido a openCard',
    step1Subtitle:
      'Escribe notas estructuradas, convierte cualquier viñeta en tarjeta FSRS y mantén tus datos locales.',
    heroNoteFront: 'Repetición espaciada',
    heroNoteBack: 'FSRS v5',
    heroShowAnswer: 'Mostrar respuesta',
    heroCard1Syntax: 'Nota :: Tarjeta',
    heroCard2Syntax: 'Hueco {{...}}',
    heroClozeBefore: 'El recuerdo activo fortalece la ',
    heroClozeAnswer: 'memoria a largo plazo',
    heroClozeAfter: '.',
    heroRatings: {
      forgot: { label: 'Olvidé', interval: '1m' },
      hard: { label: 'Difícil', interval: '10m' },
      good: { label: 'Bien', interval: '1d' },
      easy: { label: 'Fácil', interval: '4d' },
    },
    languageLabel: 'Idioma',
    step2ThemeTitle: 'Elige tu estilo',
    step2ThemeSubtitle:
      'Escoge modo claro u oscuro y una paleta cómoda para tus sesiones de estudio.',
    appearanceLabel: 'Modo de tema',
    themeModes: {
      system: 'Sistema',
      light: 'Claro',
      dark: 'Oscuro',
    },
    themePresetsLabel: 'Paleta de tema',
    step3ProfileTitle: 'Hazlo tuyo',
    step3ProfileSubtitle:
      'Añade un nombre opcional y define una meta diaria realista de tarjetas.',
    displayNameLabel: 'Nombre visible (opcional)',
    displayNamePlaceholder: 'Estudiante',
    accentLabel: 'Color de perfil',
    dailyGoalLabel: 'Meta diaria de repaso',
    cardsPerDay: 'tarjetas / día',
    step4PaceTitle: 'Tu ritmo de memoria',
    step4PaceSubtitle:
      'FSRS se adapta a tu curva de olvido. Elige cómo programar tus repasos — editable siempre.',
    fsrsPaceLabel: 'Ajuste predefinido FSRS',
    fsrsPresets: {
      balanced: {
        label: 'Equilibrado',
        description: 'Valor recomendado con pasos iniciales de 1m y 10m',
        badge: '90%',
      },
      light: {
        label: 'Ligero',
        description: 'Menos repasos diarios e intervalos más largos',
        badge: '85%',
      },
      high_recall: {
        label: 'Alta retención',
        description: 'Intervalos más cortos para exámenes exigentes',
        badge: '94%',
      },
      pure_fsrs: {
        label: 'FSRS puro',
        description: 'Sin pasos de aprendizaje dentro del mismo día',
        badge: 'FSRS',
      },
    },
    step5StartTitle: '¿Cómo quieres empezar?',
    step5StartSubtitle:
      'Elige tu punto de partida. Importar o sincronizar carga tus datos directamente sin notas de ejemplo.',
    recommendedBadge: 'Recomendado',
    paths: {
      starter: {
        title: 'Guía interactiva',
        description:
          'Una nota breve con 3 tarjetas listas para repasar y un recorrido rápido por la interfaz.',
      },
      blank: {
        title: 'Empezar en blanco',
        description: 'Abre un documento vacío y empieza a escribir al instante.',
      },
      import: {
        title: 'Importar notas o mazos',
        description:
          'Trae mazos de Anki (.apkg, .csv, .tsv), archivos Markdown (.md) o copias JSON de openCard.',
      },
      sync: {
        title: 'Sincronizar desde otro dispositivo',
        description:
          'Conecta un repositorio privado de GitHub o una carpeta en la nube y descarga tu espacio.',
      },
    },
    importPanel: {
      title: 'Importar a tu nuevo espacio',
      subtitle:
        'Elige un archivo abajo. Tus notas y tarjetas se cargarán sin añadir contenido inicial extra.',
      ankiButton: 'Importar Anki (.apkg / .csv)',
      markdownButton: 'Importar Markdown (.md)',
      jsonButton: 'Restaurar copia (.json)',
      importing: 'Importando...',
      readyHint: 'Importa al menos un archivo para abrir tu espacio.',
    },
    syncPanel: {
      title: 'Conectar y descargar desde otro dispositivo',
      subtitle:
        'Configura GitHub o una carpeta local sincronizada abajo y pulsa sincronizar.',
      syncedStatus: (notes) =>
        `Sincronizado — ${notes} ${notes === 1 ? 'nota lista' : 'notas listas'}.`,
      waitingHint: 'Completa una sincronización arriba para cargar tus notas.',
    },
    replayPanel: {
      title: 'Mantener tu espacio actual',
      description:
        'Volver a abrir la configuración nunca sobrescribirá ni borrará tus notas o repasos.',
      addStarterLabel: 'Añadir una Guía inicial nueva',
      addStarterDesc:
        'Crea una nota de práctica junto a tus documentos actuales.',
      startTourLabel: 'Iniciar el recorrido de 4 pasos por la interfaz',
      startTourDesc:
        'Muestra navegación, tarjetas en línea, Estudiar y Búsqueda.',
      toolsSectionLabel: 'Importar o sincronizar notas',
      startTourCta: 'Iniciar recorrido',
    },
  },
  spotlight: {
    stepCounter: (step, total) => `${step} de ${total}`,
    skipTour: 'Omitir recorrido',
    back: 'Atrás',
    next: 'Siguiente',
    finishTour: 'Empezar',
    stops: {
      sidebar: {
        title: 'Espacio y modos de estudio',
        desktopBody:
          'Cambia entre Tarjetas, Modo examen, Nota de hoy y tus carpetas desde la barra lateral.',
        mobileBody:
          'Toca el botón Menú en cualquier momento para abrir Tarjetas, Modo examen, Nota de hoy y tus notas.',
      },
      editor: {
        title: 'Esquema y tarjetas en línea',
        desktopBody:
          'Escribe :: para una tarjeta, <> para ambos sentidos o {{c1::hueco}}. Pulsa Tab para anidar viñetas.',
        mobileBody:
          'Escribe viñetas y usa la barra inferior para insertar tarjetas ::, huecos o sangrías.',
      },
      study: {
        title: 'Repasa con repetición espaciada FSRS',
        desktopBody:
          'Haz clic en Estudiar para repasar las tarjetas pendientes de esta nota con Olvidé, Difícil, Bien o Fácil.',
        mobileBody:
          'Toca Estudiar para iniciar una sesión de repaso para esta nota con intervalos adaptativos FSRS.',
      },
      headerTools: {
        title: 'Búsqueda, Pomodoro, Sync y Ajustes',
        desktopBody:
          'Salta rápido con Ctrl+K, inicia un Pomodoro, revisa el estado de Sync o cambia el tema.',
        mobileBody:
          'Busca en tus notas, inicia un Pomodoro, comprueba la sincronización o abre Ajustes.',
      },
    },
  },
  checklist: {
    title: 'Primeros pasos',
    progressLabel: (done, total) => `${done}/${total}`,
    collapse: 'Contraer lista',
    expand: 'Expandir lista',
    dismiss: 'Cerrar lista',
    replayTour: 'Repetir recorrido',
    allDoneTitle: '¡Todo listo!',
    allDoneSubtitle: 'Has completado el flujo principal de estudio en openCard.',
    doneButton: 'Listo',
    items: {
      create_card: {
        title: 'Crea tu primera tarjeta',
        desktopHint: 'Escribe Pregunta :: Respuesta o {{c1::hueco}} en una viñeta',
        mobileHint: 'Toca :: o Hueco en la barra inferior al editar',
        ctaLabel: 'Ir al editor',
      },
      first_review: {
        title: 'Completa 1 repaso',
        desktopHint: 'Haz clic en Estudiar y califica al menos una tarjeta',
        mobileHint: 'Toca Estudiar y califica al menos una tarjeta',
        ctaLabel: 'Estudiar',
      },
      create_note: {
        title: 'Crea una nota o carpeta',
        desktopHint: 'Organiza un tema con un documento o carpeta nueva',
        mobileHint: 'Crea un nuevo documento para tus propias notas',
        ctaLabel: 'Nueva nota',
      },
      explore_power_tool: {
        title: 'Prueba Buscar, Examen o Sync',
        desktopHint: 'Pulsa Ctrl+K para buscar o programa un examen',
        mobileHint: 'Abre Buscar o prueba Modo examen y Pomodoro',
        ctaLabel: 'Buscar',
        secondaryCtaLabel: 'Exámenes',
      },
    },
  },
  replay: {
    sectionTitle: 'Bienvenida y recorrido guiado',
    sectionDescription:
      'Repite el recorrido por la interfaz o abre la configuración inicial sin alterar tus notas.',
    replayTourBtn: 'Repetir recorrido guiado',
    replaySetupBtn: 'Reabrir configuración inicial',
    cmdReplayTour: 'Repetir recorrido guiado',
    cmdReplaySetup: 'Abrir configuración inicial',
  },
  starterDoc: {
    title: 'Bienvenido a openCard',
    blankDocTitle: 'Nota sin título',
    bullets: {
      outlineParent:
        'Organiza ideas en viñetas anidadas — pulsa Tab / Shift+Tab (o usa la barra inferior en móvil)',
      outlineChild:
        'Haz clic en el punto de cualquier viñeta para hacer zoom y centrarte en esa rama',
      forwardCard: 'Algoritmo de repetición espaciada en openCard :: FSRS v5',
      clozeCard:
        'Envuelve cualquier frase entre {{c1::llaves dobles}} para crear un hueco',
      bidiCard:
        'Pregunta y respuesta evaluadas en ambos sentidos <> Tarjeta bidireccional',
      tryYourOwn:
        'Crea tu propia tarjeta abajo: `Pregunta :: Respuesta` (y luego toca Estudiar arriba)',
    },
  },
}

const FR_COPY: OnboardingCopy = {
  wizard: {
    stepOf: (step, total) => `Étape ${step} sur ${total}`,
    skipSetup: 'Passer',
    back: 'Retour',
    next: 'Continuer',
    getStartedCta: 'Commencer',
    finishStarter: 'Démarrer avec le guide',
    finishBlank: 'Ouvrir un espace vide',
    openWorkspace: 'Ouvrir l’espace',
    startTourCta: 'Continuer',
    replayBadge: 'Revoir la configuration',
    step1Title: 'Bienvenue dans openCard',
    step1Subtitle:
      'Prenez des notes structurées, transformez toute puce en carte FSRS et gardez tout en local.',
    heroNoteFront: 'Répétition espacée',
    heroNoteBack: 'FSRS v5',
    heroShowAnswer: 'Voir la réponse',
    heroCard1Syntax: 'Note :: Carte',
    heroCard2Syntax: 'Trou {{...}}',
    heroClozeBefore: 'Le rappel actif renforce la ',
    heroClozeAnswer: 'mémoire à long terme',
    heroClozeAfter: '.',
    heroRatings: {
      forgot: { label: 'Oublié', interval: '1m' },
      hard: { label: 'Difficile', interval: '10m' },
      good: { label: 'Bien', interval: '1j' },
      easy: { label: 'Facile', interval: '4j' },
    },
    languageLabel: 'Langue',
    step2ThemeTitle: 'Choisissez votre style',
    step2ThemeSubtitle:
      'Sélectionnez le mode clair ou sombre et une palette confortable pour vos révisions.',
    appearanceLabel: 'Mode d’apparence',
    themeModes: {
      system: 'Système',
      light: 'Clair',
      dark: 'Sombre',
    },
    themePresetsLabel: 'Palette du thème',
    step3ProfileTitle: 'À votre image',
    step3ProfileSubtitle:
      'Ajoutez un nom optionnel et fixez un objectif quotidien réaliste.',
    displayNameLabel: 'Nom affiché (optionnel)',
    displayNamePlaceholder: 'Étudiant',
    accentLabel: 'Couleur du profil',
    dailyGoalLabel: 'Objectif quotidien',
    cardsPerDay: 'cartes / jour',
    step4PaceTitle: 'Votre rythme de mémoire',
    step4PaceSubtitle:
      'FSRS s’adapte à votre courbe d’oubli. Réglez la fréquence des révisions à tout moment.',
    fsrsPaceLabel: 'Préréglage FSRS',
    fsrsPresets: {
      balanced: {
        label: 'Équilibré',
        description: 'Réglage recommandé avec étapes de 1m et 10m',
        badge: '90%',
      },
      light: {
        label: 'Léger',
        description: 'Moins de révisions par jour et intervalles plus longs',
        badge: '85%',
      },
      high_recall: {
        label: 'Mémorisation élevée',
        description: 'Intervalles plus courts pour les examens',
        badge: '94%',
      },
      pure_fsrs: {
        label: 'FSRS pur',
        description: 'Sans étapes d’apprentissage intra-journalières',
        badge: 'FSRS',
      },
    },
    step5StartTitle: 'Comment voulez-vous commencer ?',
    step5StartSubtitle:
      'Choisissez votre point de départ. Importer ou synchroniser charge vos propres notes sans encombrement.',
    recommendedBadge: 'Recommandé',
    paths: {
      starter: {
        title: 'Guide interactif',
        description:
          'Une note courte avec 3 cartes prêtes à réviser et une visite rapide de l’interface.',
      },
      blank: {
        title: 'Partir de zéro',
        description: 'Ouvrez un document vierge et commencez à écrire aussitôt.',
      },
      import: {
        title: 'Importer des notes ou paquets',
        description:
          'Importez Anki (.apkg, .csv, .tsv), Markdown (.md) ou une sauvegarde JSON openCard.',
      },
      sync: {
        title: 'Synchroniser depuis un autre appareil',
        description:
          'Connectez un dépôt GitHub privé ou un dossier cloud pour récupérer votre espace.',
      },
    },
    importPanel: {
      title: 'Importer dans votre nouvel espace',
      subtitle:
        'Choisissez un fichier ci-dessous. Vos notes et cartes seront chargées sans contenu de démo.',
      ankiButton: 'Importer Anki (.apkg / .csv)',
      markdownButton: 'Importer Markdown (.md)',
      jsonButton: 'Restaurer sauvegarde (.json)',
      importing: 'Importation...',
      readyHint: 'Importez au moins un fichier pour ouvrir votre espace.',
    },
    syncPanel: {
      title: 'Connecter et récupérer depuis un autre appareil',
      subtitle:
        'Configurez GitHub ou un dossier cloud ci-dessous, puis lancez la synchronisation.',
      syncedStatus: (notes) =>
        `Synchronisé — ${notes} ${notes === 1 ? 'note prête' : 'notes prêtes'}.`,
      waitingHint: 'Effectuez une synchronisation ci-dessus pour charger vos notes.',
    },
    replayPanel: {
      title: 'Conserver votre espace actuel',
      description:
        'Relancer la configuration n’écrasera ni ne supprimera jamais vos notes et révisions.',
      addStarterLabel: 'Ajouter un nouveau Guide de démarrage',
      addStarterDesc:
        'Crée une note d’essai à côté de vos documents existants.',
      startTourLabel: 'Lancer la visite guidée en 4 étapes',
      startTourDesc:
        'Présente la navigation, les cartes en ligne, Étudier et Recherche.',
      toolsSectionLabel: 'Importer ou synchroniser des notes',
      startTourCta: 'Lancer la visite',
    },
  },
  spotlight: {
    stepCounter: (step, total) => `${step} sur ${total}`,
    skipTour: 'Passer la visite',
    back: 'Retour',
    next: 'Suivant',
    finishTour: 'Commencer',
    stops: {
      sidebar: {
        title: 'Espace et modes d’étude',
        desktopBody:
          'Passez des Cartes au Mode examen, à la Note du jour et à vos dossiers depuis la barre latérale.',
        mobileBody:
          'Appuyez sur le bouton Menu pour accéder aux Cartes, au Mode examen, à la Note du jour et aux notes.',
      },
      editor: {
        title: 'Structurer et créer des cartes',
        desktopBody:
          'Tapez :: pour une carte, <> pour recto-verso ou {{c1::trou}}. Tab permet d’indenter les puces.',
        mobileBody:
          'Rédigez vos puces et utilisez la barre du bas pour insérer ::, un texte à trou ou un retrait.',
      },
      study: {
        title: 'Réviser avec la répétition espacée FSRS',
        desktopBody:
          'Cliquez sur Étudier pour réviser les cartes dues de cette note avec Oublié, Difficile, Bien ou Facile.',
        mobileBody:
          'Appuyez sur Étudier pour lancer une session de révision FSRS pour cette note.',
      },
      headerTools: {
        title: 'Recherche, Pomodoro, Sync et Paramètres',
        desktopBody:
          'Naviguez avec Ctrl+K, lancez un Pomodoro, vérifiez la synchronisation ou personnalisez le thème.',
        mobileBody:
          'Recherchez vos notes, lancez un Pomodoro, vérifiez la synchronisation ou ouvrez les paramètres.',
      },
    },
  },
  checklist: {
    title: 'Premiers pas',
    progressLabel: (done, total) => `${done}/${total}`,
    collapse: 'Réduire la liste',
    expand: 'Développer la liste',
    dismiss: 'Fermer la liste',
    replayTour: 'Revoir la visite',
    allDoneTitle: 'Tout est prêt !',
    allDoneSubtitle: 'Vous maîtrisez la boucle d’étude essentielle d’openCard.',
    doneButton: 'Terminé',
    items: {
      create_card: {
        title: 'Créer votre première carte',
        desktopHint: 'Tapez Question :: Réponse ou {{c1::trou}} dans une puce',
        mobileHint: 'Touchez :: ou Cloze dans la barre du bas en éditant',
        ctaLabel: 'Aller à l’éditeur',
      },
      first_review: {
        title: 'Terminer 1 révision',
        desktopHint: 'Cliquez sur Étudier et évaluez au moins une carte',
        mobileHint: 'Touchez Étudier et évaluez au moins une carte',
        ctaLabel: 'Étudier',
      },
      create_note: {
        title: 'Créer une note ou un dossier',
        desktopHint: 'Organisez un sujet dans un nouveau document ou dossier',
        mobileHint: 'Créez un nouveau document pour vos propres notes',
        ctaLabel: 'Nouvelle note',
      },
      explore_power_tool: {
        title: 'Essayer Recherche, Examen ou Sync',
        desktopHint: 'Appuyez sur Ctrl+K ou planifiez un examen à venir',
        mobileHint: 'Ouvrez la Recherche ou essayez Examen & Pomodoro',
        ctaLabel: 'Rechercher',
        secondaryCtaLabel: 'Examens',
      },
    },
  },
  replay: {
    sectionTitle: 'Accueil et visite guidée',
    sectionDescription:
      'Relancez la visite de l’interface ou l’assistant d’accueil sans modifier vos notes existantes.',
    replayTourBtn: 'Revoir la visite guidée',
    replaySetupBtn: 'Relancer l’accueil',
    cmdReplayTour: 'Revoir la visite guidée',
    cmdReplaySetup: 'Ouvrir l’assistant d’accueil',
  },
  starterDoc: {
    title: 'Bienvenue dans openCard',
    blankDocTitle: 'Note sans titre',
    bullets: {
      outlineParent:
        'Organisez vos idées en puces imbriquées — utilisez Tab / Maj+Tab (ou la barre du bas sur mobile)',
      outlineChild:
        'Cliquez sur le point d’une puce pour zoomer et vous concentrer sur cette branche',
      forwardCard: 'Algorithme de répétition espacée d’openCard :: FSRS v5',
      clozeCard:
        'Entourez un mot de {{c1::doubles accolades}} pour créer une carte à trou',
      bidiCard:
        'Question et réponse testées dans les deux sens <> Carte bidirectionnelle',
      tryYourOwn:
        'Créez votre propre carte ci-dessous : `Question :: Réponse` (puis touchez Étudier ci-dessus !)',
    },
  },
}

const ONBOARDING_COPIES: Record<SupportedLocale, OnboardingCopy> = {
  en: EN_COPY,
  pl: PL_COPY,
  de: DE_COPY,
  es: ES_COPY,
  fr: FR_COPY,
}

export function getOnboardingCopy(locale: SupportedLocale): OnboardingCopy {
  return ONBOARDING_COPIES[locale] ?? EN_COPY
}
