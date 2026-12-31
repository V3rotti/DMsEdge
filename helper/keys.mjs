// Drückt eine Tastenkombination in Windows. Damit blättert iCUE zur nächsten Seite, denn ein
// Widget selbst kann das nicht.
import { spawn } from 'node:child_process';

// Die linken Tasten, so wie eine echte Tastatur sie meldet.
const MODIFIERS = { ctrl: 0xA2, alt: 0xA4, shift: 0xA0, win: 0x5B };
const NAMED = { left: 0x25, up: 0x26, right: 0x27, down: 0x28, pageup: 0x21, pagedown: 0x22, home: 0x24, end: 0x23, space: 0x20, tab: 0x09 };
// Diese Tasten braucht Windows mit dem Zusatz "erweitert", sonst gelten sie als Ziffernblock.
const EXTENDED = new Set([0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x5B]);

export function parseHotkey(text) {
  return String(text).toLowerCase().split('+').map(part => {
    const name = part.trim();
    const f = /^f([1-9]|1\d|2[0-4])$/.exec(name);
    const code = MODIFIERS[name] ?? NAMED[name] ?? (f ? 0x6F + Number(f[1]) : /^[a-z0-9]$/.test(name) ? name.toUpperCase().charCodeAt(0) : null);
    if (code === null) throw new Error(`Unknown key "${name}" in pageHotkey`);
    return code;
  });
}

// PowerShell braucht fast zwei Sekunden zum Starten, deshalb bleibt ein Prozess bereit.
let shell = null;
let waiting = [];

export function prepareKeys() {
  if (shell) return shell;
  const child = shell = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '-'],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  const fail = () => {
    if (shell === child) shell = null;
    waiting.splice(0).forEach(w => w.reject(new Error('Could not press the page hotkey')));
  };
  child.on('error', fail);
  child.on('exit', fail);
  child.stdin.on('error', fail);
  child.stdout.on('data', data => {
    for (const _ of String(data).matchAll(/done/g)) waiting.shift()?.resolve(null);
  });
  child.stdin.write(`Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class K { [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra); [DllImport("user32.dll")] public static extern byte MapVirtualKey(uint code, uint type); }'\n`);
  return child;
}

export function stopKeys() {
  shell?.kill();
}

export function pressHotkey(text) {
  const keys = parseHotkey(text);
  const event = (code, up) => `[K]::keybd_event(${code},[K]::MapVirtualKey(${code},0),${(EXTENDED.has(code) ? 1 : 0) | (up ? 2 : 0)},[UIntPtr]::Zero)`;
  const line = [
    ...keys.map(code => event(code, false)),
    'Start-Sleep -Milliseconds 40',
    // Loslassen in umgekehrter Reihenfolge.
    ...[...keys].reverse().map(code => event(code, true)),
    "[Console]::Out.WriteLine('done')"
  ].join('; ');
  const child = prepareKeys();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => child.kill(), 7000);
    waiting.push({
      resolve: value => { clearTimeout(timer); resolve(value); },
      reject: error => { clearTimeout(timer); reject(error); }
    });
    child.stdin.write(`${line}\n`);
  });
}
