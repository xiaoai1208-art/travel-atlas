import { useEffect, useRef, useState } from 'react'

export type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error' | 'invalid'

/**
 * Debounced autosave. Calls `save` with the latest value after the user stops typing,
 * flushes a pending save when the component unmounts, and reports a status for the UI.
 * `isValid` lets the caller block saving invalid drafts (e.g. empty title).
 */
export function useAutosave<T>(value: T, save: (v: T) => Promise<unknown>, opts: { delay?: number; isValid?: (v: T) => boolean } = {}): SaveStatus {
  const { delay = 800, isValid } = opts
  const [status, setStatus] = useState<SaveStatus>('idle')
  const first = useRef(true)
  const latest = useRef(value)
  const saveRef = useRef(save)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dirty = useRef(false)

  useEffect(() => {
    saveRef.current = save
  })

  useEffect(() => {
    latest.current = value
    if (first.current) {
      first.current = false
      return
    }
    if (isValid && !isValid(value)) {
      setStatus('invalid')
      dirty.current = false
      if (timer.current) clearTimeout(timer.current)
      return
    }
    dirty.current = true
    setStatus('pending')
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      dirty.current = false
      setStatus('saving')
      saveRef.current(latest.current).then(
        () => setStatus('saved'),
        () => setStatus('error'),
      )
    }, delay)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  // Flush on unmount so nothing typed is lost.
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
      if (dirty.current) void saveRef.current(latest.current)
    },
    [],
  )

  return status
}
