import { useCallback, useEffect, useRef, useState } from 'react'
import type { DailyDigest } from '../types'
import { formatDigestDate } from '../utils/date'

export type PlaybackState = 'idle' | 'playing' | 'paused'

// Conversational openers for each story, so the briefing flows like someone
// talking you through their day rather than reading out a numbered list.
const STORY_OPENERS = ['First up', 'Next', 'Then', 'After that', 'And finally']

function buildSegments(digest: DailyDigest): string[] {
  const intro = `Here's your AI in 5 briefing for ${formatDigestDate(digest.digestDate)}. ${digest.stories.length} stories today.`
  const storySegments = digest.stories.map((story, i) => {
    const opener = STORY_OPENERS[i] ?? 'Also'
    const parts = [`${opener}: ${story.headline}.`]
    if (story.quickScoop) parts.push(story.quickScoop)
    if (story.whyItMatters) parts.push(`Here's why it matters. ${story.whyItMatters}`)
    return parts.join(' ')
  })
  const closing = "That's your five for today. Stay curious."
  return [intro, ...storySegments, closing]
}

// The OS/browser's default voice is often the lowest-quality one installed.
// Pick the best-sounding English voice actually available instead of leaving
// it to that default, preferring natural/enhanced/neural-labeled voices and
// Google's network voices (noticeably more natural than most local ones).
function pickVoice(): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices()
  if (voices.length === 0) return null
  const english = voices.filter((v) => v.lang.toLowerCase().startsWith('en'))
  const pool = english.length > 0 ? english : voices
  const byNamePattern = (pattern: RegExp) => pool.find((v) => pattern.test(v.name))
  return (
    byNamePattern(/natural/i) ??
    byNamePattern(/neural/i) ??
    byNamePattern(/enhanced/i) ??
    byNamePattern(/premium/i) ??
    pool.find((v) => v.name.includes('Google') && v.lang === 'en-US') ??
    pool.find((v) => v.localService) ??
    pool[0] ??
    null
  )
}

/**
 * Drives a simple "Listen to Your 5" player using the browser's built-in
 * Speech Synthesis API -- zero cost, no audio files to generate or host.
 * Segments are: intro, one combined utterance per story (headline + quick
 * scoop + why it matters), then a closing line. "Next/previous story"
 * jumps between story segments, skipping the intro/closing bookends.
 */
export function useSpeechBriefing(digest: DailyDigest | null) {
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window
  const [state, setState] = useState<PlaybackState>('idle')
  const [segmentIndex, setSegmentIndex] = useState(0)
  const [rate, setRate] = useState(1)
  const segmentsRef = useRef<string[]>([])
  const rateRef = useRef(1)
  rateRef.current = rate
  // iOS/WebKit can garbage-collect a SpeechSynthesisUtterance that has no
  // other live reference, silently killing playback before or right after
  // it starts. Holding one here keeps it alive for the duration of speech.
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null)
  // Chrome has a long-standing bug where it silently stops speaking after
  // ~15s unless nudged; pausing and immediately resuming resets its internal
  // timer without audibly interrupting playback.
  const watchdogRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const clearWatchdog = useCallback(() => {
    if (watchdogRef.current) {
      clearInterval(watchdogRef.current)
      watchdogRef.current = null
    }
  }, [])

  const startWatchdog = useCallback(() => {
    clearWatchdog()
    watchdogRef.current = setInterval(() => {
      if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
        window.speechSynthesis.pause()
        window.speechSynthesis.resume()
      }
    }, 10000)
  }, [clearWatchdog])

  useEffect(() => {
    segmentsRef.current = digest ? buildSegments(digest) : []
    return () => {
      if (supported) window.speechSynthesis.cancel()
      clearWatchdog()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [digest])

  // Voice lists load asynchronously in most browsers; priming it here means
  // a good voice is already available by the time the user hits play.
  useEffect(() => {
    if (!supported) return
    window.speechSynthesis.getVoices()
    window.speechSynthesis.addEventListener('voiceschanged', () => window.speechSynthesis.getVoices())
  }, [supported])

  const speakFrom = useCallback(
    (index: number) => {
      if (!supported) return
      const segments = segmentsRef.current
      if (index < 0 || index >= segments.length) {
        setState('idle')
        return
      }
      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(segments[index])
      utterance.rate = rateRef.current
      const voice = pickVoice()
      if (voice) utterance.voice = voice
      utteranceRef.current = utterance
      utterance.onend = () => {
        setSegmentIndex((prev) => {
          const next = prev + 1
          if (next < segmentsRef.current.length) {
            speakFrom(next)
            return next
          }
          clearWatchdog()
          setState('idle')
          return 0
        })
      }
      utterance.onerror = () => {
        clearWatchdog()
        setState('idle')
      }
      setSegmentIndex(index)
      setState('playing')
      // Chrome/WebKit can silently drop a speak() issued in the same tick as
      // the cancel() above -- the engine hasn't finished clearing its queue
      // yet. A short delay lets that settle before the new utterance is sent.
      setTimeout(() => window.speechSynthesis.speak(utterance), 50)
      startWatchdog()
    },
    [supported, startWatchdog, clearWatchdog],
  )

  const play = useCallback(() => speakFrom(0), [speakFrom])

  const pause = useCallback(() => {
    if (!supported) return
    clearWatchdog()
    window.speechSynthesis.pause()
    setState('paused')
  }, [supported, clearWatchdog])

  const resume = useCallback(() => {
    if (!supported) return
    window.speechSynthesis.resume()
    setState('playing')
    startWatchdog()
  }, [supported, startWatchdog])

  const stop = useCallback(() => {
    if (!supported) return
    clearWatchdog()
    window.speechSynthesis.cancel()
    setSegmentIndex(0)
    setState('idle')
  }, [supported, clearWatchdog])

  const nextStory = useCallback(() => {
    // Segment 0 is the intro, so story N is at index N; clamp to the last story.
    const lastStoryIndex = segmentsRef.current.length - 2
    speakFrom(Math.min(segmentIndex + 1, lastStoryIndex))
  }, [segmentIndex, speakFrom])

  const previousStory = useCallback(() => {
    speakFrom(Math.max(segmentIndex - 1, 1))
  }, [segmentIndex, speakFrom])

  const changeRate = useCallback(
    (newRate: number) => {
      setRate(newRate)
      if (state === 'playing') speakFrom(segmentIndex) // restart current segment at the new rate
    },
    [state, segmentIndex, speakFrom],
  )

  return { supported, state, segmentIndex, rate, play, pause, resume, stop, nextStory, previousStory, changeRate }
}
