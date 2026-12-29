'use strict';

// How the package talks to winsv, the bundled wrapper: one command installs and starts, and the password
// travels on the standard input. Another wrapper is driven like WinSW.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const Service = require('../lib/service');
const winsw = require('../lib/winsw');
const cmd = require('../lib/cmd');
const { script, tmpDir, tag } = require('./helpers');

function recorded(t, config) {
  const dir = tmpDir(t);
  const wrapperExe = path.join(dir, 'winsv.exe');
  fs.writeFileSync(wrapperExe, 'stands for winsv, which is known by its option --password-stdin');
  const svc = new Service({ id: 'svc', script, winswDest: dir, wrapperExe, ...config });
  const calls = [];
  t.mock.method(cmd, 'run', async (file, args, options) => {
    calls.push(options.input === undefined ? args : [...args, { input: options.input }]);
    return 'done';
  });
  const events = [];
  for (const name of ['install', 'start']) { svc.on(name, () => events.push(name)) }
  return { svc, calls, events };
}

test('the bundled wrapper is winsv, another executable is driven like WinSW', t => {
  assert.equal(winsw.wrapperExe({}), process.env.WIN_SV_EXE ? path.resolve(process.env.WIN_SV_EXE) : winsw.WINSV_EXE);
  assert.equal(winsw.isWinSW(winsw.WINSV_EXE), false);
  const other = path.join(tmpDir(t), 'other.exe');
  fs.writeFileSync(other, 'another wrapper');
  assert.equal(winsw.isWinSW(other), true);
});

test('both builds of winsv are bundled, and the one matching Node.js is the default', () => {
  const bin = path.dirname(winsw.WINSV_EXE);
  assert.equal(path.basename(winsw.WINSV_EXE), process.arch === 'ia32' ? 'winsv-x86.exe' : 'winsv.exe');
  for (const name of ['winsv.exe', 'winsv-x86.exe']) {
    assert.equal(winsw.isWinSW(path.join(bin, name)), false, name);
    assert.ok(require('../package.json').files.includes('bin/' + name), name);
  }
});

test('a service that still runs a copy of WinSW is driven like WinSW until the copy is replaced', async t => {
  const { svc, calls } = recorded(t, { logOnAs: { account: 'corp\\bob', password: 'secret' } });
  fs.mkdirSync(svc.winswPath, { recursive: true });
  fs.writeFileSync(svc.exePath, 'the copy of WinSW made by an older version');
  await svc.install();
  await svc.install({ overwrite: true });
  assert.deepEqual(calls, [
    ['install', '--username', 'corp\\bob', '--password', 'secret'],
    ['install', '--username', 'corp\\bob', '--password-stdin', { input: 'secret\n' }],
  ]);
});

test('the password is given on the standard input, never on the command line', async t => {
  const { svc, calls } = recorded(t, { logOnAs: { account: 'corp\\bob', password: 'S3cret & <sharp>' } });
  await svc.install();
  await svc.install({ user: 'corp\\alice', password: '', noElevate: true });
  assert.deepEqual(calls, [
    ['install', '--username', 'corp\\bob', '--password-stdin', { input: 'S3cret & <sharp>\n' }],
    ['install', '--no-elevate', '--username', 'corp\\alice', '--password-stdin', { input: '\n' }],
  ]);
  assert.ok(!fs.readFileSync(svc.xmlPath, 'utf8').includes('S3cret'));
});

test('install and start are one command', async t => {
  const { svc, calls, events } = recorded(t);
  assert.equal(await svc.install({ start: true }), 'done');
  await svc.install();
  assert.deepEqual(calls, [['install', '--start'], ['install']]);
  assert.deepEqual(events, ['install', 'start', 'install']);
});

test('healthCheck is written as <healthcheck>', () => {
  const check = healthCheck => (/<healthcheck>([\s\S]*)<\/healthcheck>/.exec(winsw.generateXml({ id: 'svc', script, healthCheck })) || [])[1].replace(/\s+/g, '');
  assert.equal(check('http://127.0.0.1:3000/health'), '<url>http://127.0.0.1:3000/health</url>');
  assert.equal(check('localhost:5432'), '<tcp>localhost:5432</tcp>');
  assert.equal(check(3000), '<tcp>127.0.0.1:3000</tcp>');
  assert.equal(check({ port: 3000, interval: 10, timeout: '2 sec', failures: 5, startDelay: 60 }),
    '<tcp>127.0.0.1:3000</tcp><interval>10sec</interval><timeout>2sec</timeout><startdelay>60sec</startdelay><failures>5</failures>');
  assert.equal(check({ tcp: '[::1]:80', startDelay: 0 }), '<tcp>[::1]:80</tcp><startdelay>0sec</startdelay>');
  assert.equal(check({ executable: 'curl.exe', arguments: ['-fsS', 'https://localhost/a b'] }),
    '<executable>curl.exe</executable><arguments>-fsS"https://localhost/ab"</arguments>');
  assert.ok(!winsw.generateXml({ id: 'svc', script }).includes('healthcheck'));

  for (const wrong of [{}, { interval: 5 }, { url: 'http://a', port: 1 }, 'https://localhost/health', { url: 'localhost/health' },
    { tcp: 'localhost' }, { port: 70000 }, { port: '80' }, { port: 80, failures: 0 }, { port: 80, failures: 1.5 }]) {
    assert.throws(() => check(wrong), /healthCheck/, JSON.stringify(wrong));
  }
});

test('the options only winsv understands are written to the file', t => {
  const xml = winsw.generateXml({
    id: 'svc', script, keepDetached: true,
    log: { mode: 'roll-by-time', keepFiles: 7, combine: true, timestamp: 'HH:mm:ss', rollOnStart: true, wrapper: false },
  });
  for (const [name, value] of [['keepDetached', 'true'], ['keepFiles', '7'], ['combine', 'true'], ['timestamp', 'HH:mm:ss'], ['rollOnStart', 'true'], ['wrapper', 'false']]) {
    assert.equal(tag(xml, name), value, name);
  }
  const plain = winsw.generateXml({ id: 'svc', script, log: 'append' });
  assert.ok(!/keepDetached|combine|timestamp|rollOnStart|<wrapper>/.test(plain));
});
