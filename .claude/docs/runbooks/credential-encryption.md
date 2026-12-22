# Runbook: encrypting saved Google, Zoho and Zoom connections

The app can keep each host's Google Calendar, Zoho Calendar and Zoom tokens encrypted: `Credential.key` becomes `{}` and `Credential.encryptedKey` holds the encrypted value. Every production step needs the owner's approval.

## What it protects
- **Protects:** a leaked database, or a backup taken after step E.
- **Does not protect:** against someone with Railway access, code running inside the app, or write access to the database. Tokens copied earlier stay valid until revoked.
- **Not covered:** Office 365, Stripe, HubSpot and every other app, the app client secrets in `App.keys`, and sign-in tokens in the `Account` table.
- **API v2** reads `key` directly. Do not run it against this database until it uses `@calcom/lib/crypto/credentialKey`.

## Settings
| Variable | Effect |
|---|---|
| `CALCOM_KEYRING_CREDENTIALS_K1` | The app can **read** encrypted rows |
| `CALCOM_KEYRING_CREDENTIALS_CURRENT=K1` | The app also **writes** them |

Both are run-time variables of the Railway `web` service. Do not add them to the Dockerfile. Key ids are upper case.

At start, production logs one line with the mode (`off`, `read-only`, `encrypting`) and the key ids. A key that is not 32 bytes, or a `CURRENT` that names a missing key, stops the start.

## The script
Run it from the shell of the `web` container, in `/calcom`:

```bash
npx ts-node --transpile-only scripts/credential-encryption.ts status
npx ts-node --transpile-only scripts/credential-encryption.ts encrypt           # dry run
npx ts-node --transpile-only scripts/credential-encryption.ts encrypt --apply
```

Running it elsewhere (a laptop) puts the key there. Use that only as a last resort.

| Mode | What it does |
|---|---|
| `status` | Counts per type: plaintext, encrypted per key id, unreadable, empty. Writes nothing |
| `encrypt` | Encrypts plaintext rows. Needs `CURRENT` |
| `decrypt` | Writes the plaintext back and clears the encrypted value. Refuses while `CURRENT` is set |
| `rotate` | Re-encrypts rows that use an older key id. Needs `CURRENT` |

- `encrypt` and `rotate` refuse until the web app itself has written a row with the current key that the script can read. This proves both use the same key.
- A row that a token refresh changes during a run keeps the newer token.
- The exit code is not zero when a row failed or is unreadable. Output holds ids, types, key ids, counts and error class names, never tokens.
- `empty` rows hold no key at all. They were not usable before and are left alone.

## Before starting
1. Confirm in Railway that the `web` service's health check path is `/api/health`. With it, a build that refuses to start should never replace the running one. If it is not set, set it first.
2. Create `K1` with `openssl rand -base64 32`. Save it in a password manager, separate from database backups. It must not be `CALENDSO_ENCRYPTION_KEY`. A key id (`K1`) is at most 32 upper-case letters, digits or underscores; other ids stop the start.
3. Before step C, build the production image locally with throwaway keys. Check the start line in all three modes, and that a malformed key stops the container.

## Rollout, in order
- **A. Deploy the code with no keyring variables.** The start log says `off`. Run `status`: expect no encrypted rows. If there are any, stop and look. Make one booking per provider in use. This also confirms that the Railway shell has the service variables.
- **B. Set `K1` only and redeploy.** The log says `read-only`, key id `K1`. Nothing is encrypted yet, but every running copy can now read encrypted rows. Wait until the step A deployment has stopped.
- **C. Take a database backup, set `CURRENT=K1` and redeploy.** The log says `encrypting`. New connections and token refreshes are now encrypted. Wait until the step B deployment has stopped.
- **D. Prove it on the live app.** Connect an account, or load the booking page of a host whose token has expired (Google tokens last about an hour). `status` must show at least one encrypted row and none unreadable. Then check free times, make a booking and cancel it with that account.
- **E. Encrypt the existing rows.** Run `encrypt`, then `encrypt --apply`, then `status`. Expect `plaintext=0` and `unreadable=0`. Check one booking per provider again.
- **F. Clean up.** Delete the step C backup on an agreed date. It is a full plaintext copy of the tokens. Older backups hold tokens too.

B and C must stay separate deploys. Setting both at once lets the new copy encrypt rows that the outgoing copy cannot read.

To make tokens in old backups useless, disconnect and reconnect each account after step E. Removing a connection resets the default calendar and can change Zoom locations on event types, so note those first.

## Rollback
| Situation | Action |
|---|---|
| Something is wrong after step C or E | **Remove `CURRENT`, keep `K1`, redeploy.** Encrypted rows still read and new writes are plaintext. This is the emergency answer |
| Roll back from C to B | Safe: B has `K1` |
| Roll back to A | Unsafe once rows are encrypted: A has no key. Set `K1` on it |
| Go back to v5.4.0 | Planned steps only: remove `CURRENT`, keep `K1`, redeploy; wait for the old copy to stop; `decrypt`, then `decrypt --apply`; `status` shows no encrypted rows; then roll back |
| Rolled back to v5.4.0 by accident | No token is lost, but all three providers stop working. Check `K1` is still set and roll forward. Then look for Zoho rows marked broken (below) |

- **Removing both variables is not a rollback.** Encrypted rows become unreadable.
- Railway's Rollback restores that deployment's old variables with its image. Re-check them after every rollback, especially after a key rotation.
- The Rollback button disappears after 72 hours (Hobby) or 120 hours (Pro). After that, reverting `main` to code without encryption needs the same `decrypt` first.
- Never remove a key id while any row, kept deployment or backup still uses it.
- If `K1` is lost for good, every host must reconnect. There is no other recovery.

After an accidental rollback, v5.4.0 may have marked Zoho connections as broken:

```sql
SELECT id, "userId" FROM "Credential" WHERE type = 'zoho_calendar' AND invalid = true;
```

Clear the flag only for rows that `status` can read and that broke during that window:

```sql
UPDATE "Credential" SET invalid = false WHERE id IN (/* checked ids */);
```

## Rotating the key
1. Create `K2`, add `CALCOM_KEYRING_CREDENTIALS_K2`, redeploy.
2. Set `CURRENT=K2`, redeploy.
3. Let the web app write one row (a connection or a token refresh).
4. Run `rotate`, `rotate --apply`, then `status`: no `encrypted[K1]` left.
5. Remove `K1` from Railway. Keep it in the password manager while old backups or deployments use it.

## When a connection cannot be read
The log says `Unable to read credential key` with the credential id, type and reason. Restore the right key and redeploy. Do not ask the host to reconnect while the key can still be restored.

## Tests
`Fork checks` runs both database tests in the `Fork credential encryption` job. To run them locally, use a throwaway, migrated database:

```bash
VITEST_MODE=integration INTEGRATION_TESTS=true TZ=UTC yarn vitest run \
  packages/features/credentials/services/CredentialEncryptionService.integration-test.ts \
  packages/features/credentials/credentialEncryption.integration-test.ts
```
