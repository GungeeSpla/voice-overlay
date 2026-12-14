// タスクトレイのアイコン。Node.js だけでは出せないので、Windows 標準の PowerShell に任せる
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readAsset } from './assets.js';
import { log } from './log.js';

// 標準入力に書いた行を通知に出す。閉じたら (= voice-overlay が終わったら) アイコンを消して終わる
const SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$image = New-Object System.IO.MemoryStream(, [Convert]::FromBase64String($env:VOICE_OVERLAY_ICON))
$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.Icon = [System.Drawing.Icon]::FromHandle((New-Object System.Drawing.Bitmap($image)).GetHicon())
$tray.Text = 'Discordオーバーレイを同じURLで済ませるやつ'
$tray.ContextMenuStrip = New-Object System.Windows.Forms.ContextMenuStrip
$tray.ContextMenuStrip.Items.Add('設定画面を開く').add_Click({ [Console]::Out.WriteLine('open') })
$tray.ContextMenuStrip.Items.Add('終了').add_Click({ [Console]::Out.WriteLine('quit') })
$tray.add_MouseClick({ if ($_.Button -eq 'Left') { [Console]::Out.WriteLine('open') } })
$tray.Visible = $true
$tray.add_BalloonTipClicked({ [Console]::Out.WriteLine('open') })
$reader = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [System.Text.Encoding]::UTF8)
$script:line = $reader.ReadLineAsync()
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 300
$timer.add_Tick({
  if (-not $script:line.IsCompleted) { return }
  if ($null -eq $script:line.Result) { [System.Windows.Forms.Application]::Exit(); return }
  $tray.ShowBalloonTip(10000, $tray.Text, $script:line.Result, 'None')
  $script:line = $reader.ReadLineAsync()
})
$timer.Start()
[System.Windows.Forms.Application]::Run()
$tray.Dispose()
`;

export function showTray({ onOpen, onQuit }) {
  const child = spawn('powershell', ['-NoProfile', '-Command', SCRIPT], {
    windowsHide: true,
    env: { ...process.env, VOICE_OVERLAY_ICON: readAsset('tray.png', 'base64') },
  });
  const actions = { open: onOpen, quit: onQuit };
  createInterface({ input: child.stdout }).on('line', (line) => actions[line]?.());
  child.stderr.on('data', (data) => log(`タスクトレイ: ${data}`));
  child.on('error', (error) => log(`タスクトレイにアイコンを表示できませんでした: ${error.message}`));
  child.on('exit', (code) => log(`タスクトレイのアイコンが終了しました (${code})`));
  child.stdin.on('error', (error) => log(`タスクトレイに通知を表示できませんでした: ${error.message}`));
  return { notify: (text) => child.stdin.write(`${text}\n`) };
}
