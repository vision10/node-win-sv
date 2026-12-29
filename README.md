[![npm version](https://badge.fury.io/js/win-sv.svg)](https://badge.fury.io/js/win-sv)
[![CI](https://github.com/vision10/node-win-sv/actions/workflows/ci.yml/badge.svg)](https://github.com/vision10/node-win-sv/actions/workflows/ci.yml)

# win-sv

Run a Node.js script (or any executable) as a native Windows service.

- **Service**: install, start, stop, restart, refresh and uninstall services, hosted by [winsv](https://github.com/vision10/winsv), a small native wrapper that reads the configuration format of WinSW v3.
- **No watchdog process**: crashes are handled by the Windows service manager itself (the "Recovery" tab of a service), configured with `onfailure`.
- **Logs**: read or follow the output of the service.
- **Any service**: list, query, start and stop the services of the machine by name.
- **Processes** and **event log** helpers.
- **Zero dependencies**, a CLI, CommonJS and ES module entry points, TypeScript types.

Requires Windows and Node.js 18.3 or newer. Nothing else has to be installed: no .NET.

## Installation

    npm install win-sv

## Usage

```js
const { Service } = require('win-sv');   // or: import { Service } from 'win-sv';

const svc = new Service({
  id: 'HelloWorld',                       // service name
  script: 'C:\\path\\to\\helloworld.js',
  // optional
  name: 'Hello World',                    // display name
  description: 'Server powered by Node.js.',
  onfailure: [{ action: 'restart', delay: 10 }],
});

await svc.install({ start: true });
```

### Administrator rights

Installing, starting, stopping and removing a service need administrator rights. From a normal terminal each of those calls shows one UAC prompt. `install({ start: true })` and `uninstall()` of a running service do their two steps behind a single prompt. Run from an elevated terminal to see none, or pass `noElevate` to fail instead of prompting.

Whether elevation is needed is decided from exit codes and from the rights of the process, never from the text of an error message, so it works whatever the display language of Windows.

### How it works

`install()` creates a folder (by default `daemon`, next to the script) containing:

- `<id>.exe`: a copy of the wrapper (winsv), the process Windows actually runs as the service. A 32-bit Node.js gets the 32-bit wrapper, which is what a 32-bit Windows needs.
- `<id>.xml`: its configuration, generated from the options below
- `<id>.out.log`, `<id>.err.log`: the output of your script, and `<id>.wrapper.log`

Keep that folder for as long as the service is installed. `uninstall(true)` removes it.

### Stopping gracefully

When the service is stopped, your script receives Ctrl+C, which Node.js reports as `SIGINT`. It then has `stoptimeout` (15 seconds by default) to finish before it is killed.

```js
process.on('SIGINT', async () => {
  await server.close();
  process.exit(0);
});
```

### Options

Only `id` (or `name`) and `script` (or `execPath`) are required.

```js
{
  id: 'HelloWorld',            // service name, defaults to `name`
  name: 'Hello World',         // display name
  description: '',

  script: 'C:/app/server.js',
  scriptOptions: ['--port=9000'],        // arguments for the script
  execPath: 'C:/tools/node.exe',         // defaults to the node.exe running the install
  execOptions: ['--max-old-space-size=4096'], // arguments for the executable, alias: nodeOptions
  cwd: 'C:/app',                         // working directory, defaults to the script directory
  env: { HOME: process.env.USERPROFILE }, // or [{ name: 'HOME', value: '...' }]
  depend: ['Eventlog'],                  // services that must be running first

  winswDest: 'C:/different/path',        // where the wrapper folder goes, defaults to the script directory
  winswDir: 'service',                   // name of the wrapper folder, default: 'daemon'
  wrapperExe: 'C:/tools/wrapper.exe',    // another wrapper executable, see "Using another wrapper"

  // what Windows does when the script exits with an error, at most 3, the last one repeats
  onfailure: [
    { action: 'restart', delay: 10 },    // delay in seconds, or '10 sec', '5 min', '1 hour'
    { action: 'restart', delay: 60 },
    { action: 'none' },                  // 'restart' | 'reboot' | 'none'
  ],
  resetfailure: 3600,                    // seconds without failure before the count resets, default 1 day

  logpath: 'C:/logs',                    // default: the wrapper folder
  log: {
    mode: 'roll-by-size',                // 'append' (default) | 'reset' | 'none' | 'roll-by-size' | 'roll-by-time' | 'roll-by-size-time'
    sizeThreshold: 10240,                // KB, roll-by-size and roll-by-size-time
    keepFiles: 8,                        // roll-by-size; for the time based modes, how many dated files are kept (default: all)
    pattern: 'yyyyMMdd',                 // roll-by-time and roll-by-size-time
    autoRollAtTime: '00:00:00',          // roll-by-size-time
    combine: false,                      // true: the errors go to the same file as the output
    timestamp: false,                    // true or a format ('yyyy-MM-dd HH:mm:ss'): a date in front of each line
    rollOnStart: false,                  // true: the size based modes start a new file each time the service starts
    wrapper: true,                       // false: no <id>.wrapper.log
  },

  startmode: 'automatic',                // 'automatic' (default) | 'manual' | 'disabled'
  delayedAutoStart: false,
  priority: 'normal',                    // 'idle' | 'belownormal' | 'normal' | 'abovenormal' | 'high' | 'realtime'
  stoptimeout: 15,                       // seconds given to the script to exit before it is killed

  logOnAs: 'LocalService',               // account running the service, see "Service account"

  // less common
  securityDescriptor: '',                // SDDL
  stoparguments: ['stop'],               // run the executable with these arguments to stop gracefully
  stopexecutable: 'C:/app/stop.cmd',
  startarguments: [],
  prestart: { executable: '', arguments: [], stdoutPath: '', stderrPath: '' }, // also poststart, prestop, poststop
  preshutdown: false,
  preshutdownTimeout: 180,
  autoRefresh: true,
  interactive: false,
  keepDetached: false,                   // true: processes started detached (and unref'd) are not stopped with the service
  healthCheck: 'http://127.0.0.1:3000/health', // see "Failures and restarts"
}
```

Arguments given as an array are quoted for you; a string is used as written. The wrapper expands `%NAME%` environment variables found in any value.

See the [winsv README](https://github.com/vision10/winsv#configuration) for details on each setting.

### Failures and restarts

Nothing in this package restarts your script: the wrapper tells Windows that the service failed and Windows applies `onfailure`.

| What happens | For Windows | What follows |
|---|---|---|
| `stop()`, `restart()`, Windows shutting down | a normal stop | nothing |
| the script exits with code 0 | a normal stop | nothing: the service stays stopped |
| the script exits with another code, or is killed | a failure | the `onfailure` actions |
| the health check fails several times in a row | a failure | the script is stopped, then the `onfailure` actions |

- **Without `onfailure` a failed service stays stopped.** That includes a service stopped by its health check.
- With three actions, Windows uses the first for the first failure, the second for the next one and the last for every failure after that: delays of 5, 30 and 120 seconds restart quickly once and then slow down.
- The count of failures goes back to zero after `resetfailure` without one.

A script can be alive and of no use: a blocked event loop, a deadlock, a connection pool that never recovers. Windows only sees a running process. `healthCheck` makes the wrapper ask the script at an interval, and stop it as a failure when it stops answering:

```js
healthCheck: {
  url: 'http://127.0.0.1:3000/health', // healthy when a GET is answered with a 2xx status (http only)
  // tcp: 'localhost:5432',            // or: the connection is accepted
  // port: 3000,                       // the same on 127.0.0.1
  // executable: 'curl.exe', arguments: ['-fsS', 'https://localhost/health'], // or: a command that exits with 0
  interval: 30,                        // seconds between two checks, default 30
  timeout: 5,                          // seconds a check may take, default 5
  failures: 3,                         // failed checks in a row that make a failure, default 3
  startDelay: 60,                      // seconds before the first check, default: one interval
},
onfailure: [{ action: 'restart', delay: 10 }],
```

A string is a short form: `healthCheck: 'http://127.0.0.1:3000/health'` or `healthCheck: 'localhost:5432'`; a number is a port on 127.0.0.1. Prefer `url` for a server: a script whose event loop is blocked still accepts connections, so `tcp` does not notice. A script without a port can use a command, for example one that checks how old a file written by the script is. Each failed check is written to `<id>.wrapper.log` with its reason.

### Service account

A service runs as LocalSystem unless `logOnAs` says otherwise.

```js
logOnAs: 'LocalService'                  // or 'NetworkService': built-in accounts, no password
logOnAs: { domain: 'corp', account: 'gmsa$' }  // group managed service account, no password

// a user account: by default its password is asked for, in a Windows dialog, when the service is installed
logOnAs: { domain: 'corp', account: 'bob' }
logOnAs: { account: 'corp\\bob', prompt: 'console' }   // ask in the console instead
logOnAs: { prompt: 'dialog' }                          // ask for the user name too

// or give the password from your program, nothing is asked
logOnAs: { account: 'corp\\bob', password: process.env.SVC_PASSWORD, allowservicelogon: true }
```

- The account is given the "Log on as a service" right, which it needs. `allowservicelogon: false` leaves the rights of the account alone.
- `svc.install({ user, password })` sets the account for that installation only and replaces `logOnAs`.
- A password is **never written to the configuration file** and never appears on a command line: the wrapper reads it from its standard input.
- Do not keep the password in your source: read it from the environment or a secret store.

### Examples

These are the [examples of the winsv README](https://github.com/vision10/winsv#examples), written as options. Each comment names the element of `<id>.xml` the option writes, so a configuration written by hand, for winsv or WinSW, can be turned into options. To see the file an object produces without installing anything:

```js
const { generateXml } = require('win-sv');
console.log(generateXml(options));
```

or `win-sv xml --config service.json`.

#### A Node.js script with its own environment

```js
new Service({
  id: 'MyApp',                                  // <id>
  name: 'My application',                       // <name>
  description: 'Serves the shop on port 8080',  // <description>
  execPath: 'C:\\Program Files\\nodejs\\node.exe', // <executable>, default: the node.exe running the install
  execOptions: ['--max-old-space-size=4096'],   // <arguments>: execOptions, then script, then scriptOptions
  script: 'C:\\apps\\myapp\\server.js',
  scriptOptions: ['--port=8080'],
  cwd: 'C:\\apps\\myapp',                       // <workingdirectory>, default: the folder of the script
  env: {                                        // <env name="" value=""/>, one per variable
    NODE_ENV: 'production',
    DATA_DIR: '%BASE%\\data',                   // %BASE% is the wrapper folder, expanded by the wrapper
  },
  priority: 'belownormal',                      // <priority>
  stoptimeout: 30,                              // <stoptimeout>30 sec</stoptimeout>
});
```

#### Another program than Node.js

```js
new Service({
  id: 'Worker',
  execPath: 'python',                           // a bare name is looked up on PATH by the service
  scriptOptions: ['-u', 'C:\\apps\\worker\\main.py'], // <arguments>, used as they are when there is no script
  cwd: 'C:\\apps\\worker',
});
```

#### Restarts after a crash

```js
onfailure: [                                    // <onfailure action="" delay=""/>, at most 3
  { action: 'restart', delay: 5 },              // delay="5 sec"
  { action: 'restart', delay: 30 },
  { action: 'restart', delay: '2 min' },        // a string is written as it is
],
resetfailure: '1 hour',                         // <resetfailure>
```

Quickly the first time, then more slowly. To restart twice and then leave it stopped, end with `{ action: 'none' }`; a single action can be written as a string, `onfailure: 'restart'`.

#### A hung process

```js
healthCheck: { tcp: '127.0.0.1:5432', interval: '1 min' }, // <healthcheck><tcp/><interval/></healthcheck>
onfailure: [{ action: 'restart', delay: 10 }],
```

```js
healthCheck: {
  executable: 'curl.exe',                       // <executable>
  arguments: ['-fsS', 'https://localhost:8443/health'], // <arguments>
  timeout: 10,                                  // <timeout>10 sec</timeout>
  startDelay: '2 min',                          // <startdelay>
},
```

See [Failures and restarts](#failures-and-restarts) for the `url` probe and the defaults.

#### Starting and the services it needs

```js
startmode: 'automatic',                         // <startmode>: 'automatic' | 'manual' | 'disabled' | 'boot' | 'system'
delayedAutoStart: true,                         // <delayedAutoStart>
depend: ['Tcpip', 'MSSQLSERVER'],               // <depend>, one per service; a string 'Tcpip,MSSQLSERVER' works too
```

#### The account it runs as

```js
logOnAs: 'LocalService',                        // <serviceaccount><username>NT AUTHORITY\LocalService</username>
logOnAs: { account: 'corp\\svc-myapp' },        // <username>corp\svc-myapp</username><prompt>dialog</prompt>
```

A `<password>` element is never written: give `password` in `logOnAs` or `install({ user, password })`, and it is passed to the wrapper on its standard input. See [Service account](#service-account).

#### A program stopped by a command

```js
new Service({
  id: 'nginx',
  execPath: 'C:\\nginx\\nginx.exe',             // <executable>
  startarguments: ['-p', 'C:\\nginx'],          // <startarguments>
  stoparguments: ['-p', 'C:\\nginx', '-s', 'quit'], // <stoparguments>
});
```

With `stoparguments`, the start command line goes to `<startarguments>` instead of `<arguments>`: either `startarguments`, or what `execOptions`, `script` and `scriptOptions` would have written. When another program does the stop, name it in `stopexecutable`; it is written only together with `stoparguments`:

```js
stopexecutable: 'C:\\apps\\myapp\\stop.cmd',    // <stopexecutable>
stoparguments: ['%SERVICE_PID%'],               // the id of the process started by the service
```

#### Commands before and after

```js
prestart: {                                     // <prestart>; also poststart, prestop, poststop
  executable: 'C:\\apps\\myapp\\migrate.cmd',   // required
  stdoutPath: '%BASE%\\migrate.log',
},
poststop: {
  executable: 'powershell.exe',
  arguments: ['-NoProfile', '-File', 'C:\\apps\\myapp\\cleanup.ps1'],
  stderrPath: '%BASE%\\cleanup.err.log',
},
```

#### Logs

```js
logpath: 'D:\\logs\\myapp',                     // <logpath>
log: {                                          // <log mode="roll-by-size-time">
  mode: 'roll-by-size-time',
  sizeThreshold: 51200,                         // <sizeThreshold>, KB
  pattern: 'yyyyMMdd',                          // <pattern>
  autoRollAtTime: '00:00:00',                   // <autoRollAtTime>
  keepFiles: 30,                                // <keepFiles>
  combine: true,                                // <combine>
  timestamp: 'yyyy-MM-dd HH:mm:ss',             // <timestamp>
  wrapper: false,                               // <wrapper>
},
```

`log: 'reset'` is short for `log: { mode: 'reset' }`. `roll-by-size` always writes `sizeThreshold` and `keepFiles`, and the time based modes `pattern`, with the defaults when they are not given. The winsv mode `roll` has no option.

#### Who may start and stop it

```js
// the defaults of Windows, plus: every signed-in user may start, stop and query it
securityDescriptor: 'D:(A;;CCLCSWRPWPDTLOCRRC;;;SY)(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;BA)(A;;CCLCSWLOCRRC;;;IU)(A;;CCLCSWLOCRRC;;;SU)(A;;CCLCSWRPWPLO;;;AU)',
```

#### Shutdown of Windows, desktop, detached processes

```js
preshutdown: true,                              // <preshutdown>
preshutdownTimeout: '3 min',                    // <preshutdownTimeout>
keepDetached: true,                             // <keepDetached>
autoRefresh: false,                             // <autoRefresh>; with false, changes apply only on svc.refresh()
interactive: true,                              // <interactive>, LocalSystem only
```

### Methods

Every method returns a Promise unless noted.

```js
await svc.install({ start, overwrite, noElevate, user, password });
await svc.uninstall({ removeFiles, force, noElevate, noWait }); // stops the service first if needed
await svc.start([noElevate][, noWait]);
await svc.stop([force][, noElevate][, noWait]);
await svc.restart([noElevate][, force]);
await svc.refresh([options][, noElevate]);  // apply changed options without reinstalling
await svc.status();       // 'NonExistent' | 'Inactive (stopped)' | 'Active (running)' | 'Active (starting)' | ...
await svc.isInstalled();  // boolean
await svc.isRunning();    // boolean
await svc.selfRestart();  // restart, callable from inside the service itself
await svc.customize(output, manufacturer);   // WinSW only, see "Using another wrapper"

await svc.logs();                            // last 100 lines of the script output
await svc.logs({ type: 'err', lines: 20 });  // type: 'out' | 'err' | 'wrapper'
svc.logFile('out');                          // path of the current log file, or undefined (not a Promise)
const watcher = svc.watchLogs('out', text => process.stdout.write(text)); // follow, then watcher.close()
```

- `install` always rewrites the configuration file; `overwrite` also replaces an existing wrapper executable.
- `uninstall` removes the Windows service. `removeFiles` also deletes the wrapper, its configuration and logs, never your application.
- `uninstall(removeFiles, forceStop, noElevate, noWait)` is still accepted.
- Failures reject with an `Error` carrying the wrapper's message; `code` is its exit code, usually a [Windows error code](https://learn.microsoft.com/windows/win32/debug/system-error-codes) (`5` access denied, `1060` service does not exist, `1073` service already exists, `1223` UAC prompt declined...).

### Events

```js
svc.on('install', output => {});
svc.on('start', output => {});
svc.on('stop', output => {});
svc.on('restart', output => {});   // also emitted by selfRestart
svc.on('refresh', output => {});
svc.on('status', status => {});
svc.on('uninstall', output => {});
svc.on('customize', output => {});
svc.on('invalidinstallation', error => {}); // the wrapper files are missing
```

## CLI

```console
win-sv install --script C:\app\server.js --id MyApp --restart-delay 10 --start -- --port=9000
win-sv status --script C:\app\server.js --id MyApp
win-sv logs --script C:\app\server.js --id MyApp --follow
win-sv uninstall --script C:\app\server.js --id MyApp --remove-files
win-sv list spool
```

Commands: `install`, `uninstall`, `start`, `stop`, `restart`, `status`, `logs`, `list` and `xml` (print the generated configuration). `--config service.json` loads any option listed above from a JSON or JS file. Run `win-sv --help` for everything.

Use the same `--script`, `--id` (and `--dest` if used) for every command, they locate the wrapper folder.

`--user LocalService` or `--user DOMAIN\name` sets the account. A user account asks for its password when installing, unless `--password` or, better, the `WIN_SV_PASSWORD` environment variable provides it.

## Services

Any service of the machine, by its name (not its display name).

```js
const { services } = require('win-sv');

await services.get('Spooler');
// { name: 'Spooler', displayName: 'Print Spooler', description: '...', state: 'running', startMode: 'automatic',
//   pid: 4312, account: 'LocalSystem', path: 'C:\\WINDOWS\\System32\\spoolsv.exe', exitCode: 0 }
await services.get('nope');           // undefined

await services.list();                // every service, sorted by name
await services.list('print');         // text in the name or display name, a RegExp, or a function

await services.start('Spooler');      // waits; does nothing when already running
await services.stop('Spooler');       // also stops the services depending on it; does nothing when already stopped
await services.restart('Spooler');    // one UAC prompt for both steps
```

`state` is one of `running`, `stopped`, `start-pending`, `stop-pending`, `paused`, `pause-pending`, `continue-pending`. `start`, `stop` and `restart` reject with code `1060` when the service does not exist, and ask for elevation when the current process may not control the service.

## Processes

```js
const win = require('win-sv');

await win.process.list();                 // every process
await win.process.list('node');           // text in the name, a RegExp, or a function
await win.process.list('node', true);     // verbose: adds sessionName, status, user, cpuTime, windowTitle (slow)
// [{ name: 'node.exe', pid: 57516, ppid: 4120, sessionId: 1, memory: 41736000,
//    path: 'C:\\Program Files\\nodejs\\node.exe', commandLine: '...', startTime: '2026-01-31T10:20:30.0000000Z' }]

await win.process.kill(pidOrName[, force]);       // taskkill
await win.process.kill(pidOrName, filter, force); // with a taskkill filter, e.g. 'STATUS eq NOT RESPONDING'
```

- `memory` is in bytes. The list is read from WMI; if that fails `tasklist` is used instead and `ppid`, `path`, `commandLine` and `startTime` are missing. `{ source: 'tasklist' }` or `{ source: 'wmi' }` forces one.
- Killing by name can end several processes.
- A forced kill of a process the current user has no rights on is retried elevated (UAC prompt).
- `process.start`, `stop` and `restart` are the same functions as in `services`.

## Event logging

```js
const { EventLogger } = require('win-sv');

const log = new EventLogger('My App');             // APPLICATION log
const sys = new EventLogger('My App System', true); // SYSTEM log
const same = new EventLogger({ source: 'My App System', isSystem: true });

await log.registerEventSource(); // once, needs elevation

await log.info('Info log.'[, code]);
await log.warn('Warn log!'[, code]);
await log.error('Something went wrong.'[, code]);
await log.success('It worked.'[, code]);
```

- Uses `eventcreate`. `code` is the event id, from 1 to 1000 (default 1000).
- A new source has to be registered by an administrator. Call `registerEventSource()` once (UAC prompt); afterwards writing to the APPLICATION log needs no elevation. Writing to the SYSTEM log always does.
- A source name belongs to one log: the same name cannot be used for both APPLICATION and SYSTEM.
- A service running as LocalSystem is already elevated and needs none of this.

## PowerShell

Service and process queries, and the UAC prompts shown by this package, go through PowerShell. PowerShell 7 (`pwsh`) is used when it is installed, from its default location or from `PATH`; otherwise Windows PowerShell 5.1, where Windows still ships it. Set `WIN_SV_POWERSHELL` to the path of the executable to choose it yourself.

The process started as administrator is never a `pwsh` found through `PATH`, only one from the default location, from `WIN_SV_POWERSHELL`, or Windows PowerShell. The service commands themselves (`install`, `start`, `stop`...) do not need PowerShell.

### Known issue: elevation blocked by Microsoft Defender

A UAC prompt of this package starts a hidden, elevated PowerShell with its script as an encoded command. Microsoft Defender scores such command lines with a machine-learning model and now and then blocks one before the prompt is shown. Whether it does depends on the text of the command, so the same call with other arguments goes through.

- What you see: the call rejects with `This command cannot be run due to the error: Access is denied.` and no prompt appears. Defender may show a notification naming `Trojan:Win32/Commando.C!ml` or `!#SLF:CMD_HSTR:General.ML.B`, and logs the command line in the event log `Microsoft-Windows-Windows Defender/Operational` (events 1116 and 1117).
- What is affected: `services.start`, `stop` and `restart`, a forced `process.kill`, `EventLogger.registerEventSource()`, the helpers `cmd.elevate`, `cmd.elevateAll` and `cmd.admin`, uninstalling a running service, and `npm run test:acceptance`.
- What is not: installing, starting and stopping a `Service`. The wrapper asks for administrator rights itself, without PowerShell.
- Until this is fixed: run from an elevated terminal, where nothing has to be elevated.

## The wrapper: winsv

Windows cannot run a script as a service directly: a service has to be a program that talks to the service manager. That program is [winsv](https://github.com/vision10/winsv), a small wrapper written in Rust for this package. Each service gets its own copy, which starts your script, writes its output to the log files, passes on the stop request and tells Windows when the script has failed.

- One executable of about 500 KB, with no .NET and no runtime to install. The 64-bit and 32-bit builds of v0.2.0 are bundled; nothing is downloaded when you install the package or a service.
- The wrapper and your script live and die together: neither can be left running without the other.
- The password of a service account never appears on a command line.
- It reads the configuration format of WinSW v3. A few WinSW settings are not supported, see [Differences from WinSW](https://github.com/vision10/winsv#differences-from-winsw).

winsv does not need Node.js or this package. To host any program as a service, copy `winsv.exe` under the name of your service, put an XML file with the same name next to it and run `MyApp.exe install`; see the [winsv README](https://github.com/vision10/winsv#readme).

## Using another wrapper

The executable copied for each service can be replaced, per service with the `wrapperExe` option or globally with the `WIN_SV_EXE` environment variable. A replacement has to read the same configuration file and answer the same commands; `tests/acceptance/wrapper.js` states that contract and checks it:

```console
set WIN_SV_EXE=C:\path\to\wrapper.exe
npm run test:acceptance
```

### WinSW

[WinSW](https://github.com/winsw/winsw) v3, which this package bundled before, still works as a wrapper: download `WinSW-net461.exe` or `WinSW-x64.exe` and name it in `wrapperExe`. A wrapper that is not winsv is driven like WinSW, which changes a few things:

- The options `download` (files fetched before the service starts), `beeponshutdown` and the method `customize()` work. winsv does not have them.
- `healthCheck`, `keepDetached` and the `log` options `combine`, `timestamp`, `rollOnStart`, `wrapper` and `keepFiles` for the time based modes are ignored.
- The password of a service account is passed on the command line of the wrapper while the service is being installed, where other processes of the machine can read it for that moment.
- The account is given the "Log on as a service" right only with `allowservicelogon: true`.
- The .NET build needs .NET Framework 4.6.1 or newer.

A service installed by an earlier version keeps its copy of WinSW and keeps working. `install({ overwrite: true })` replaces the copy with winsv; stop the service first, a running executable cannot be replaced.

## Tests

```console
npm test                 # unit tests: nothing is installed, no administrator rights needed
npm run test:acceptance  # installs, crashes, restarts and removes real services (one UAC prompt)
```

The acceptance tests are in two files, run them separately with `npm run test:acceptance -- wrapper` or `-- library`:

- `tests/acceptance/wrapper.js`: what the wrapper executable must do, without going through this package
- `tests/acceptance/library.js`: this package end to end, which doubles as a complete usage example

## Upgrading from 0.x

See [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE). Bundles [winsv](https://github.com/vision10/winsv) v0.2.0 (64-bit and 32-bit builds), also MIT, see `bin/winsv.LICENSE.txt`.
