import { 
    state, marketStocks, stockMap, INDEX_CONSTITUENTS, 
    toast, generatePreHistory, generateIndexPreHistory, buildPreOHLC, selectStock, setInitialMargin
} from './app.js';

function generateChecksum(str) {
	var hash = 0;
	for (var i = 0; i < str.length; i++) {
		var char = str.charCodeAt(i);
		hash = ((hash << 5) - hash) + char;
		hash = hash & hash;
	}
	return "chk_" + Math.abs(hash).toString(16);
}

var _saveDebounceTimer = null;
var _isWiping = false;

function saveGame() {
	if (_saveDebounceTimer) {
		clearTimeout(_saveDebounceTimer);
		_saveDebounceTimer = null;
	}
	if (_isWiping) return;
	try {
		var stateCopy = Object.assign({}, state, {
			activeStock: state.activeStock ? { ticker: state.activeStock.ticker } : null
		});
		var saveData = {
			state: stateCopy,
			marketStocks: marketStocks.map(function(s) {
				return {
					ticker: s.ticker,
					ltp: s.ltp,
					base: s.base,
					history: Array.isArray(s.history) ? s.history.slice(-300) : [],
					volumeHistory: Array.isArray(s.volumeHistory) ? s.volumeHistory.slice(-300) : [],
					ohlcHistory: Array.isArray(s.ohlcHistory) ? s.ohlcHistory.slice(-300) : [],
					currentCandle: s.currentCandle,
					open: s.open,
					prevClose: s.prevClose,
					_prevTick: s._prevTick,
					volume: s.volume,
					circuitHit: s.circuitHit
				};
			})
		};
		var dataStr = JSON.stringify(saveData);
		var finalSave = {
			data: dataStr,
			checksum: generateChecksum(dataStr)
		};
		localStorage.setItem("tradingTerminalSave", JSON.stringify(finalSave));
	} catch (e) {
		console.error("Save failed:", e);
	}
}

function saveGameDebounced(delayMs) {
	if (_isWiping) return;
	if (_saveDebounceTimer) clearTimeout(_saveDebounceTimer);
	_saveDebounceTimer = setTimeout(function() {
		_saveDebounceTimer = null;
		saveGame();
	}, delayMs || 2000);
}

function loadGame() {
	try {
		var saved = localStorage.getItem("tradingTerminalSave");
		if (!saved) return false;
		
		var parsed = JSON.parse(saved);
		var data;
		if (parsed.checksum) {
			if (generateChecksum(parsed.data) !== parsed.checksum) {
				toast("Error", "Save file corrupted or tampered! Starting fresh.", "error");
				return false;
			}
			data = JSON.parse(parsed.data);
		} else {
			data = parsed; // Legacy save migration
		}
		
		Object.assign(state, data.state);
		if (state.initialMargin > 0) setInitialMargin(state.initialMargin);
		var activeTicker = state.activeStock ? state.activeStock.ticker : null;
		
		// 1. Restore saved stock state BEFORE generating preHistory so preHistory anchors to the saved price
		var savedByTicker = {};
		(data.marketStocks || []).forEach(function(ds) {
			savedByTicker[ds.ticker] = ds;
		});

		// 1.5 Restore listed IPOs into marketStocks
		if (state.upcomingIPOs) {
			state.upcomingIPOs.forEach(function(ipo) {
				// State fix: clear stuck bids for already listed IPOs to fix double counting
				if (ipo.status === 'LISTED' && ipo.userBids && ipo.userBids.marginBlocked > 0) {
					ipo.userBids.lots = 0;
					ipo.userBids.marginBlocked = 0;
				}

				if (ipo.status === 'LISTED' && !stockMap[ipo.ticker]) {
					var newStock = {
						ticker: ipo.ticker,
						name: ipo.companyName,
						market: ipo.market || "NSE",
						sector: "TECH",
						base: ipo.issuePrice,
						vol: 0.03,
						volatilityMultiplier: 0.03,
						currency: ipo.currency || "INR",
						ltp: ipo.issuePrice,
						open: ipo.issuePrice,
						prevClose: ipo.issuePrice,
						_prevTick: ipo.issuePrice,
						volume: 100000,
						history: [],
						volumeHistory: [],
						ohlcHistory: [],
						currentCandle: null,
						circuitHit: null,
						circuitTierIndex: 0,
						haltUntil: null,
						haltImbalance: 0,
						postHaltVolatility: 1,
						beta: 1.0,
						iv: 0.25,
						shares: 50000000,
						baseVolume: 100000,
						preHistory: []
					};
					// generate flat preHistory
					for(var j=0; j<66; j++) newStock.preHistory.push(ipo.issuePrice);
					marketStocks.push(newStock);
					stockMap[ipo.ticker] = newStock;
				}
			});
		}

		// 2. Restore dynamic state first, then generate aligned preHistory & preOHLC
		marketStocks.forEach(function (s) {
			var savedStock = savedByTicker[s.ticker];
			if (savedStock) {
				s.ltp = savedStock.ltp;
				s.history = savedStock.history || [s.ltp];
				s.volumeHistory = savedStock.volumeHistory || [0];
				s.ohlcHistory = savedStock.ohlcHistory || [];
				s.currentCandle = savedStock.currentCandle || null;
				s.open = savedStock.open || s.ltp;
				s.prevClose = savedStock.prevClose || s.ltp;
				s.base = savedStock.base || s.open || s.ltp;
				s._prevTick = savedStock._prevTick || s.ltp;
				s.volume = savedStock.volume || 0;
				s.circuitHit = savedStock.circuitHit || null;
			}
		});

		// Anchor preHistory to the start of the restored session (s.history[0] / s.prevClose)
		marketStocks.forEach(function (s) {
			if (!INDEX_CONSTITUENTS[s.ticker]) {
				var savedLtp = s.ltp;
				var anchorPrice = (s.history && s.history.length > 0 && s.history[0] > 0)
					? s.history[0]
					: (s.prevClose || s.open || s.ltp);
				s.ltp = anchorPrice;
				s.preHistory = generatePreHistory(s, 66);
				if (s.preHistory.length > 0) {
					s.preHistory[s.preHistory.length - 1] = anchorPrice;
				}
				s.ltp = savedLtp;
			}
		});
		marketStocks.forEach(function (s) {
			if (INDEX_CONSTITUENTS[s.ticker]) {
				s.preHistory = generateIndexPreHistory(s, INDEX_CONSTITUENTS[s.ticker]);
			}
			s.preOHLC = buildPreOHLC(s, state.candlePeriod);
		});
		
		if (activeTicker && stockMap[activeTicker]) {
			state.activeStock = stockMap[activeTicker];
			selectStock(state.activeStock);
		} else {
			state.activeStock = marketStocks[0] || null;
		}
		return true;
	} catch (e) {
		console.error("Load failed:", e);
		return false;
	}
}

function wipeGameData() {
	if (confirm("Are you sure you want to permanently delete all game data? This cannot be undone!")) {
		_isWiping = true;
		if (_saveDebounceTimer) {
			clearTimeout(_saveDebounceTimer);
			_saveDebounceTimer = null;
		}
		try { localStorage.clear(); } catch(e) { console.error(e); }
		location.reload();
	}
}


export { generateChecksum, saveGame, saveGameDebounced, loadGame, wipeGameData };
