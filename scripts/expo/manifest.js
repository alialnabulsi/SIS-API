'use strict';

const { createCipheriv, createDecipheriv, createHmac, randomBytes } = require('node:crypto');
const { link, mkdir, readFile, rm, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { assertSeed } = require('./database');

const seed = 'balamandian-expo-v1';

function derive(key, label) {
  return createHmac('sha256', key).update(seed + '/' + label, 'utf8').digest();
}

function decodeKey(value, name) {
  assertSeed(value && /^[A-Za-z0-9_-]{43}$/.test(value),
    name + ' must be a base64url encoding of 32 random bytes.');
  const key = Buffer.from(value, 'base64url');
  assertSeed(key.length === 32 && key.toString('base64url') === value, name + ' is malformed.');
  return key;
}

function passwordFor(account, roots) {
  const root = roots[account.operatorOnly ? 'operator' : 'member'];
  return 'Ex!7-' + derive(root, 'password/' + account.seedId).toString('base64url');
}

function manifestKey(root, audience) {
  return derive(root, 'manifest/' + audience);
}

function aad(audience) {
  return Buffer.from(seed + '/' + audience + '/1', 'utf8');
}

function encryptManifest(payload, key) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(aad(payload.audience));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  return {
    version: 1, seed, audience: payload.audience, cipher: 'aes-256-gcm',
    nonce: nonce.toString('base64url'), tag: cipher.getAuthTag().toString('base64url'),
    ciphertext: ciphertext.toString('base64url'),
  };
}

function decryptManifest(envelope, key, audience) {
  assertSeed(envelope.version === 1 && envelope.seed === seed &&
    envelope.audience === audience && envelope.cipher === 'aes-256-gcm', 'Unexpected manifest format.');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.nonce, 'base64url'),
    { authTagLength: 16 });
  decipher.setAAD(aad(audience));
  decipher.setAuthTag(Buffer.from(envelope.tag, 'base64url'));
  return JSON.parse(Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, 'base64url')), decipher.final(),
  ]).toString('utf8'));
}

async function prepareManifests(directory, database, roots, accounts, dryRun) {
  const staged = [];
  async function discard() {
    await Promise.allSettled(staged.map(({ temporary }) => rm(temporary, { force: true })));
  }
  try {
    if (!dryRun) await mkdir(directory, { recursive: true, mode: 0o700 });
    for (const audience of ['member', 'operator']) {
      const key = manifestKey(roots[audience], audience);
      const target = join(directory, audience === 'member' ? 'identities.json' : 'operator-identities.json');
      const payload = {
        version: 1, seed, audience, database,
        accounts: accounts.filter((account) => account.operatorOnly === (audience === 'operator')),
      };
      let previous;
      try {
        previous = await readFile(target, 'utf8');
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      if (previous !== undefined) {
        let prior;
        try {
          prior = decryptManifest(JSON.parse(previous), key, audience);
        } catch {
          assertSeed(false, 'Existing ' + audience + ' manifest cannot be opened with its configured key.');
        }
        assertSeed(prior.database === database && JSON.stringify(prior) === JSON.stringify(payload),
          'Existing ' + audience + ' manifest differs from the planned identities or academic identifiers.');
        continue;
      }
      if (!dryRun) {
        const temporary = target + '.' + randomBytes(12).toString('hex') + '.tmp';
        staged.push({ temporary, target });
        await writeFile(temporary, JSON.stringify(encryptManifest(payload, key), null, 2) + '\n',
          { flag: 'wx', mode: 0o600, flush: true });
      }
    }
  } catch (error) {
    await discard();
    throw error;
  }
  return {
    async publish() {
      for (const { temporary, target } of staged) await link(temporary, target);
    },
    discard,
  };
}

module.exports = { decodeKey, decryptManifest, manifestKey, passwordFor, prepareManifests };
