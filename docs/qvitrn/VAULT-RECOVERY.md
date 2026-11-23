# Restore a Q-VITRN vault without the website

This is a recovery note for a Preview tool. It is not a security certification, not custody, and not a promise that a file stays available for years.

You need two files that you saved yourself:

- `vault-keys.json` — the key. Anyone with this file and the package can open the package.
- `file.qvault` — the sealed package. It does not contain the key.

Midnight Preview, if a hash was stored, holds that hash only. It cannot restore the file. A pin on one computer's IPFS node is not a second backup. Vercel is not a copy of the file. If the website is removed, these two files are still the vault.

## Open in any browser that already has the page

On `/midnight/vault`, import the package and `vault-keys.json`, then press Open. That read stays in the browser. The Recovery Lab page does not open a `.qvault`. Do not expect the site to work after it is gone unless you already saved the opener below.

## Open with the published script

Save `public/tools/open-vault.mjs` while you can, or take the same file from GitHub: `BikramBiswas786/qvitrn` path `public/tools/open-vault.mjs`. Check `open-vault.sha384` against the file you saved. Then, with Node.js 20 or newer:

```
npm i @noble/post-quantum@0.7.1 @noble/hashes@2.4.0 @noble/curves@1.9.1
node open-vault.mjs file.qvault vault-keys.json restored.bin
```

The script does not call the website. Argument order is package first, then the key. A wrong key writes nothing.

## Open with the offline bundle

The bundle `vault-offline-1.tgz` includes this note, a second opener, and the libraries it needs. Check the checksum file, then:

```
tar -xzf vault-offline-1.tgz
cd vault-offline-1
node vault-open.mjs /path/to/vault-keys.json "/path/to/my file.qvault" /path/to/restored.bin
```

That opener takes the key first, then the package. If `restored.bin` already exists, it stops unless you add `--force`.

From a checkout of this repository the same command is:

```
node scripts/vault-open.mjs vault-keys.json file.qvault restored.bin
```

That form needs the repository's installed dependencies.

## What is not a restore

A file over 8 MB on the website is a fingerprint only. The downloaded manifest does not contain the file and cannot be opened back into it. Keep the original file yourself.

The algorithms in the package are AES-256-GCM, ML-KEM-768, X25519, ML-DSA-65, and SLH-DSA-SHA2-128s. Carrying those names is not a certificate that the file is safe for a set number of years.

## Keep the copies apart

Keep `vault-keys.json` and the `.qvault` in different places you control. Test a restore before you need it. Locking the website session only removes the key from that browser.
