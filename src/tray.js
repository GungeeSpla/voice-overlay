// タスクトレイのアイコン。Node.js だけでは出せないので、Windows 標準の PowerShell に任せる
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readAsset } from './assets.js';
import { log } from './log.js';

// 標準入力が閉じたら (= voice-overlay が終わったら) アイコンを消して終わる
const SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$image = New-Object System.IO.MemoryStream(, [Convert]::FromBase64String($env:VOICE_OVERLAY_ICON))
$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.Icon = [System.Drawing.Icon]::FromHandle((New-Object System.Drawing.Bitmap($image)).GetHicon())
$tray.Text = 'Discordオーバーレイを1つのURLで済ませるやつ'
$tray.ContextMenuStrip = New-Object System.Windows.Forms.ContextMenuStrip
$tray.ContextMenuStrip.Items.Add('設定画面を開く').add_Click({ [Console]::Out.WriteLine('open') })
$tray.ContextMenuStrip.Items.Add('終了').add_Click({ [Console]::Out.WriteLine('quit') })
$tray.add_MouseClick({ if ($_.Button -eq 'Left') { [Console]::Out.WriteLine('open') } })
$tray.Visible = $true
$closed = [Console]::OpenStandardInput().ReadAsync((New-Object byte[] 1), 0, 1)
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 300
$timer.add_Tick({ if ($closed.IsCompleted) { [System.Windows.Forms.Application]::Exit() } })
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
}
