/**
 * math-utils.js — Pure, side-effect-free math utilities shared by the
 * simulation engine (app.js) and the test suite (tests/indicators.test.js).
 *
 * All functions here are zero-dependency and have no DOM references, making
 * them safely importable in Node.js test runners.
 */

// ── HTML Sanitisation ─────────────────────────────────────────────────────────

/**
 * Escapes the five HTML-dangerous characters so user-supplied strings can be
 * safely rendered as text content in dynamically-built innerHTML strings.
 * @param {*} str
 * @returns {string}
 */
export function escapeHTML(str) {
    return String(str).replace(/[&<>"']/g, function(m) {
        return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m];
    });
}

// ── Black-Scholes / Options Math ─────────────────────────────────────────────

/**
 * Standard Normal Probability Density Function.
 * @param {number} x
 * @returns {number}
 */
export function stdNormPDF(x) {
    return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

/**
 * Standard Normal Cumulative Distribution Function (Abramowitz & Stegun approx).
 * @param {number} x
 * @returns {number}
 */
export function stdNormCDF(x) {
    var sign = x < 0 ? -1 : 1;
    var xAbs = Math.abs(x) / Math.sqrt(2.0);
    var t = 1.0 / (1.0 + 0.3275911 * xAbs);
    var erf =
        1.0 -
        ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) *
            t +
            0.254829592) *
            t *
            Math.exp(-xAbs * xAbs);
    return 0.5 * (1.0 + sign * erf);
}

// ── Technical Indicators ──────────────────────────────────────────────────────

/**
 * Simple Moving Average — O(n) sliding window.
 * Returns an array of the same length as prices.
 * Values for the first (period - 1) indices are null (incomplete window).
 * @param {number[]} prices
 * @param {number} period
 * @returns {(number|null)[]}
 */
export function calcSMA(prices, period) {
    var sma = [];
    var windowSum = 0;
    for (var i = 0; i < prices.length; i++) {
        windowSum += prices[i];
        if (i >= period) windowSum -= prices[i - period];
        if (i < period - 1) {
            sma.push(null);
        } else {
            sma.push(windowSum / period);
        }
    }
    return sma;
}

// ── Price Formatting ─────────────────────────────────────────────────────────

/**
 * Formats a raw numeric value as a currency string.
 * When stock is null/undefined, defaults to INR (₹) with 2 decimal places.
 * @param {object|null} stock  - Stock object with .currency and .ltp fields.
 * @param {number} value
 * @returns {string}
 */
export function fmtPrice(stock, value) {
    if (value === undefined || value === null || isNaN(value)) return stock ? '' : '₹0.00';
    var fraction = stock && stock.ltp < 10 ? 4 : 2;
    if (!stock || stock.currency === 'INR')
        return '₹' + value.toLocaleString('en-IN', { minimumFractionDigits: fraction, maximumFractionDigits: fraction });
    if (stock.currency === 'USD')
        return '$' + value.toLocaleString('en-US', { minimumFractionDigits: fraction, maximumFractionDigits: fraction });
    if (stock.currency === 'CNY') return '¥' + value.toFixed(fraction);
    if (stock.currency === 'JPY') return '¥' + value.toFixed(fraction);
    if (stock.currency === 'HKD') return 'HK$' + value.toFixed(fraction);
    if (stock.currency === 'GBP') return '£' + value.toFixed(fraction);
    if (stock.currency === 'EUR') return '€' + value.toFixed(fraction);
    return value.toFixed(fraction);
}

// ── Time & CSV Helpers ────────────────────────────────────────────────────────

/**
 * Parses a "HH:MM AM/PM" market time string into minutes since midnight.
 * Returns 0 for malformed or empty strings.
 * @param {string} tStr
 * @returns {number}
 */
export function parseTimeToMins(tStr) {
    var parts = (tStr || "").split(" ");
    if (parts.length !== 2) return 0;
    var hm = parts[0].split(":");
    var h = parseInt(hm[0], 10) || 0;
    var m = parseInt(hm[1], 10) || 0;
    if (parts[1] === "PM" && h !== 12) h += 12;
    if (parts[1] === "AM" && h === 12) h = 0;
    return h * 60 + m;
}

