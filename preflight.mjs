#!/usr/bin/env node
/**
 * Yuerta Preflight Guard — Track 2 deliverable, Build Gasless on Pharos (Step 2).
 *
 * Why: on Pharos Atlantic a sponsor's willPay() reserves gasLimit * maxFeePerGas
 * from the sender's quota BEFORE the target runs. Two silent quota burns follow:
 *   1. an approved call that reverts in the target still spends the reservation
 *      (proven on-chain, challenge 02: A 0.02 -> 0.0185 PROS on run(0));
 *   2. an over-padded gasLimit over-reserves quota even when gasUsed is small.
 * A declined sponsorship is also not free: the tx is included (status 0x0) and
 * the sender pays its gas (proven on-chain, challenge 01: wallet C, budget 0).
 *
 * This guard decides BEFORE broadcast, in order, cheapest check first:
 *   a. target/selector allowlist (pure, offline)
 *   b. sender activation (nonce/balance)
 *   c. remaining quota vs worst-case reservation gasLimit * maxFeePerGas
 *   d. sponsor pool watermark (SponsorRegistry.lockedBalanceOf)
 *   e. target simulation via eth_call — a revert here BLOCKS the broadcast,
 *      saving the full reservation that willPay would have kept.
 * Every decision is returned as structured JSON {approved, reason, evidence}
 * so a relayer/agent can log it as a reproducible boundary.
 *
 * Keys are read from an env file only to derive sender addresses; they are
 * never printed, logged, or needed for the read-only checks.
 */
import { readFileSync } from 'node:fs';
import { ethers } from 'ethers';

export const ATLANTIC = {
  chainId: 688689,
  rpcUrl: 'https://atlantic.dplabs-internal.com',
  challengeSponsor: '0xfa219F1493D5ee63cEbC266327E40F0A299D431B',
  sponsorRegistry: '0x6971878d08a820dcd2ac83a879752788ade4f6c5',
  referenceApp: '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983',
};

const sponsorIface = new ethers.Interface([
  'function remainingBudgetWei(address account) view returns (uint256)',
  'function allowedTarget() view returns (address)',
  'function allowedSelector() view returns (bytes4)',
  'function maxGasLimitPerTx() view returns (uint256)',
  'function paused() view returns (bool)',
]);
const registryIface = new ethers.Interface([
  'function lockedBalanceOf(address sponsor) view returns (uint256)',
]);
export const appIface = new ethers.Interface(['function run(uint256 n)']);

/** Worst-case quota reservation willPay takes up front. Pure. */
export function reservationWei(gasLimit, maxFeePerGasWei) {
  return BigInt(gasLimit) * BigInt(maxFeePerGasWei);
}

/** Pure policy core — unit-tested offline. Returns null when policy passes. */
export function policyDecision({ to, data, gasLimit, maxFeePerGasWei, remainingWei, policy }) {
  const selector = (data || '0x').slice(0, 10).toLowerCase();
  if (policy.allowedTarget && to.toLowerCase() !== policy.allowedTarget.toLowerCase())
    return { approved: false, reason: 'TARGET_NOT_ALLOWLISTED', to, allowedTarget: policy.allowedTarget };
  if (policy.allowedSelector && selector !== policy.allowedSelector.toLowerCase())
    return { approved: false, reason: 'SELECTOR_NOT_ALLOWLISTED', selector, allowedSelector: policy.allowedSelector };
  if (policy.maxGasLimitPerTx && BigInt(gasLimit) > BigInt(policy.maxGasLimitPerTx))
    return { approved: false, reason: 'GAS_LIMIT_ABOVE_SPONSOR_CAP', gasLimit: String(gasLimit), cap: String(policy.maxGasLimitPerTx) };
  const reserve = reservationWei(gasLimit, maxFeePerGasWei);
  if (reserve > BigInt(remainingWei))
    return {
      approved: false, reason: 'RESERVATION_EXCEEDS_REMAINING_QUOTA',
      reservationPros: ethers.formatEther(reserve),
      remainingPros: ethers.formatEther(BigInt(remainingWei)),
      note: 'Broadcasting anyway = declined sponsorship, tx included 0x0, sender pays gas.',
    };
  return null;
}

