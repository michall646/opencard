import { useEffect, useState } from 'react'
import { liveQuery } from 'dexie'

export function useLiveQueryWithStatus<T>(
  querier: () => Promise<T> | T,
  deps: unknown[],
  initialValue: T,
): [T, boolean] {
  const [value, setValue] = useState<T>(initialValue)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    const observable = liveQuery(querier)
    const subscription = observable.subscribe({
      next: (result) => {
        setValue(result)
        setLoaded(true)
      },
      error: (err) => console.error('Dexie liveQuery error:', err),
    })
    return () => subscription.unsubscribe()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  return [value, loaded]
}

export function useLiveQuery<T>(
  querier: () => Promise<T> | T,
  deps: unknown[],
  initialValue: T,
): T {
  const [value] = useLiveQueryWithStatus(querier, deps, initialValue)
  return value
}
