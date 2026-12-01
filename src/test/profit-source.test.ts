import { describe, it, expect } from 'vitest';
import { profitGate, profitSourceOf, showsAssistance } from '@/lib/profit-source';

const unqualified = { status: 'approved', qualified: false, owner_access: 'normal', exempt: null };

describe('profit split: real vs assistance', () => {
  it('keeps assistance profit locked until the leader target is reached', () => {
    expect(profitGate('bantuan', unqualified)).toBe('target');
    expect(profitGate('bantuan', { ...unqualified, qualified: true })).toBe('open');
  });
  it('lets real profit move to the main wallet even before the leader target', () => {
    expect(profitGate('real', unqualified)).toBe('open');
  });
  it('freezes both groups when Owner 1 closed the account', () => {
    expect(profitGate('real', { ...unqualified, owner_access: 'closed' })).toBe('closed');
    expect(profitGate('bantuan', { ...unqualified, owner_access: 'closed', qualified: true })).toBe('closed');
  });
  it('leaves ordinary and exempt accounts open', () => {
    expect(profitGate('bantuan', null)).toBe('open');
    expect(profitGate('bantuan', { ...unqualified, exempt: 'owner1' })).toBe('open');
  });
  it('never treats an unknown stake as real', () => {
    expect(profitSourceOf(undefined, undefined)).toBe('bantuan');
    expect(profitSourceOf(undefined, true)).toBe('bantuan');
    expect(profitSourceOf(undefined, false)).toBe('real');
    expect(profitSourceOf('real', true)).toBe('real');
  });
  it('hides assistance profit from new members without support', () => {
    expect(showsAssistance(0, null)).toBe(false);
    expect(showsAssistance(0, { status: null })).toBe(false);
    expect(showsAssistance(0, { status: 'approved' })).toBe(true);
    expect(showsAssistance(1, null)).toBe(true);
  });
});
