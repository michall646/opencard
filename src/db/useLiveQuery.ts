import { useEffect, useRef, useState } from 'react'
import { liveQuery } from 'dexie'

export function useLiveQueryWithStatus<T>(
  querier: () => Promise<T> | T,
  deps: unknown[],
  initialValue: T,
  options?: { onError?: (err: unknown) => void },
): [T, boolean, unknown] {
  const [value, setValue] = useState<T>(initialValue)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const onErrorRef = useRef(options?.onError)

  useEffect(() => {
    onErrorRef.current = options?.onError
  }, [options?.onError])

  useEffect(() => {
    const observable = liveQuery(querier)
    const subscription = observable.subscribe({
      next: (result) => {
        setValue(result)
        setLoaded(true)
        setError(null)
      },
      error: (err) => {
        console.error('Dexie liveQuery error:', err)
        setError(err)
        onErrorRef.current?.(err)
      },
    })
    return () => subscription.unsubscribe()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  return [value, loaded, error]
}

export function useLiveQuery<T>(
  querier: () => Promise<T> | T,
  deps: unknown[],
  initialValue: T,
): T {
  const [value] = useLiveQueryWithStatus(querier, deps, initialValue)
  return value
}
