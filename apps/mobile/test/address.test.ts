import assert from 'node:assert/strict';
import { test } from 'node:test';
import { serverAddress } from '../src/lib/address';

const base = (input: string) => {
  const result = serverAddress(input);
  return 'base' in result ? result.base : null;
};

test('a server address is understood the way people type it', () => {
  assert.equal(base('frog.example.com'), 'https://frog.example.com');
  assert.equal(base(' https://frog.example.com/ '), 'https://frog.example.com');
  assert.equal(base('HTTPS://Frog.Example.com/notes//'), 'https://frog.example.com/notes');
  assert.equal(base('frog.example.com:8443'), 'https://frog.example.com:8443');
  for (const nothing of ['', '   ', 'https://', 'ftp://frog.example.com', 'javascript://alert', 'not a server']) assert.equal(base(nothing), null, nothing);
});

test('a server in the own network needs no certificate', () => {
  for (const host of ['localhost:8787', '127.0.0.1:8787', '10.0.2.2:8787', '192.168.1.10:8787', '172.20.0.3', '100.101.102.103:8787', 'nas:8787', 'frog.local', 'frog.home.arpa', '[::1]:8787', '[fd12::7]:8787']) {
    assert.equal(base(host), `http://${host}`, host);
    assert.equal(base(`http://${host}`), `http://${host}`, host);
    assert.equal(base(`https://${host}`), `https://${host}`, host);
  }
});

test('a token never travels through the internet unencrypted', () => {
  for (const host of ['frog.example.com', '8.8.8.8', '172.32.0.1', '100.128.0.1', '10.example.com', '192.168.1.10.example.com', 'local.example.com', '[2001:db8::1]']) {
    const result = serverAddress(`http://${host}`);
    assert.ok('problem' in result && result.problem.includes('https://'), host);
    assert.ok(base(host)?.startsWith('https://'), host);
  }
});
