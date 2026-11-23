# Restore a Q-VITRN vault without the website

This is a recovery note for a Preview tool. It is not a security certification, not custody, and not a promise that a file stays available for years.

You need two files that you saved yourself:

- `vault-keys.json` — the key. Anyone with this file and the package can open the package.
- `file.qvault` — the sealed package. It does not contain the key.

Midnight Preview, if a hash was stored, holds that hash only. It cannot restore the file. A pin on one computer's IPFS node is not a second backup.

## Open with the offline bundle

The bundle `vault-offline-1.tgz` includes this note, the opener, and the libraries it needs. Check the checksum file, then:

```
tar -xzf vault-offline-1.tgz
cd vault-offline-1
node vault-open.mjs /path/to/vault-keys.json "/path/to/my file.qvault" /path/to/restored.bin
```

Node.js 20 or newer is required. The command does not use the network. If `restored.bin` already exists, the command stops unless you add `--force`. A wrong key or a changed package writes nothing.

From a checkout of this repository the same command is:

```
node scripts/vault-open.mjs vault-keys.json file.qvault restored.bin
```

That form needs the repository's installed dependencies.

## What is not a restore

A file over 8 MB on the website is a fingerprint only. The downloaded manifest does not contain the file and cannot be opened back into it. Keep the original file yourself.

## Keep the copies apart

Keep `vault-keys.json` and the `.qvault` in different places you control. Test a restore before you need it. Locking the website session only removes the key from that browser.
