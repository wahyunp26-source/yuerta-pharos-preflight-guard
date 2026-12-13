# Yuerta Preflight Guard — Track 2 (Build Gasless on Pharos, Step 2)

Reusable preflight tool/SDK for Pharos Atlantic sponsored (0x53) transactions.
It decides **before broadcast** whether a sponsored call is safe to send, and
returns a structured, loggable decision `{approved, reason, evidence}`.

## The two quota burns it prevents (both proven on-chain, cohort_120)

1. **Approved-but-reverting call still spends quota.** `willPay` reserves
   `gasLimit × maxFeePerGas` up front; a target revert does not refund it.
   Challenge 02: wallet A `run(0)` reverted, budget 0.02 → 0.0185 PROS
   (tx `0xbc9a842dbe9d7d850a8d6aa90618ff3cc9b36d366574cbf43660dffcd2629325`).
2. **Declined sponsorship is not free.** The tx is included with status `0x0`
   and the sender pays gas. Challenge 01: zero-budget wallet C
   (tx `0xf8b078168f306b1e5bcb04a4c8703980a170d605bd1d2084c815a359a8e93e72`)
   and tampered-call wallet A
   (tx `0xb8221c318f576f4c522808c606ca38a9fbaff03bf422fc5dd29761b5dd199df2`)
   were both declined and included as reverts.

Clean control (wallet B, `run(1)`, sponsored success, quota
0.01 → 0.00946523 PROS, reservation 0.00053477 PROS):
tx `0x64023ff4b6a4e805fa3b1ce02d94d4609c3cd3f4d2d543eb3737dfde628cc45b`.

## Checks (cheapest first)

target/selector allowlist → sponsor paused → sender activation →
remaining quota vs worst-case reservation → sponsor pool watermark
(`SponsorRegistry.lockedBalanceOf`) → target simulation (`eth_call`).
A simulation revert blocks broadcast and reports `savedReservationPros`.

## Run

```bash
npm ci            # ethers only
npm test          # 6 offline policy tests
PHAROS_ENV=../starter-kit/.env npm run demo   # live read-only decisions, demo-output.json
```

Live demo decisions (Atlantic, blocks 34554766–34554774): B `run(1)` approved;
C `run(1)` blocked `RESERVATION_EXCEEDS_REMAINING_QUOTA`; A `run(0)` blocked
`TARGET_WOULD_REVERT_QUOTA_SAVED` (saves 0.0015 PROS); A over-padded
gasLimit 300k approved but reservation balloons to 0.003 PROS — the guard
surfaces it in evidence so callers can tighten sizing.

Keys are read only to derive sender addresses, never printed or committed.
Companion on-chain policy work: GasQuotaGuard
`0xb525396dfa97d5b367b2aa7b2d06986bc7c03db4` (Step 1 submission).
