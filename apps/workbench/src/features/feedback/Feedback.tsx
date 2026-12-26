import { MessageSquareText } from 'lucide-react'
import {
  lazy,
  Suspense,
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { FeedbackContext } from '../../../shared/contracts/feedback.ts'
const FeedbackDrawer = lazy(() => import('./FeedbackDrawer.tsx'))

type Access = {
  open: (failedEpisodes?: number[]) => void
  episode: { current: number | undefined }
}

const Feedback = createContext<Access | null>(null)

export function FeedbackProvider({ children, context }: { children: ReactNode; context: FeedbackContext }) {
  const episode = useRef<number>(undefined)
  const [snapshot, setSnapshot] = useState<FeedbackContext>()
  function open(failedEpisodes?: number[]) {
    // A failed task can refer to a different episode than the manuscript currently visible.
    const no = failedEpisodes
      ? failedEpisodes.length === 1
        ? failedEpisodes[0]
        : undefined
      : episode.current
    setSnapshot({ ...context, episode: no, failed: failedEpisodes ? true : context.failed })
  }
  return (
    <Feedback.Provider value={{ open, episode }}>
      {children}
      {snapshot && (
        <Suspense fallback={null}>
          <FeedbackDrawer context={snapshot} close={() => setSnapshot(undefined)} />
        </Suspense>
      )}
    </Feedback.Provider>
  )
}

export function useFeedbackEpisode(no?: number) {
  const ref = useContext(Feedback)?.episode
  useLayoutEffect(() => {
    if (!ref) return
    ref.current = no
    return () => {
      ref.current = undefined
    }
  }, [ref, no])
}

export function FeedbackButton({ closePanel, mini }: { closePanel: () => void; mini: boolean }) {
  const feedback = useContext(Feedback)!
  return (
    <button
      title="反馈"
      aria-label="反馈"
      onClick={() => {
        closePanel()
        feedback.open()
      }}
    >
      <MessageSquareText />
      {!mini && '反馈'}
    </button>
  )
}

export function ReportFailure({ episodes = [] }: { episodes?: number[] }) {
  const feedback = useContext(Feedback)!
  return (
    <button className="link" onClick={() => feedback.open(episodes)}>
      反馈此问题
    </button>
  )
}
