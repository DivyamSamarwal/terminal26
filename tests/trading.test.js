/**
 * Unit tests for IPO odds, time/CSV utilities, and Black-Scholes Greeks.
 *
 * Imports directly from js/math-utils.js so tests validate production logic.
 * Run with: npm test
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    parseTimeToMins,
    csvCell,
    calcIpoAllotmentChance,
    calcBlackScholesGreeks
} from '../js/math-utils.js';

// ── parseTimeToMins ───────────────────────────────────────────────────────────

test('parseTimeToMins: converts AM/PM market times accurately', () => {
    assert.strictEqual(parseTimeToMins('09:15 AM'), 9 * 60 + 15);
    assert.strictEqual(parseTimeToMins('12:00 PM'), 12 * 60);
    assert.strictEqual(parseTimeToMins('12:30 AM'), 30);
    assert.strictEqual(parseTimeToMins('03:30 PM'), 15 * 60 + 30);
});

test('parseTimeToMins: returns 0 for malformed or empty strings', () => {
    assert.strictEqual(parseTimeToMins(''), 0);
    assert.strictEqual(parseTimeToMins(null), 0);
    assert.strictEqual(parseTimeToMins('invalid'), 0);
});

// ── csvCell ───────────────────────────────────────────────────────────────────

test('csvCell: escapes commas, quotes, and newlines per RFC 4180', () => {
    assert.strictEqual(csvCell('RELIANCE'), 'RELIANCE');
    assert.strictEqual(csvCell(null), '');
    assert.strictEqual(csvCell('a,b'), '"a,b"');
    assert.strictEqual(csvCell('say "hi"'), '"say ""hi"""');
    assert.strictEqual(csvCell('line1\nline2'), '"line1\nline2"');
});

// ── calcIpoAllotmentChance ────────────────────────────────────────────────────

test('calcIpoAllotmentChance: guarantees 15% floor and increases with lots', () => {
    assert.strictEqual(calcIpoAllotmentChance(10, 0), 0);
    assert.strictEqual(calcIpoAllotmentChance(0.8, 1), 1.0);

    const oneLotExtreme = calcIpoAllotmentChance(200, 1);
    assert.ok(oneLotExtreme >= 0.15 - 1e-12, `Expected >= 0.15, got ${oneLotExtreme}`);

    const fiveLots = calcIpoAllotmentChance(200, 5);
    assert.ok(fiveLots > oneLotExtreme && fiveLots <= 1.0);
});

// ── calcBlackScholesGreeks ────────────────────────────────────────────────────

test('calcBlackScholesGreeks: returns finite zeroed Greeks for invalid spot/strike', () => {
    for (const [ltp, strike] of [[0, 100], [-5, 100], [100, 0], [100, -10]]) {
        const g = calcBlackScholesGreeks('CALL', strike, ltp, 5, 0.25);
        assert.strictEqual(g.price, 0);
        assert.strictEqual(g.delta, 0);
        assert.strictEqual(g.gamma, 0);
        assert.strictEqual(g.theta, 0);
        assert.strictEqual(g.vega, 0);
        assert.ok(Number.isFinite(g.sigma));
    }
});

test('calcBlackScholesGreeks: ATM call/put satisfy put-call parity and delta bounds', () => {
    const S = 1000, K = 1000, days = 20, iv = 0.25;
    const call = calcBlackScholesGreeks('CALL', K, S, days, iv);
    const put = calcBlackScholesGreeks('PUT', K, S, days, iv);

    assert.ok(call.delta > 0.45 && call.delta < 0.65);
    assert.ok(put.delta < -0.35 && put.delta > -0.55);
    assert.ok(call.gamma > 0 && call.vega > 0);

    const T = days / 252.0;
    const rhs = S - K * Math.exp(-0.05 * T);
    assert.ok(Math.abs((call.price - put.price) - rhs) < 1e-6);
});
