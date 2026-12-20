import { describe, expect, it } from 'vitest';
import { bixForStake, buyShortfallUsd, openModes, readStakeModes } from './stake-modes';

describe('100% BIX staking', () => {
  it('a $1,000 package at $0.50 per BIX needs 2,000 BIX', () => { expect(bixForStake(1000, 0.5)).toBe(2000); });
  it('with no BIX bought yet the member buys the full package value', () => { expect(buyShortfallUsd(1000, 0.5, 0)).toBe(1000); });
  it('BIX already bought covers the package: nothing more to buy', () => { expect(buyShortfallUsd(1000, 0.5, 2000)).toBe(0); });
  it('only the missing part is bought', () => { expect(buyShortfallUsd(1000, 0.5, 1500)).toBe(250); });
  it('a tiny gap still buys the 1 USDT minimum', () => { expect(buyShortfallUsd(1000, 0.5, 1999)).toBe(1); });
  it('a price that does not divide evenly asks for the package value, not a cent more', () => { expect(buyShortfallUsd(10, 0.6, 0)).toBe(10); });
});

describe('staking method switches', () => {
  it('100% BIX is closed until the server says it is open', () => {
    expect(openModes(readStakeModes(null))).toEqual(['usdt', 'hybrid']);
    expect(openModes(readStakeModes({ usdt: true, hybrid: true }))).toEqual(['usdt', 'hybrid']);
  });
  it('shows only the methods the admin opened', () => {
    const m = readStakeModes({ usdt: false, hybrid: false, bix: true, price: 0.5, stakable_bix: 40, supply_left: 999960 });
    expect(openModes(m)).toEqual(['bix']);
    expect(m).toMatchObject({ price: 0.5, stakableBix: 40, supplyLeft: 999960 });
  });
  it('the Admin 1 network has no supply limit', () => { expect(readStakeModes({ usdt: true, supply_left: null }).supplyLeft).toBeNull(); });
});
