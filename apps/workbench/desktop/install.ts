// The worker has already shut down. A rejected handoff must not leave a live shell.
export function handoff(
  updater: {
    once(event: 'error', listener: () => void): unknown
    quitAndInstall(silent: boolean, run: boolean): void
  },
  fail: () => void,
) {
  let failed = false
  function stop() {
    if (failed) return
    failed = true
    clearTimeout(timer)
    fail()
  }
  const timer = setTimeout(stop, 30000)
  timer.unref()
  updater.once('error', stop)
  try {
    updater.quitAndInstall(false, true)
  } catch {
    stop()
  }
}
