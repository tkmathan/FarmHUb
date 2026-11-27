import { execFile } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { createInterface } from 'node:readline/promises';
import { promisify } from 'node:util';
import { isPrivateDevelopmentAddress } from '../backend/src/auth/request-security.js';

const run = promisify(execFile);

export async function discoverAdapters() {
  if (process.platform !== 'win32') return null;
  try {
    // Match the Windows driver class flags to .NET's interface GUID. A driver
    // marked physical must also report an active Ethernet or Wi-Fi interface.
    const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', String.raw`
      $drivers = @{}
      $key = 'HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e972-e325-11ce-bfc1-08002be10318}'
      Get-ChildItem -LiteralPath $key -ErrorAction SilentlyContinue | Where-Object PSChildName -Match '^\d{4}$' |
        Get-ItemProperty -ErrorAction SilentlyContinue | ForEach-Object {
          if ($_.NetCfgInstanceId) { $drivers[$_.NetCfgInstanceId] = [int]$_.Characteristics }
        }
      if (!$drivers.Count) { exit 1 }
      $items = @([Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | ForEach-Object {
        $nic = $_
        $flags = $drivers[$nic.Id]
        foreach ($ip in $nic.GetIPProperties().UnicastAddresses) {
          if ($ip.Address.AddressFamily -eq 'InterNetwork' -and $ip.DuplicateAddressDetectionState -eq 'Preferred') {
            [pscustomobject]@{
              name = $nic.Name; description = $nic.Description; address = $ip.Address.IPAddressToString
              type = $nic.NetworkInterfaceType.ToString(); up = $nic.OperationalStatus -eq 'Up'
              physical = (($flags -band 7) -eq 4)
            }
          }
        }
      })
      ConvertTo-Json -InputObject $items -Compress
    `], { timeout: 8_000, windowsHide: true });
    return JSON.parse(stdout);
  } catch {
    return null;
  }
}

export async function selectLanAddress(adapters, { override, fallback = [], choose } = {}) {
  const candidates = (adapters ?? []).filter(({ address, physical, up, type, description }) =>
    physical && up && ['Wireless80211', 'Ethernet', 'GigabitEthernet', 'FastEthernetT', 'FastEthernetFx'].includes(type)
    && isPrivateDevelopmentAddress(address)
    && !/virtual|wsl|hyper-v|docker|vmware|vpn|tunnel|bluetooth/i.test(description ?? ''));
  if (override !== undefined) {
    const eligible = adapters === null ? fallback : candidates.map(({ address }) => address);
    if (isPrivateDevelopmentAddress(override) && eligible.includes(override)) return override;
    throw new Error('FARMDESK_LAN_HOST must identify an eligible local private IPv4 address.');
  }
  if (adapters === null) {
    throw new Error('Physical adapter discovery is unavailable. Identify your trusted adapter and set FARMDESK_LAN_HOST to its local private IPv4 address.');
  }
  const wifi = candidates.filter(({ type }) => type === 'Wireless80211');
  const preferred = wifi.length ? wifi : candidates;
  if (preferred.length === 1) return preferred[0].address;
  if (!preferred.length) throw new Error('No active physical Wi-Fi or Ethernet adapter has an eligible private IPv4 address.');
  const options = preferred.map(({ name, address }, index) => (index + 1) + '. ' + name + ' (' + address + ')');
  if (!choose) throw new Error('Several LAN addresses are equally suitable. Set FARMDESK_LAN_HOST to one of:\n' + options.join('\n'));
  const answer = await choose(options);
  if (!/^\d+$/.test(answer) || !preferred[Number(answer) - 1]) throw new Error('Select a listed LAN adapter.');
  return preferred[Number(answer) - 1].address;
}

export async function prompt(question, signal) {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await terminal.question(question, { signal })).trim();
  } finally {
    terminal.close();
  }
}

export async function lanAddress(signal) {
  const adapters = await discoverAdapters();
  return selectLanAddress(adapters, {
    override: process.env.FARMDESK_LAN_HOST,
    fallback: Object.values(networkInterfaces()).flat().filter(({ internal }) => !internal).map(({ address }) => address),
    choose: process.stdin.isTTY && process.stdout.isTTY
      ? (options) => prompt(options.join('\n') + '\nSelect a LAN adapter: ', signal)
      : undefined,
  });
}
