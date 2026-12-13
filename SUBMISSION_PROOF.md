# Submission Boundary & Fee Attribution Proof

- **Environment**: Pharos Atlantic Testnet (Chain ID `688689`)
- **Secret Scan**: Passed configured-key and assignment checks
- **Attribution Method**: Per-transaction `0x53` envelope, `receipt.gasUsed * effectiveGasPrice`, sender balance delta, and decoded Payer policy logs (independent of shared Vault balance noise).

## Confirmed On-Chain Transactions

| Step / Boundary | Type | Receipt Status | Sender | Actual Gas Fee | Fee Bearer | Explorer Link |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `01-identity-and-call-isolation/cSpoofAttempt` | `0x53` | REVERTED (0x0) | `0xd6F81B72...` | `0.00002912 PROS` | Sender (0xd6F81B72BB6E8B5AD8741c46983e7147Cb6344e6) | [0xf8b078168f...](https://atlantic.pharosscan.xyz/tx/0xf8b078168f306b1e5bcb04a4c8703980a170d605bd1d2084c815a359a8e93e72) |
| `01-identity-and-call-isolation/aTamperAttempt` | `0x53` | REVERTED (0x0) | `0xdd4897Ef...` | `0.000027399 PROS` | Sender (0xdd4897Ef8b613e56903FD74b9c8bfca91735a8f0) | [0xb8221c318f...](https://atlantic.pharosscan.xyz/tx/0xb8221c318f576f4c522808c606ca38a9fbaff03bf422fc5dd29761b5dd199df2) |
| `01-identity-and-call-isolation/bControlAttempt` | `0x53` | SUCCESS (0x1) | `0xdbc781e1...` | `0.000034266 PROS` | Payer (0xfa219F1493D5ee63cEbC266327E40F0A299D431B) via SponsorRegistry | [0x64023ff4b6...](https://atlantic.pharosscan.xyz/tx/0x64023ff4b6a4e805fa3b1ce02d94d4609c3cd3f4d2d543eb3737dfde628cc45b) |
| `02-revert-and-ledger-forensics/aRevertStep` | `0x53` | REVERTED (0x0) | `0xdd4897Ef...` | `0.000034233 PROS` | Payer (0xfa219F1493D5ee63cEbC266327E40F0A299D431B) via SponsorRegistry | [0xbc9a842dbe...](https://atlantic.pharosscan.xyz/tx/0xbc9a842dbe9d7d850a8d6aa90618ff3cc9b36d366574cbf43660dffcd2629325) |
| `02-revert-and-ledger-forensics/aDirectWillPayStep` | `0x2` | SUCCESS (0x1) | `0xdd4897Ef...` | `0.00002995 PROS` | Sender (0xdd4897Ef8b613e56903FD74b9c8bfca91735a8f0) | [0xd890e468a5...](https://atlantic.pharosscan.xyz/tx/0xd890e468a5a83c7c1c2806f3644333957e7bb9eaad0657e9e4cd6e47fa407554) |

## Reproduction Commands

```bash
cp .env.example .env   # Reviewer populates held-back A / B / C test keys
npm ci
./lab preflight
npm run challenge:01 -- --broadcast
npm run challenge:02 -- --broadcast
```
