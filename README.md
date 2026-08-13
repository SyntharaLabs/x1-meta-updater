# X1 Meta Updater

Transaction-locked application for inspecting and preparing image-only metadata updates for existing X1 tokens.

## User flow

The token owner never selects or configures storage:

```text
Find token
→ connect X1 Wallet
→ verify finalized metadata authority
→ choose an image locally
→ browser creates and previews a centered 1024×1024 WebP with 10% safe padding and no cropping
→ sign an ownership proof bound to the exact fitted-image SHA-256
→ site stores that exact fitted image and preserved metadata automatically
→ review exact before/after metadata
→ separately approve the on-chain metadata update
→ wait for finalization and verify the new URI
```

Choosing an image does not upload it. The browser first creates a centered, uncropped 1024×1024 WebP derivative with 10% safe padding and previews that exact result locally. It then hashes the exact derivative bytes, and the server accepts only those same bytes after it verifies the wallet signature and rereads the finalized update authority. The original file remains unchanged on the user’s device.

## Current behavior

- Opens with no token selected or privileged.
- Searches an exact existing X1 token address and reads finalized chain state.
- Supports initialized Token-2022 tokens with mutable, self-hosted metadata.
- Keeps indexed tokens searchable in the browser-local catalog.
- Connects X1 Wallet without requesting a signature.
- Compares the connected wallet with the selected token’s current metadata-update authority.
- Normalizes PNG, JPEG, or WebP selections locally into a centered, uncropped 1024×1024 WebP with 10% transparent safe padding; the exact derivative is previewed before signing.
- Binds the upload challenge to wallet, mint, fitted-image SHA-256, exact HTTPS origin, nonce, and five-minute expiry.
- Rereads finalized metadata authority before consuming storage quota.
- Keeps provider credentials and provider selection server-side.
- Preserves the complete current metadata JSON and replaces only its top-level `image` field.
- Returns provider-neutral image and metadata CIDs/URLs for review.
- Keeps the on-chain update behind a separate simulation and wallet approval.
- Does not mint tokens, change supply, store private keys, or expose storage credentials.

## Application-managed storage

The browser does not submit a provider field. `/api/upload` chooses exactly one adapter from server deployment configuration.

### Local Kubo adapter

Development-only configuration:

```text
IPFS_STORAGE_PROVIDER=kubo
KUBO_API_URL=http://127.0.0.1:5001/api/v0/add
IPFS_GATEWAY_BASE=https://<public-gateway>/ipfs/
```

The Kubo API is intentionally restricted to a loopback HTTP endpoint. Local Kubo is useful for adapter testing but is not a durable serverless production backend by itself. Do not update a token until both the image and metadata CID are retrievable from the configured public HTTPS gateway.

### Hosted Lighthouse adapter

Hosted configuration:

```text
IPFS_STORAGE_PROVIDER=lighthouse
LIGHTHOUSE_API_KEY=<server-only credential>
LIGHTHOUSE_STORAGE_TYPE=lifetime
IPFS_GATEWAY_BASE=https://<dedicated-public-gateway>/ipfs/
```

`LIGHTHOUSE_STORAGE_TYPE` may be `annual` or `lifetime`. The API key and dedicated gateway are application infrastructure and must never be sent to browser code. Lighthouse's shared gateway may require a premium account, so configure the dedicated public HTTPS gateway shown by the provider account.

### Upload authorization configuration

Both adapters require:

```text
UPLOAD_AUTH_SECRET=<random secret of at least 32 characters>
ALLOWED_ORIGIN=https://<exact-app-origin>
```

Never put these values in `VITE_*` variables. `ALLOWED_ORIGIN` is deliberately HTTPS-only; a real wallet/authentication test therefore requires an approved HTTPS Preview or an equivalent trusted HTTPS development origin.

## Safety gates

These actions are separate and require separate authorization:

1. Local automated/browser testing.
2. Wallet ownership-message signature.
3. Public image and metadata storage.
4. On-chain metadata transaction approval.
5. Preview deployment.
6. Production deployment.

A selected file is not an upload. An ownership signature is not transaction approval. A returned transaction signature must be persisted and reconciled before any retry. Success is shown only after finalized on-chain URI verification.

## Local verification

```bash
npm ci
npm test
npm run build
npm audit
```

Kubo health can be checked without adding content:

```bash
ipfs id
curl -X POST http://127.0.0.1:5001/api/v0/version
```
