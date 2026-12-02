export function isIos(userAgent: string, hasMSStream: boolean): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) && !hasMSStream
}

export function isIosSafari(userAgent: string, hasMSStream: boolean): boolean {
  // Other iOS browsers (Chrome/Firefox/Edge/Opera on iOS) all use WebKit and
  // include "Safari" in their UA too, but also carry their own token.
  const isOtherIosBrowser = /CriOS|FxiOS|EdgiOS|OPiOS/.test(userAgent)
  return isIos(userAgent, hasMSStream) && !isOtherIosBrowser
}

/** True when running as an installed Home Screen app rather than a normal browser tab. */
export function isStandaloneDisplayMode(navigatorRef: Navigator): boolean {
  return (navigatorRef as Navigator & { standalone?: boolean }).standalone === true
}
