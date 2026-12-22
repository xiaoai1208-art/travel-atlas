import { useEffect, useState } from 'react'

/** "system" follows the device's light / dark setting; the other two are the traveller's own choice. */
export type ThemeChoice = 'system' | 'light' | 'dark'

const KEY = 'travel-atlas.theme'
const EVENT = 'travel-atlas:theme'

export function storedTheme(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : 'system'
  } catch {
    return 'system'
  }
}

function systemDark(): boolean {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  } catch {
    return false
  }
}

/** Puts the class on <html> (index.html does the same before the page paints, so there is no flash). */
export function applyTheme(choice: ThemeChoice = storedTheme()) {
  const dark = choice === 'dark' || (choice === 'system' && systemDark())
  document.documentElement.classList.toggle('dark', dark)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#151618' : '#f8f9f6')
}

export function setTheme(choice: ThemeChoice) {
  try {
    if (choice === 'system') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, choice)
  } catch {
    // private mode: this visit only
  }
  applyTheme(choice)
  window.dispatchEvent(new Event(EVENT))
}

/** The choice and whether the page is dark right now (also when the device switches at sunset). */
export function useTheme(): { choice: ThemeChoice; dark: boolean; setTheme: (c: ThemeChoice) => void } {
  const [choice, setChoice] = useState<ThemeChoice>(storedTheme)
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  useEffect(() => {
    const sync = () => {
      const c = storedTheme()
      applyTheme(c)
      setChoice(c)
      setDark(document.documentElement.classList.contains('dark'))
    }
    let mq: MediaQueryList | null = null
    try {
      mq = window.matchMedia('(prefers-color-scheme: dark)')
      mq.addEventListener('change', sync)
    } catch {
      mq = null
    }
    window.addEventListener(EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      mq?.removeEventListener('change', sync)
      window.removeEventListener(EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [])
  return { choice, dark, setTheme }
}
