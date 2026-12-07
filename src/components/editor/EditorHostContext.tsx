import type { ReactNode } from 'react'
import {
  EditorHostContext,
  type EditorHostApi,
} from '@/components/editor/useEditorHost'

export function EditorHostProvider({
  value,
  children,
}: {
  value: EditorHostApi
  children: ReactNode
}) {
  return (
    <EditorHostContext.Provider value={value}>
      {children}
    </EditorHostContext.Provider>
  )
}
