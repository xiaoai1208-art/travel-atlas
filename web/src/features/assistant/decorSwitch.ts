import { useEffect, useState } from 'react'

/** "Festive decorations off", remembered on this device and shared by the AI input and the logo. */
const KEY = 'travel-atlas.decor'
const EVENT = 'travel-atlas:decor'

export function decorOff(): boolean {
  try {
    return localStorage.getItem(KEY) === 'off'
  } catch {
    return false
  }
}

export function setDecorOff(off: boolean) {
  try {
    if (off) localStorage.setItem(KEY, 'off')
    else localStorage.removeItem(KEY)
  } catch {
    // this visit only
  }
  window.dispatchEvent(new Event(EVENT))
}

export function useDecorOff(): boolean {
  const [off, setOff] = useState(decorOff)
  useEffect(() => {
    const sync = () => setOff(decorOff())
    window.addEventListener(EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [])
  return off
}
