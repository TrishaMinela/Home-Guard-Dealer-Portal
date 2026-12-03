import { createContext } from 'react'
import type { TutorialRole } from '../features/welcome-tutorial/tutorial.ts'

type TutorialContextValue = { open: () => void; role: TutorialRole }

/** The signed-in user's tutorial role, shared by the welcome tutorial and the page tutorial buttons. */
export const TutorialContext = createContext<TutorialContextValue | null>(null)
