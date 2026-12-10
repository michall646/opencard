import { useMemo, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import {
  SettingRow,
  SettingsGroup,
  SettingsSelect,
  SettingsStepper,
} from '@/components/settings/SettingsPrimitives'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import {
  BULLET_DOTS_OPTIONS,
  DEFAULT_SETTINGS,
  INSERT_TOOLBAR_OPTIONS,
  OUTLINER_INDENT_VARS,
  type AppSettings,
  type BulletDotsMode,
  type EditorDensity,
  type InsertToolbarMode,
  type OutlinerIndent,
} from '@/lib/settingsStore'
import {
  FONT_OPTIONS,
  fontIdToLegacyEditorFont,
  getFontOptionsForCategory,
  resolveFontStack,
  type FontCategory,
} from '@/lib/theme/fonts'

export interface EditorSettingsTabProps {
  appearance: AppSettings['appearance']
  onChangeAppearance: (next: AppSettings['appearance']) => void
  highlightedSettingId?: string | null
}

function FontSelectorRow({
  label,
  description,
  category,
  value,
  allowOnlineFonts,
  onChange,
  id,
}: {
  label: string
  description: string
  category: FontCategory
  value: string
  allowOnlineFonts: boolean
  onChange: (next: string) => void
  id: string
}) {
  const options = useMemo(() => getFontOptionsForCategory(category), [category])
  const isPreset = options.some((o) => o.id === value)
  const [customMode, setCustomMode] = useState(!isPreset)
  const selectedPreset = FONT_OPTIONS.find((o) => o.id === value)

  return (
    <SettingRow
      label={label}
      htmlFor={id}
      description={
        selectedPreset?.online && !allowOnlineFonts
          ? 'Online Google Fonts are off — using local fallback until enabled.'
          : (selectedPreset?.description ?? description)
      }
      badge={
        selectedPreset?.online && !allowOnlineFonts ? (
          <span className="rounded bg-warning/15 px-1.5 py-0.5 text-[10px] font-medium text-warning">
            Fallback active
          </span>
        ) : undefined
      }
    >
      <div className="space-y-1.5 w-full sm:w-52">
        <SettingsSelect
          id={id}
          aria-label={label}
          wrapperClassName="sm:w-52 sm:min-w-0"
          value={customMode ? '__custom__' : isPreset ? value : '__custom__'}
          onChange={(e) => {
            const val = e.target.value
            if (val === '__custom__') {
              setCustomMode(true)
            } else {
              setCustomMode(false)
              onChange(val)
            }
          }}
        >
          <optgroup label="Local / System (Offline-safe)">
            {options
              .filter((o) => !o.online)
              .map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
          </optgroup>
          <optgroup label="Google Fonts (Opt-in)">
            {options
              .filter((o) => o.online)
              .map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label} (Google)
                </option>
              ))}
          </optgroup>
          <option value="__custom__">Custom CSS font-family...</option>
        </SettingsSelect>

        {(customMode || !isPreset) && (
          <input
            type="text"
            aria-label={`${label} custom CSS family`}
            placeholder='e.g. "Berkeley Mono", monospace'
            value={isPreset ? '' : value}
            onChange={(e) => onChange(e.target.value)}
            className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 min-h-9 sm:min-h-8 text-xs font-mono outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        )}
      </div>
    </SettingRow>
  )
}

const DENSITY_DEFAULTS: Record<
  EditorDensity,
  { fontSize: number; lineHeight: number }
> = {
  compact: { fontSize: 14, lineHeight: 1.55 },
  comfortable: { fontSize: 15, lineHeight: 1.65 },
  large: { fontSize: 17, lineHeight: 1.7 },
}

