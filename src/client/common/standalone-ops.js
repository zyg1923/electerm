/** True when this renderer is the dedicated Alt+Tab Ops Center window. */
export function isStandaloneOpsWindow () {
  try {
    return new URLSearchParams(window.location.search).get('standaloneOps') === '1'
  } catch (e) {
    return false
  }
}
