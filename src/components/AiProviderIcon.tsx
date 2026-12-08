import { Server } from 'lucide-react'
import type { AiProviderPresetId } from '@/lib/ai/types'
import { cn } from '@/lib/utils'

interface AiProviderIconProps {
  presetId: AiProviderPresetId
  className?: string
}

/**
 * Monochrome brand/provider marks sized to inherit text color cleanly
 * across light, dark, and selected-tile states.
 */
export function AiProviderIcon({ presetId, className }: AiProviderIconProps) {
  const cls = cn('size-5 shrink-0', className)

  switch (presetId) {
    case 'openai':
      // Geometric 6-petal interlocking rosette inspired by OpenAI's blossom mark
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={cls}
        >
          <path d="M12 3.2a4.1 4.1 0 0 1 3.7 2.3l2.1 1.2a4.1 4.1 0 0 1 1.5 5.6 4.1 4.1 0 0 1-1.5 5.6l-2.1 1.2a4.1 4.1 0 0 1-7.4 0l-2.1-1.2a4.1 4.1 0 0 1-1.5-5.6 4.1 4.1 0 0 1 1.5-5.6l2.1-1.2A4.1 4.1 0 0 1 12 3.2Z" />
          <path d="M12 7.5 15.9 9.75v4.5L12 16.5l-3.9-2.25v-4.5L12 7.5Z" />
          <path d="M12 3.2V7.5M19.3 7.7 15.9 9.75M19.3 16.3l-3.4-2.05M12 20.8V16.5M4.7 16.3l3.4-2.05M4.7 7.7l3.4 2.05" />
        </svg>
      )

    case 'gemini':
      // Iconic 4-point concave Gemini sparkle star
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
          className={cls}
        >
          <path d="M12 2C12.7 7.6 16.4 11.3 22 12c-5.6.7-9.3 4.4-10 10-.7-5.6-4.4-9.3-10-10 5.6-.7 9.3-4.4 10-10Z" />
        </svg>
      )

    case 'anthropic':
      // Clean geometric A\ mark inspired by Anthropic's emblem
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
          className={cls}
        >
          <path d="M14.1 5h2.55L22 19h-2.65l-5.25-14ZM7.35 5h2.7l5.35 14h-2.65l-1.15-3.25H5.8L4.65 19H2L7.35 5Zm-.75 8.5h4.2L8.7 7.65 6.6 13.5Z" />
        </svg>
      )

    case 'openrouter':
      // Branching multi-model routing arrows
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={cls}
        >
          <circle cx="4.5" cy="12" r="2" />
          <path d="M6.5 12h4c1.6 0 2.6-1 3.3-2.6L15 6.5h4.5" />
          <path d="M10.5 12c1.6 0 2.6 1 3.3 2.6l1.2 2.9h4.5" />
          <path d="m17.5 4.2 2.3 2.3-2.3 2.3" />
          <path d="m17.5 15.2 2.3 2.3-2.3 2.3" />
        </svg>
      )

    case 'groq':
      // High-speed geometric bolt / Q-ring emblem
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={cls}
        >
          <path d="M18.6 11.2a6.8 6.8 0 1 1-2.1-4.8" />
          <path d="M13 6.5 9.8 12h3.6l-1.4 5.5L17 11h-3.4L13 6.5Z" fill="currentColor" stroke="none" />
          <path d="M18.6 11.2v6.8a3 3 0 0 1-3 3h-2.1" />
        </svg>
      )

    case 'mistral':
      // Iconic stepped pixel-block M mosaic
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
          className={cls}
        >
          <rect x="3" y="4" width="3.6" height="3.2" rx="0.4" />
          <rect x="17.4" y="4" width="3.6" height="3.2" rx="0.4" />
          <rect x="3" y="7.2" width="7.2" height="3.2" rx="0.4" />
          <rect x="13.8" y="7.2" width="7.2" height="3.2" rx="0.4" />
          <rect x="3" y="10.4" width="18" height="3.2" rx="0.4" />
          <rect x="3" y="13.6" width="3.6" height="3.2" rx="0.4" />
          <rect x="10.2" y="13.6" width="3.6" height="3.2" rx="0.4" />
          <rect x="17.4" y="13.6" width="3.6" height="3.2" rx="0.4" />
          <rect x="2.2" y="16.8" width="5.2" height="3.2" rx="0.4" />
          <rect x="16.6" y="16.8" width="5.2" height="3.2" rx="0.4" />
        </svg>
      )

    case 'deepseek':
      // Stylized friendly whale silhouette inspired by DeepSeek
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={cls}
        >
          <path d="M3.5 14.2c0-4.2 3.3-7.2 7.8-7.2 3.4 0 5.9 1.9 7.1 4.4l2.4-2.2c.4 1.6.1 3.3-.9 4.5 1 .4 1.6 1.3 1.6 2.3-1.4.4-2.8.2-3.9-.5-1.4 1.8-3.7 2.8-6.4 2.8-4.4 0-7.7-1.5-7.7-4.1Z" />
          <circle cx="8.6" cy="12" r="0.9" fill="currentColor" stroke="none" />
          <path d="M6.2 15.6c1.5.7 3.5.9 5.3.4" />
        </svg>
      )

    case 'ollama':
      // Minimalist llama head silhouette inspired by Ollama
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={cls}
        >
          <path d="M8.2 9.4V5.2c0-1.1.8-2 1.7-2s1.6.9 1.6 2v2.4h1V5.2c0-1.1.7-2 1.6-2s1.7.9 1.7 2v4.2" />
          <path d="M7.2 9.6c-1.5.9-2.4 2.6-2.4 4.6 0 3.6 3 6.3 7.2 6.3s7.2-2.7 7.2-6.3c0-2-.9-3.7-2.4-4.6" />
          <circle cx="9.6" cy="13.2" r="0.95" fill="currentColor" stroke="none" />
          <circle cx="14.4" cy="13.2" r="0.95" fill="currentColor" stroke="none" />
          <path d="M10.8 16.2c.4.6 1 .9 1.2.9s.8-.3 1.2-.9" />
        </svg>
      )

    case 'lmstudio':
      // Local desktop model studio window with chip/spark
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={cls}
        >
          <rect x="3" y="4" width="18" height="16" rx="2.5" />
          <path d="M3 8.5h18" />
          <path d="M7.5 12.2v4.3h2.6" />
          <path d="M12.5 16.5v-4.3l2 2.4 2-2.4v4.3" />
        </svg>
      )

    case 'custom':
    default:
      return <Server aria-hidden="true" className={cls} />
  }
}
