/**
 * Shared helpers: fully-detached Vite / Electron launch on Windows.
 *
 * Children must leave the parent Job Object (Cursor/Terminal often use
 * KILL_ON_JOB_CLOSE) and must not leave visible CMD windows that the user
 * has to close (closing those would kill npm).
 *
 * Primary: WScript.Shell.Run(..., 0, False) — hidden + outside job.
 */

const { spawn, execSync } = require('child_process')
const { resolve } = require('path')
const { writeFileSync, mkdirSync, existsSync } = require('fs')
const os = require('os')

const root = resolve(__dirname, '..')
const logDir = resolve(root, 'build/logs')

function sleep (ms) {
  try {
    if (os.platform() === 'win32') {
      execSync(
        `ping -n ${Math.max(2, Math.ceil(ms / 1000) + 1)} 127.0.0.1 >nul`,
        { stdio: 'ignore', windowsHide: true }
      )
    } else {
      execSync(`sleep ${Math.ceil(ms / 1000)}`, { stdio: 'ignore' })
    }
  } catch (e) {}
}

/** Hidden + detached via VBScript (no leftover CMD window). */
function startViaVbs (batPath) {
  const vbsPath = resolve(logDir, `vbs-${Date.now()}-${Math.random().toString(36).slice(2)}.vbs`)
  const rootEsc = root.replace(/\\/g, '\\\\')
  const batEsc = batPath.replace(/\\/g, '\\\\')
  const vbs = [
    'Set sh = CreateObject("WScript.Shell")',
    `sh.CurrentDirectory = "${rootEsc}"`,
    // 0 = hide window, False = do not wait → true background
    `sh.Run """${batEsc}""", 0, False`
  ].join('\r\n')
  writeFileSync(vbsPath, vbs, 'utf8')
  execSync(`wscript.exe //B //Nologo "${vbsPath}"`, {
    windowsHide: true,
    cwd: root
  })
}

function startViaWmiHidden (batPath, cwd) {
  // Launch wscript that starts the bat hidden — avoids a visible cmd from WMI.
  const vbsPath = resolve(logDir, `wmi-vbs-${Date.now()}.vbs`)
  const batEsc = batPath.replace(/\\/g, '\\\\')
  writeFileSync(vbsPath, [
    'Set sh = CreateObject("WScript.Shell")',
    `sh.Run """${batEsc}""", 0, False`
  ].join('\r\n'), 'utf8')

  const ps1Path = resolve(logDir, `wmi-launch-${Date.now()}.ps1`)
  const ps1 = [
    `$cmd = 'wscript.exe //B //Nologo "' + '${vbsPath.replace(/'/g, "''")}' + '"'`,
    `$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{`,
    `  CommandLine = $cmd;`,
    `  CurrentDirectory = '${cwd.replace(/'/g, "''")}'`,
    `}`,
    `if ($r.ReturnValue -ne 0) { throw "Win32_Process.Create failed: $($r.ReturnValue)" }`,
    `Write-Output $r.ProcessId`
  ].join('\r\n')
  writeFileSync(ps1Path, ps1, 'utf8')
  const out = execSync(
    `powershell -NoProfile -ExecutionPolicy Bypass -File "${ps1Path}"`,
    { encoding: 'utf8', windowsHide: true, cwd }
  )
  return String(out || '').trim().split(/\r?\n/).filter(Boolean).pop()
}

/**
 * Launch `npm <args>` so closing the launcher does not kill it,
 * and no extra CMD window is left for the user to close.
 */
function startNpmDetached (npmArgs, name) {
  if (!existsSync(logDir)) mkdirSync(logDir, { recursive: true })
  const logFile = resolve(logDir, `${name}.log`)
  const npmCmd = ['npm', ...npmArgs].map(a => (
    /\s/.test(a) ? `"${a}"` : a
  )).join(' ')

  if (os.platform() === 'win32') {
    const bat = [
      '@echo off',
      `cd /d "${root}"`,
      `echo [%date% %time%] starting ${npmCmd}> "${logFile}"`,
      `${npmCmd} >> "${logFile}" 2>&1`
    ].join('\r\n')
    const batPath = resolve(logDir, `run-${name}.cmd`)
    writeFileSync(batPath, bat, 'utf8')

    let how = 'vbs'
    let pid = null
    try {
      startViaVbs(batPath)
    } catch (e1) {
      how = 'wmi+vbs'
      try {
        pid = startViaWmiHidden(batPath, root)
      } catch (e2) {
        how = 'start'
        spawn(
          process.env.ComSpec || 'cmd.exe',
          ['/c', 'start', '', '/MIN', batPath],
          {
            cwd: root,
            detached: true,
            stdio: 'ignore',
            windowsHide: true,
            env: process.env
          }
        ).unref()
      }
    }
    console.log(`[spawn] ${name}: ${npmCmd} via ${how}${pid ? ` (pid ${pid})` : ''}`)
    console.log(`[spawn] log → ${logFile}`)
    return
  }

  const child = spawn('npm', npmArgs, {
    cwd: root,
    detached: true,
    stdio: 'ignore',
    env: process.env
  })
  child.unref()
  console.log(`[spawn] ${name} pid=${child.pid}`)
}

function waitPort (port, timeoutMs = 60000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      const out = execSync('netstat -ano', { encoding: 'utf8', windowsHide: true })
      if (out.includes(':' + port) && out.includes('LISTENING')) {
        return true
      }
    } catch (e) {}
    sleep(1000)
  }
  return false
}

module.exports = {
  root,
  logDir,
  sleep,
  startNpmDetached,
  waitPort
}
