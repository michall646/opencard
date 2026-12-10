import type { ReactNode } from 'react'
import {
  EditorBlockHostContext,
  EditorDataHostContext,
  type EditorBlockHostApi,
  type EditorDataHostApi,
} from '@/components/editor/useEditorHost'

export function EditorHostProvider({
  blockValue,
  dataValue,
  children,
}: {
  blockValue: EditorBlockHostApi
  dataValue: EditorDataHostApi
  children: ReactNode
}) {
  return (
    <EditorBlockHostContext.Provider value={blockValue}>
      <EditorDataHostContext.Provider value={dataValue}>
        {children}
      </EditorDataHostContext.Provider>
    </EditorBlockHostContext.Provider>
  )
}
