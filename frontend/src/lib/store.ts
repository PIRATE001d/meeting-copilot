import { create } from 'zustand'
import { persist } from 'zustand/middleware'

type Theme = 'light' | 'dark' | 'system'

interface AppState {
  workspaceId: string | null
  theme: Theme
  setWorkspace: (id: string | null) => void
  setTheme: (t: Theme) => void
}

export const useApp = create<AppState>()(
  persist(
    (set) => ({
      workspaceId: null,
      theme: 'system',
      setWorkspace: (workspaceId) => set({ workspaceId }),
      setTheme: (theme) => set({ theme }),
    }),
    { name: 'mc-app' },
  ),
)

export function applyTheme(theme: Theme) {
  const dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
}
