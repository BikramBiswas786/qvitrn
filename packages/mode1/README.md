# @qvitrn/mode1

Desktop sender for the Mode 1 hash lock.

```
npm install -g @qvitrn/mode1
qvitrn-desk --account account-user --passphrase-file ./pass.txt
```

The next secret is written to the operating-system keychain before a proof can start. macOS uses `security`. Windows uses the PasswordVault. Linux uses `secret-tool`. If that store is absent, the same secret is written to a mode 0600 file. The AES-256-GCM backup is sealed in the same step. A failed store exits 2 and does not broadcast.

Node 22 or newer.