export class PreflightGuard {
  constructor({ rpcUrl = ATLANTIC.rpcUrl, sponsor = ATLANTIC.challengeSponsor,
                registry = ATLANTIC.sponsorRegistry, minPoolWei = ethers.parseEther('1') } = {}) {
    this.provider = new ethers.JsonRpcProvider(rpcUrl, ATLANTIC.chainId);
    this.sponsor = sponsor; this.registry = registry; this.minPoolWei = minPoolWei;
  }
  async #view(iface, to, fn, args = []) {
    const raw = await this.provider.call({ to, data: iface.encodeFunctionData(fn, args) });
    return iface.decodeFunctionResult(fn, raw)[0];
  }
  /** Read-only preflight for one sponsored call. Never broadcasts. */
  async check({ from, to = ATLANTIC.referenceApp, data, gasLimit = 150_000n, maxFeePerGasWei }) {
    const block = await this.provider.getBlockNumber();
    const fee = maxFeePerGasWei ?? (await this.provider.getFeeData()).gasPrice ?? 10_000_000_000n;
    const [paused, allowedTarget, allowedSelector, cap, remainingWei, poolWei, nonce, balance] =
      await Promise.all([
        this.#view(sponsorIface, this.sponsor, 'paused'),
        this.#view(sponsorIface, this.sponsor, 'allowedTarget'),
        this.#view(sponsorIface, this.sponsor, 'allowedSelector'),
        this.#view(sponsorIface, this.sponsor, 'maxGasLimitPerTx'),
        this.#view(sponsorIface, this.sponsor, 'remainingBudgetWei', [from]),
        this.#view(registryIface, this.registry, 'lockedBalanceOf', [this.sponsor]),
        this.provider.getTransactionCount(from), this.provider.getBalance(from),
      ]);
    const evidence = {
      block, from, to, selector: (data || '0x').slice(0, 10),
      remainingPros: ethers.formatEther(remainingWei),
      reservationPros: ethers.formatEther(reservationWei(gasLimit, fee)),
      sponsorPoolPros: ethers.formatEther(poolWei),
      maxFeePerGasGwei: ethers.formatUnits(fee, 'gwei'),
    };
    const deny = (reason, extra = {}) => ({ approved: false, reason, ...extra, evidence });
    if (paused) return deny('SPONSOR_PAUSED');
    if (nonce === 0 && balance === 0n) return deny('SENDER_NOT_ACTIVATED');
    const policy = policyDecision({ to, data, gasLimit, maxFeePerGasWei: fee, remainingWei,
      policy: { allowedTarget, allowedSelector, maxGasLimitPerTx: cap } });
    if (policy) return { ...policy, evidence };
    if (poolWei < this.minPoolWei) return deny('SPONSOR_POOL_BELOW_WATERMARK');
    try {
      await this.provider.call({ from, to, data, gasLimit });
    } catch (e) {
      return deny('TARGET_WOULD_REVERT_QUOTA_SAVED', {
        savedReservationPros: evidence.reservationPros,
        detail: String(e.shortMessage || e.message).slice(0, 200),
      });
    }
    return { approved: true, reason: 'OK_TO_BROADCAST', evidence };
  }
}

function loadSenders(envPath) {
  const env = Object.fromEntries(readFileSync(envPath, 'utf8').split('\n')
    .filter(l => /^[A-Z_]+=/.test(l)).map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).trim()]; }));
  const out = {};
  for (const slot of ['A', 'B', 'C'])
    if (env[`PRIVATE_KEY_${slot}`]) out[slot] = new ethers.Wallet(env[`PRIVATE_KEY_${slot}`]).address;
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const senders = loadSenders(process.env.PHAROS_ENV || '../starter-kit/.env');
  const guard = new PreflightGuard();
  const cases = [
    ['B', 'run(1) clean control', appIface.encodeFunctionData('run', [1n]), 53_477n],
    ['C', 'run(1) zero-quota wallet', appIface.encodeFunctionData('run', [1n]), 53_477n],
    ['A', 'run(0) reverting call', appIface.encodeFunctionData('run', [0n]), 150_000n],
    ['A', 'run(1) over-padded gasLimit', appIface.encodeFunctionData('run', [1n]), 300_000n],
  ];
  for (const [slot, label, data, gasLimit] of cases) {
    const d = await guard.check({ from: senders[slot], data, gasLimit });
    console.log(JSON.stringify({ slot, label, ...d }, null, 2));
  }
}
