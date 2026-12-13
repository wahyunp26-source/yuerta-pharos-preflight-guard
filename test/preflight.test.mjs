import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ethers } from 'ethers';
import { policyDecision, reservationWei, appIface, ATLANTIC } from '../preflight.mjs';

const policy = { allowedTarget: ATLANTIC.referenceApp, allowedSelector: '0xa444f5e9', maxGasLimitPerTx: 300_000n };
const run1 = appIface.encodeFunctionData('run', [1n]);
const base = { to: ATLANTIC.referenceApp, data: run1, gasLimit: 53_477n,
  maxFeePerGasWei: 10_000_000_000n, remainingWei: ethers.parseEther('0.01'), policy };

test('reservation = gasLimit * maxFee (B control: 0.00053477 PROS)', () => {
  assert.equal(ethers.formatEther(reservationWei(53_477n, 10_000_000_000n)), '0.00053477');
});
test('clean control passes policy', () => assert.equal(policyDecision(base), null));
test('zero-quota wallet blocked before broadcast', () => {
  const d = policyDecision({ ...base, remainingWei: 0n });
  assert.equal(d.reason, 'RESERVATION_EXCEEDS_REMAINING_QUOTA');
});
test('wrong target blocked', () => {
  const d = policyDecision({ ...base, to: ATLANTIC.challengeSponsor });
  assert.equal(d.reason, 'TARGET_NOT_ALLOWLISTED');
});
test('gasLimit above sponsor cap blocked', () => {
  const d = policyDecision({ ...base, gasLimit: 300_001n });
  assert.equal(d.reason, 'GAS_LIMIT_ABOVE_SPONSOR_CAP');
});
test('over-padded gasLimit eats quota: 300k reserve > remaining', () => {
  const d = policyDecision({ ...base, gasLimit: 300_000n, remainingWei: ethers.parseEther('0.002') });
  assert.equal(d.reason, 'RESERVATION_EXCEEDS_REMAINING_QUOTA');
  assert.equal(d.reservationPros, '0.003');
});
