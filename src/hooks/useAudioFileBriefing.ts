import { useCallback, useEffect, useRef, useState } from 'react'
import type { DailyDigest } from '../types'
import { DATA_BASE_URL } from '../utils/dataBaseUrl'

export type PlaybackState = 'idle' | 'playing' | 'paused'

/**
 * Drives "Listen to Your 5" using real pre-generated audio files (one per
 * segment: intro, each story, closing) instead of the browser's Web Speech
 * API. Plain <audio> playback works everywhere, including iOS Home Screen
 * apps -- where speechSynthesis is silently sandboxed to produce no sound --
 * and sidesteps the handful of browser-specific speechSynthesis timing bugs
 * (see useSpeechBriefing) entirely.
 */
export function useAudioFileBriefing(digest: DailyDigest | null) {
  const [state, setState] = useState<PlaybackState>('idle')
  const [segmentIndex, setSegmentIndex] = useState(0)
  const [rate, setRate] = useState(1)
  const segmentsRef = useRef<string[]>([])
  const audioRef = useRef<HTMLAudioElement | null>(null)
  // speakFrom recurses via the audio element's "ended" event, which is
  // attached once below rather than per-call; the ref lets that stable
  // listener always invoke the latest speakFrom closure.
  const speakFromRef = useRef<(index: number) => void>(() => {})

  if (!audioRef.current && typeof Audio !== 'undefined') {
    audioRef.current = new Audio()
  }

  useEffect(() => {
    segmentsRef.current = digest?.audioBriefingSegments ?? []
    return () => {
      audioRef.current?.pause()
    }
  }, [digest])

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return
    const handleEnded = () => {
      setSegmentIndex((prev) => {
        const next = prev + 1
        if (next < segmentsRef.current.length) {
          speakFromRef.current(next)
          return next
        }
        setState('idle')
        return 0
      })
    }
    const handleError = () => setState('idle')
    audio.addEventListener('ended', handleEnded)
    audio.addEventListener('error', handleError)
    return () => {
      audio.removeEventListener('ended', handleEnded)
      audio.removeEventListener('error', handleError)
    }
  }, [])

  const speakFrom = useCallback(
    (index: number) => {
      const audio = audioRef.current
      const segments = segmentsRef.current
      if (!audio || index < 0 || index >= segments.length) {
        setState('idle')
        return
      }
      audio.src = `${DATA_BASE_URL}${segments[index]}`
      audio.playbackRate = rate
      setSegmentIndex(index)
      setState('playing')
      audio.play().catch(() => setState('idle'))
    },
    [rate],
  )
  speakFromRef.current = speakFrom

  const play = useCallback(() => speakFrom(0), [speakFrom])

  const pause = useCallback(() => {
    audioRef.current?.pause()
    setState('paused')
  }, [])

  const resume = useCallback(() => {
    audioRef.current?.play().catch(() => setState('idle'))
    setState('playing')
  }, [])

  const stop = useCallback(() => {
    const audio = audioRef.current
    if (audio) {
      audio.pause()
      audio.currentTime = 0
    }
    setSegmentIndex(0)
    setState('idle')
  }, [])

  const nextStory = useCallback(() => {
    // Segment 0 is the intro, so story N is at index N; clamp to the last story.
    const lastStoryIndex = segmentsRef.current.length - 2
    speakFrom(Math.min(segmentIndex + 1, lastStoryIndex))
  }, [segmentIndex, speakFrom])

  const previousStory = useCallback(() => {
    speakFrom(Math.max(segmentIndex - 1, 1))
  }, [segmentIndex, speakFrom])

  const changeRate = useCallback((newRate: number) => {
    setRate(newRate)
    // Unlike speechSynthesis, <audio> supports changing the rate live
    // without restarting the current segment.
    if (audioRef.current) audioRef.current.playbackRate = newRate
  }, [])

  return {
    supported: true,
    state,
    segmentIndex,
    rate,
    play,
    pause,
    resume,
    stop,
    nextStory,
    previousStory,
    changeRate,
  }
}