/**
 * Escapes a single cell value according to RFC 4180 CSV rules.
 * @param {*} v
 * @returns {string}
 */
export function csvCell(v) {
    var s = (v == null ? "" : String(v));
    if (s.indexOf(",") !== -1 || s.indexOf('"') !== -1 || s.indexOf("\n") !== -1 || s.indexOf("\r") !== -1) {
        s = '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
}

// ── IPO & Options Pure Math ───────────────────────────────────────────────────

/**
 * Computes total IPO allotment probability given oversubscription ratio and lots applied.
 * Guarantees a 15% per-lot floor for oversubscribed issues and 100% for <= 1x.
 * @param {number} oversubscription
 * @param {number} lots
 * @returns {number} Probability in [0, 1]
 */
export function calcIpoAllotmentChance(oversubscription, lots) {
    if (!lots || lots <= 0) return 0;
    var perLotChance = oversubscription <= 1
        ? 1.0
        : Math.max(0.15, Math.min(1.0, 1.0 / Math.sqrt(oversubscription)));
    return 1.0 - Math.pow(1.0 - perLotChance, lots);
}

/**
 * Pure Black-Scholes option pricing and Greeks calculation.
 * Returns zeroed Greeks when spot (ltp) or strike is non-positive.
 * @param {"CALL"|"PUT"} type
 * @param {number} strike
 * @param {number} ltp
 * @param {number} days
 * @param {number} baseIv
 * @returns {{price:number, delta:number, gamma:number, theta:number, vega:number, sigma:number}}
 */
export function calcBlackScholesGreeks(type, strike, ltp, days, baseIv) {
    if (!ltp || ltp <= 0 || !strike || strike <= 0) {
        return { price: 0, delta: 0, gamma: 0, theta: 0, vega: 0, sigma: baseIv || 0.25 };
    }
    var T = Math.max(0.001, days) / 252.0; // Time in years
    var r = 0.05; // 5% Risk-free rate

    var iv = baseIv || 0.25;
    var moneyness = (strike - ltp) / ltp;
    var skewModifier = -moneyness * (strike < ltp ? 0.6 : 0.3);
    var sigma = Math.max(0.05, Math.min(2.0, iv + skewModifier));

    var sqrtT = Math.sqrt(T);
    var d1 = (Math.log(ltp / strike) + (r + 0.5 * sigma * sigma) * T) / (sigma * sqrtT);
    var d2 = d1 - sigma * sqrtT;

    var callPrice = ltp * stdNormCDF(d1) - strike * Math.exp(-r * T) * stdNormCDF(d2);
    var putPrice = strike * Math.exp(-r * T) * stdNormCDF(-d2) - ltp * stdNormCDF(-d1);

    var delta = type === "CALL" ? stdNormCDF(d1) : stdNormCDF(d1) - 1;
    var gamma = stdNormPDF(d1) / (ltp * sigma * sqrtT);
    var vega = (ltp * stdNormPDF(d1) * sqrtT) / 100.0; // per 1% change

    var thetaCall = -(ltp * sigma * stdNormPDF(d1)) / (2 * sqrtT) - r * strike * Math.exp(-r * T) * stdNormCDF(d2);
    var thetaPut = -(ltp * sigma * stdNormPDF(d1)) / (2 * sqrtT) + r * strike * Math.exp(-r * T) * stdNormCDF(-d2);
    var theta = type === "CALL" ? thetaCall / 252.0 : thetaPut / 252.0; // daily theta

    var price = type === "CALL" ? callPrice : putPrice;
    var intrinsic = type === "CALL" ? Math.max(0, ltp - strike) : Math.max(0, strike - ltp);
    price = Math.max(price, intrinsic);

    return { price: price, delta: delta, gamma: gamma, theta: theta, vega: vega, sigma: sigma };
}