export function EditorSettingsTab({
  appearance,
  onChangeAppearance,
  highlightedSettingId,
}: EditorSettingsTabProps) {
  const densityDefaults = DENSITY_DEFAULTS[appearance.density]
  const effectiveFontSize =
    appearance.baseFontSizePx ?? densityDefaults.fontSize
  const effectiveLineHeight =
    appearance.lineHeight ?? densityDefaults.lineHeight
  const editorFontStack = resolveFontStack(
    appearance.editorFont,
    'editor',
    appearance.allowOnlineFonts,
  )
  const monoFontStack = resolveFontStack(
    appearance.monoFont,
    'mono',
    appearance.allowOnlineFonts,
  )

  function handleResetEditorDefaults() {
    const def = DEFAULT_SETTINGS.appearance
    onChangeAppearance({
      ...appearance,
      font: def.font,
      uiFont: def.uiFont,
      editorFont: def.editorFont,
      monoFont: def.monoFont,
      allowOnlineFonts: def.allowOnlineFonts,
      baseFontSizePx: def.baseFontSizePx,
      lineHeight: def.lineHeight,
      editorMaxWidthPx: def.editorMaxWidthPx,
      density: def.density,
      indentWidth: def.indentWidth,
      bulletDots: def.bulletDots,
      insertToolbarMode: def.insertToolbarMode,
    })
  }

  return (
    <div className="space-y-6">
      {/* Live Reading Sample */}
      <div className="rounded-lg border bg-card/45 px-4 py-3 space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
          <span className="font-medium text-foreground/80">Reading Sample</span>
          <span className="font-mono tabular-nums">
            {effectiveFontSize}px · {effectiveLineHeight.toFixed(2)} ·{' '}
            {appearance.editorMaxWidthPx === 0
              ? 'Full width'
              : `${appearance.editorMaxWidthPx}px`}
          </span>
        </div>
        <div
          className="text-foreground/90 pt-0.5"
          style={{
            fontFamily: editorFontStack,
            fontSize: `${effectiveFontSize}px`,
            lineHeight: effectiveLineHeight,
          }}
        >
          <div className="flex items-baseline gap-2">
            {appearance.bulletDots === 'always' && (
              <span className="size-1.5 rounded-full bg-muted-foreground/70 shrink-0 translate-y-[-2px]" />
            )}
            <span>
              Active recall strengthens{' '}
              <span className="rounded px-1 py-0.5 text-[0.9em] bg-primary/12 text-primary font-medium">
                long-term retention
              </span>{' '}
              with{' '}
              <code
                className="rounded bg-muted px-1 py-0.5 text-[0.85em]"
                style={{ fontFamily: monoFontStack }}
              >
                FSRS-6
              </code>
              .
            </span>
          </div>
        </div>
      </div>

      {/* Typography */}
      <SettingsGroup title="Typography">
        <SettingRow
          settingId="allow-online-fonts"
          highlighted={highlightedSettingId === 'allow-online-fonts'}
          label="Allow online Google Fonts"
          htmlFor="editor-online-fonts"
          inlineControl
          description="Off by default for zero external requests. Enable to load selected Google Fonts when online."
        >
          <Switch
            id="editor-online-fonts"
            aria-label="Allow online Google Fonts"
            checked={appearance.allowOnlineFonts}
            onCheckedChange={(checked) =>
              onChangeAppearance({ ...appearance, allowOnlineFonts: checked })
            }
          />
        </SettingRow>

        <div
          data-setting-id="fonts"
          className={
            highlightedSettingId === 'fonts'
              ? 'divide-y divide-border/70 bg-primary/8 ring-2 ring-inset ring-primary/50'
              : 'divide-y divide-border/70'
          }
        >
          <FontSelectorRow
            id="editor-ui-font"
            label="UI Font"
            description="Menus, buttons, and sidebar labels"
            category="ui"
            value={appearance.uiFont}
            allowOnlineFonts={appearance.allowOnlineFonts}
            onChange={(uiFont) =>
              onChangeAppearance({ ...appearance, uiFont })
            }
          />
          <FontSelectorRow
            id="editor-note-font"
            label="Editor Font"
            description="Document prose and flashcards"
            category="editor"
            value={appearance.editorFont}
            allowOnlineFonts={appearance.allowOnlineFonts}
            onChange={(editorFont) =>
              onChangeAppearance({
                ...appearance,
                editorFont,
                font: fontIdToLegacyEditorFont(editorFont),
              })
            }
          />
          <FontSelectorRow
            id="editor-mono-font"
            label="Monospace Font"
            description="Code blocks, inline code, and formulas"
            category="mono"
            value={appearance.monoFont}
            allowOnlineFonts={appearance.allowOnlineFonts}
            onChange={(monoFont) =>
              onChangeAppearance({ ...appearance, monoFont })
            }
          />
        </div>

        <SettingRow
          settingId="editor-font-size"
          highlighted={highlightedSettingId === 'editor-font-size'}
          label="Base Editor Size"
          description="Override the density default font size (12–22px)."
        >
          <SettingsStepper
            min={12}
            max={22}
            step={1}
            value={appearance.baseFontSizePx ?? densityDefaults.fontSize}
            isAuto={appearance.baseFontSizePx === null}
            displayValue={
              appearance.baseFontSizePx !== null
                ? `${appearance.baseFontSizePx}px`
                : `Auto (${densityDefaults.fontSize}px)`
            }
            onChange={(nextSize) =>
              onChangeAppearance({
                ...appearance,
                baseFontSizePx: Math.round(nextSize),
              })
            }
            onResetAuto={() =>
              onChangeAppearance({ ...appearance, baseFontSizePx: null })
            }
            decrementLabel="Decrease base editor size"
            incrementLabel="Increase base editor size"
            resetLabel="Reset base editor size to Auto"
          />
        </SettingRow>

        <SettingRow
          label="Editor Line Height"
          description="Vertical spacing between lines of text."
        >
          <SettingsStepper
            min={1.25}
            max={2.1}
            step={0.05}
            value={appearance.lineHeight ?? densityDefaults.lineHeight}
            isAuto={appearance.lineHeight === null}
            displayValue={
              appearance.lineHeight !== null
                ? appearance.lineHeight.toFixed(2)
                : `Auto (${densityDefaults.lineHeight.toFixed(2)})`
            }
            onChange={(nextLh) =>
              onChangeAppearance({
                ...appearance,
                lineHeight: Number(nextLh.toFixed(2)),
              })
            }
            onResetAuto={() =>
              onChangeAppearance({ ...appearance, lineHeight: null })
            }
            decrementLabel="Decrease editor line height"
            incrementLabel="Increase editor line height"
            resetLabel="Reset editor line height to Auto"
          />
        </SettingRow>
      </SettingsGroup>

      {/* Outliner & Layout */}
      <SettingsGroup title="Outliner & Layout">
        <SettingRow
          settingId="editor-max-width"
          highlighted={highlightedSettingId === 'editor-max-width'}
          label="Editor Max Width"
          htmlFor="editor-max-width-select"
          description="Maximum line length of the document canvas."
        >
          <SettingsSelect
            id="editor-max-width-select"
            aria-label="Editor Max Width"
            value={String(appearance.editorMaxWidthPx)}
            onChange={(e) =>
              onChangeAppearance({
                ...appearance,
                editorMaxWidthPx: Number(e.target.value),
              })
            }
          >
            <option value="640">Narrow (640px)</option>
            <option value="768">Standard (768px)</option>
            <option value="960">Wide (960px)</option>
            <option value="0">Full width</option>
          </SettingsSelect>
        </SettingRow>

        <SettingRow
          settingId="editor-density"
          highlighted={highlightedSettingId === 'editor-density'}
          label="Editor Density"
          htmlFor="editor-density-select"
          description="Scales heading sizes, paragraph spacing, and default font size."
        >
          <SettingsSelect
            id="editor-density-select"
            aria-label="Editor Density"
            value={appearance.density}
            onChange={(e) =>
              onChangeAppearance({
                ...appearance,
                density: e.target.value as EditorDensity,
              })
            }
          >
            <option value="compact">Compact</option>
            <option value="comfortable">Comfortable</option>
            <option value="large">Large</option>
          </SettingsSelect>
        </SettingRow>

        <SettingRow
          settingId="outliner-indent"
          highlighted={highlightedSettingId === 'outliner-indent'}
          label="Outliner Indentation"
          htmlFor="editor-indent-select"
          description={OUTLINER_INDENT_VARS[appearance.indentWidth].description}
        >
          <SettingsSelect
            id="editor-indent-select"
            aria-label="Outliner Indentation"
            value={appearance.indentWidth}
            onChange={(e) =>
              onChangeAppearance({
                ...appearance,
                indentWidth: e.target.value as OutlinerIndent,
              })
            }
          >
            {(['compact', 'standard', 'wide'] as OutlinerIndent[]).map(
              (val) => (
                <option key={val} value={val}>
                  {OUTLINER_INDENT_VARS[val].label}
                </option>
              ),
            )}
          </SettingsSelect>
        </SettingRow>

        <SettingRow
          settingId="bullet-dots"
          highlighted={highlightedSettingId === 'bullet-dots'}
          label="Bullet Dots"
          htmlFor="editor-bullet-dots-select"
          description={BULLET_DOTS_OPTIONS[appearance.bulletDots].description}
        >
          <SettingsSelect
            id="editor-bullet-dots-select"
            aria-label="Bullet Dots"
            value={appearance.bulletDots}
            onChange={(e) =>
              onChangeAppearance({
                ...appearance,
                bulletDots: e.target.value as BulletDotsMode,
              })
            }
          >
            {(['off', 'nested', 'always'] as BulletDotsMode[]).map((val) => (
              <option key={val} value={val}>
                {BULLET_DOTS_OPTIONS[val].label}
              </option>
            ))}
          </SettingsSelect>
        </SettingRow>

        <SettingRow
          settingId="insert-toolbar"
          highlighted={highlightedSettingId === 'insert-toolbar'}
          label="Bottom Insert Toolbar"
          htmlFor="editor-insert-toolbar-select"
          description={
            INSERT_TOOLBAR_OPTIONS[appearance.insertToolbarMode].description
          }
        >
          <SettingsSelect
            id="editor-insert-toolbar-select"
            aria-label="Bottom Insert Toolbar"
            value={appearance.insertToolbarMode}
            onChange={(e) =>
              onChangeAppearance({
                ...appearance,
                insertToolbarMode: e.target.value as InsertToolbarMode,
              })
            }
          >
            {(['focused', 'always', 'off'] as InsertToolbarMode[]).map(
              (val) => (
                <option key={val} value={val}>
                  {INSERT_TOOLBAR_OPTIONS[val].label}
                </option>
              ),
            )}
          </SettingsSelect>
        </SettingRow>
      </SettingsGroup>

      <div className="pt-1">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="gap-1.5 text-muted-foreground hover:text-foreground px-2"
          onClick={handleResetEditorDefaults}
        >
          <RotateCcw className="size-3.5" />
          <span>Reset editor defaults</span>
        </Button>
      </div>
    </div>
  )
}
