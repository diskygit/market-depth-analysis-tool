import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Settings, Bell, Layers, Database, Activity, RefreshCw, ChevronDown, Check, Trash2, X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import contractsData from '../contracts_nsefo.json';

function cn(...inputs) {
    return twMerge(clsx(inputs));
}

// Helper to generate range of strikes
const getStrikeRange = (center, step, count = 10) => {
    const start = center - (step * (count / 2));
    return Array.from({ length: count + 1 }, (_, i) => start + (i * step));
};

const MonitorDashboard = ({
    id,
    isActive,
    depthData,
    status,
    subscribe,
    addGlobalNotification,
    visibleElements
}) => {
    // Local State
    const [config, setConfig] = useState({
        index: 'NIFTY',
        centerStrike: '25800', // Used to generate dropdown
        selectedStrikes: [],   // Array of strings: ['25800', '25900']
        type: 'CE',
        expiry: '',
        side: 'bid',
        quantity: 5000
    });

    const [monitoredTokens, setMonitoredTokens] = useState(() => {
        const saved = localStorage.getItem(`mt_monitored_tokens_${id}`);
        return saved ? JSON.parse(saved) : [];
    });
    const [logs, setLogs] = useState(() => {
        const saved = localStorage.getItem(`mt_logs_${id}`);
        return saved ? JSON.parse(saved) : [];
    });

    useEffect(() => {
        localStorage.setItem(`mt_monitored_tokens_${id}`, JSON.stringify(monitoredTokens));
    }, [monitoredTokens, id]);

    useEffect(() => {
        localStorage.setItem(`mt_logs_${id}`, JSON.stringify(logs));
    }, [logs, id]);

    // Re-subscription effect for persisted tokens
    useEffect(() => {
        if (status === 'connected' && monitoredTokens.length > 0) {
            const tokensToSub = monitoredTokens.map(item => ({
                Xchg: item.index === 'SENSEX' ? 'BSEFO' : 'NSEFO',
                Tkn: item.tkn,
                Symbol: item.symbol
            }));
            subscribe(tokensToSub);
        }
    }, [status, subscribe, monitoredTokens.length]); // Re-sub when connected or if tokens added
    const priceLevels = useRef({});

    // Dropdown State
    const [isStrikeDropdownOpen, setIsStrikeDropdownOpen] = useState(false);

    // Derived: Available Strikes based on Center
    const availableStrikesOptions = useMemo(() => {
        const center = parseInt(config.centerStrike) || 0;
        if (center === 0) return [];

        let step = 50;
        if (config.index === 'BANKNIFTY' || config.index === 'SENSEX') step = 100;

        return getStrikeRange(center, step, 10);
    }, [config.index, config.centerStrike]);

    // Derived: Available Expiries (Global for the index/strike combo roughly)
    // We just pick expiries for the center strike to populate the list
    const availableExpiries = useMemo(() => {
        const strikeVal = Number(config.centerStrike).toFixed(5);
        let searchIndex = config.index === 'SENSEX' ? 'BSX' : config.index;
        const filtered = contractsData.filter(c =>
            c.s === searchIndex &&
            // Broad check: just get expiries for this index really, or strictly matches
            // Optimizing: just get expiries for the index generally to avoid strict empty lists
            c.s === searchIndex
        );
        // Better: Filter by matched center strike to ensure validity
        const exactMatches = filtered.filter(c => Number(c.st).toFixed(5) === strikeVal);
        const source = exactMatches.length > 0 ? exactMatches : filtered;

        return [...new Set(source.map(c => c.e))].sort();
    }, [config.index, config.centerStrike]);

    // Auto-select expiry
    useEffect(() => {
        if (availableExpiries.length > 0 && !availableExpiries.includes(config.expiry)) {
            const today = new Date().toISOString().split('T')[0];
            setConfig(prev => ({ ...prev, expiry: availableExpiries.find(e => e >= today) || availableExpiries[0] }));
        }
    }, [availableExpiries, config.expiry]);


    // Toggle Strike Selection
    const toggleStrike = (strike) => {
        const str = strike.toString();
        setConfig(prev => {
            const current = prev.selectedStrikes;
            if (current.includes(str)) {
                return { ...prev, selectedStrikes: current.filter(s => s !== str) };
            } else {
                return { ...prev, selectedStrikes: [...current, str].sort((a, b) => Number(a) - Number(b)) };
            }
        });
    };

    // START MONITORING
    const handleSubscribe = () => {
        const tokensToSub = [];
        const newMonitoredList = [];

        let searchIndex = config.index === 'SENSEX' ? 'BSX' : config.index;

        // For each selected strike, find the token(s)
        config.selectedStrikes.forEach(strike => {
            const strikeVal = Number(strike).toFixed(5);

            const findMatch = (type) => {
                return contractsData.find(c =>
                    c.s === searchIndex &&
                    Number(c.st).toFixed(5) === strikeVal &&
                    c.p === type &&
                    c.e === config.expiry
                );
            };

            const typesToFind = config.type === 'Both' ? ['CE', 'PE'] : [config.type];

            typesToFind.forEach(type => {
                const match = findMatch(type);
                if (match) {
                    const token = match.t;
                    const symbol = `${config.index} ${strike} ${type}`;

                    tokensToSub.push({
                        Xchg: config.index === 'SENSEX' ? 'BSEFO' : 'NSEFO',
                        Tkn: token,
                        Symbol: symbol
                    });

                    newMonitoredList.push({
                        id: `${token}_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
                        tkn: token,
                        symbol: symbol,
                        strike: strike,
                        type: type,
                        side: config.side,
                        quantity: config.quantity,
                        expiry: config.expiry,
                        index: config.index
                    });
                }
            });
        });

        if (tokensToSub.length === 0) return;

        subscribe(tokensToSub);
        setMonitoredTokens(prev => [...prev, ...newMonitoredList]);

        // Reset selection for next configuration
        setConfig(prev => ({ ...prev, selectedStrikes: [] }));
        setIsStrikeDropdownOpen(false);
    };

    const removeMonitor = (id) => {
        setMonitoredTokens(prev => prev.filter(m => m.id !== id));
    };

    const clearAllMonitors = () => {
        setMonitoredTokens([]);
    };


    // CORE LOGIC loop
    useEffect(() => {
        if (monitoredTokens.length === 0) return;

        monitoredTokens.forEach(item => {
            const tkn = item.tkn;
            const depth = depthData[tkn] || depthData[Number(tkn)];
            if (!depth) return;

            const sides = item.side === 'both' ? ['bid', 'ask'] : [item.side];

            sides.forEach(side => {
                const depths = depth.depths || [];
                const qualifyingDepths = depths.filter(d => {
                    const qty = side === 'bid' ? d.BQ : d.SQ;
                    return qty >= item.quantity;
                });

                qualifyingDepths.forEach(matchingDepth => {
                    const observedQty = side === 'bid' ? matchingDepth.BQ : matchingDepth.SQ;
                    const price = side === 'bid' ? matchingDepth.BP : matchingDepth.SP;
                    const priceKey = Number(price).toFixed(5);
                    const levelKey = `${item.id}_${side}_${priceKey}`; // Use item.id to keep alerts separate

                    const state = priceLevels.current[levelKey] || { maxQty: 0, lastAlertQty: 0, lastAlertTime: 0 };

                    const now = Date.now();
                    const timeDiff = now - state.lastAlertTime;
                    const isQtyHigher = observedQty > state.maxQty;

                    let shouldAlert = false;

                    if (isQtyHigher) {
                        shouldAlert = true;
                        state.maxQty = observedQty;
                    } else {
                        const qtyChange = Math.abs(observedQty - state.lastAlertQty) / state.lastAlertQty;
                        if (timeDiff > 2000 || (qtyChange > 0.05 && timeDiff > 500)) {
                            shouldAlert = true;
                        }
                    }

                    if (shouldAlert) {
                        state.lastAlertQty = observedQty;
                        state.lastAlertTime = now;
                        priceLevels.current[levelKey] = state;

                        const details = {
                            index: item.index,
                            strike: item.strike,
                            type: item.type,
                            side,
                            observedQty,
                            price,
                            time: new Date().toLocaleTimeString()
                        };
                        const logId = `${item.id}-${side}-${observedQty}-${now}`;

                        setLogs(prev => [{ ...details, id: logId }, ...prev].slice(0, 100));
                        addGlobalNotification({ ...details, id: logId });
                    }
                });
            });
        });
    }, [depthData, monitoredTokens]);


    return (
        <div className={cn("space-y-3 h-full overflow-hidden flex-col", isActive ? "flex" : "hidden")}>

            {/* 1. CONFIG BAR */}
            {visibleElements.config && (
                <section className="glass-card p-2 flex flex-wrap items-center gap-3 flex-shrink-0 z-20 relative">
                    {/* Index */}
                    <div className="space-y-0.5">
                        <label className="text-[9px] uppercase text-white/40 block">Index</label>
                        <select className="bg-white/5 border border-white/10 rounded px-2 py-1 text-[10px] w-20 focus:ring-1 focus:ring-blue-500 outline-none"
                            value={config.index} onChange={e => setConfig({ ...config, index: e.target.value })}>
                            <option className="bg-[#0f1115] text-white">NIFTY</option>
                            <option className="bg-[#0f1115] text-white">BANKNIFTY</option>
                            <option className="bg-[#0f1115] text-white">FINNIFTY</option>
                            <option className="bg-[#0f1115] text-white">SENSEX</option>
                        </select>
                    </div>

                    {/* Multi-Strike Selector */}
                    <div className="space-y-0.5 relative">
                        <label className="text-[9px] uppercase text-white/40 block">Strikes</label>
                        <div className="flex gap-1">
                            <input
                                type="number"
                                placeholder="Center"
                                className="bg-white/5 border border-white/10 rounded px-2 py-1 w-16 text-[10px] focus:ring-1 focus:ring-blue-500 outline-none"
                                value={config.centerStrike}
                                onChange={e => setConfig({ ...config, centerStrike: e.target.value })}
                            />
                            <button
                                onClick={() => setIsStrikeDropdownOpen(!isStrikeDropdownOpen)}
                                className={cn("px-2 py-1 border border-white/10 rounded flex items-center gap-1 text-[10px] min-w-[60px] justify-between",
                                    config.selectedStrikes.length > 0 ? "bg-blue-500/20 text-blue-400 border-blue-500/30" : "bg-white/5 text-white/60")}
                            >
                                {config.selectedStrikes.length > 0 ? `${config.selectedStrikes.length} Selected` : "Select"}
                                <ChevronDown size={10} />
                            </button>
                        </div>

                        {/* Dropdown Panel */}
                        {isStrikeDropdownOpen && (
                            <div className="absolute top-full left-0 mt-1 w-40 bg-[#0f1115] border border-white/10 rounded-lg shadow-xl p-2 z-[999] max-h-60 overflow-y-auto">
                                <div className="text-[9px] uppercase text-white/30 mb-2 font-bold tracking-wider">Select Strikes</div>
                                <div className="space-y-1">
                                    {availableStrikesOptions.map(strike => (
                                        <div
                                            key={strike}
                                            onClick={() => toggleStrike(strike)}
                                            className="flex items-center gap-2 px-2 py-1.5 hover:bg-white/5 rounded cursor-pointer text-[10px]"
                                        >
                                            <div className={cn("w-3 h-3 rounded border flex items-center justify-center",
                                                config.selectedStrikes.includes(strike.toString()) ? "bg-blue-600 border-blue-600" : "border-white/20")}>
                                                {config.selectedStrikes.includes(strike.toString()) && <Check size={8} />}
                                            </div>
                                            <span className={config.selectedStrikes.includes(strike.toString()) ? "text-white font-medium" : "text-white/60"}>
                                                {strike}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Standard Controls */}
                    <div className="space-y-0.5">
                        <label className="text-[9px] uppercase text-white/40 block">Type</label>
                        <div className="flex bg-white/5 rounded border border-white/10">
                            {['CE', 'PE', 'Both'].map(t => (
                                <button key={t} onClick={() => setConfig({ ...config, type: t })}
                                    className={cn("px-2 py-1 text-[9px]", config.type === t ? "bg-blue-500 text-white" : "text-white/60")}>
                                    {t}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="space-y-0.5">
                        <label className="text-[9px] uppercase text-white/40 block">Expiry</label>
                        <select className="bg-white/5 border border-white/10 rounded px-2 py-1 text-[10px] w-24 focus:ring-1 focus:ring-blue-500 outline-none"
                            value={config.expiry} onChange={e => setConfig({ ...config, expiry: e.target.value })}>
                            {availableExpiries.map(e => <option key={e} value={e} className="bg-[#0f1115] text-white">{e.split('T')[0]}</option>)}
                        </select>
                    </div>

                    <div className="space-y-0.5">
                        <label className="text-[9px] uppercase text-white/40 block">Qty</label>
                        <input type="number" className="bg-white/5 border border-white/10 rounded px-2 py-1 w-16 text-[10px] focus:ring-1 focus:ring-blue-500 outline-none"
                            value={config.quantity} onChange={e => setConfig({ ...config, quantity: parseInt(e.target.value) || 0 })} />
                    </div>

                    <div className="space-y-0.5">
                        <label className="text-[9px] uppercase text-white/40 block">Side</label>
                        <div className="flex bg-white/5 rounded border border-white/10">
                            {['bid', 'ask', 'both'].map(s => (
                                <button key={s} onClick={() => setConfig({ ...config, side: s })}
                                    className={cn("px-2 py-1 text-[9px] capitalize", config.side === s ? "bg-blue-500 text-white" : "text-white/60")}>
                                    {s}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="flex gap-2 ml-auto">
                        <button onClick={handleSubscribe} className="bg-blue-600 hover:bg-blue-500 text-white font-bold py-1 px-4 rounded text-[10px] h-7 shadow-lg shadow-blue-500/20 flex items-center gap-2">
                            Add to Monitor
                        </button>
                        <button onClick={clearAllMonitors} className="bg-red-500/10 text-red-500 hover:bg-red-500/20 border border-red-500/20 font-bold py-1 px-3 rounded text-[10px] h-7 flex items-center gap-2">
                            <Trash2 size={10} /> Clear
                        </button>
                    </div>
                </section>
            )}

            {/* 2. MULTI-STRIKE DEPTHS GRID */}
            {/* Scrollable container for depth blocks */}
            <div className="flex-shrink-0 max-h-[40vh] overflow-y-auto px-1">
                <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
                    {monitoredTokens.map((item, idx) => {
                        const tkn = item.tkn;
                        const currentDepth = depthData[tkn] || depthData[Number(tkn)];
                        const label = item.type; // CE or PE

                        // Visibility Check
                        if (label === 'CE' && !visibleElements.ceDepth) return null;
                        if (label === 'PE' && !visibleElements.peDepth) return null;

                        return (
                            <div key={item.id} className="glass-card p-2 border border-white/5 relative group">
                                <button
                                    onClick={() => removeMonitor(item.id)}
                                    className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity z-10 shadow-lg"
                                >
                                    <X size={10} />
                                </button>
                                <div className="flex items-center justify-between mb-1">
                                    <span className={cn("text-xs font-bold", label === 'CE' ? "text-emerald-400" : "text-purple-400")}>
                                        {item.strike} {label}
                                    </span>
                                    <span className="text-white/20 text-[8px] font-mono">{tkn}</span>
                                </div>
                                <div className="flex items-center gap-2 mb-2 text-[9px] text-white/40 font-medium">
                                    <span className="bg-white/5 px-1.5 py-0.5 rounded border border-white/5">Qty: {item.quantity}</span>
                                    <span className="bg-white/5 px-1.5 py-0.5 rounded border border-white/5 capitalize">{item.side}</span>
                                </div>
                                <div className="grid grid-cols-2 gap-2 text-[10px]">
                                    {item.side !== 'ask' && (
                                        <div className="space-y-0.5">
                                            {[...Array(5)].map((_, i) => {
                                                const d = currentDepth?.depths?.[i];
                                                return (
                                                    <div key={`b-${i}`} className="flex justify-between bg-black/20 px-1.5 py-0.5 rounded">
                                                        <span className="text-success">{d?.BP || '-'}</span>
                                                        <span className={d?.BQ >= item.quantity ? "text-yellow-400 font-bold" : "text-white/60"}>{d?.BQ || '0'}</span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                    {item.side !== 'bid' && (
                                        <div className="space-y-0.5">
                                            {[...Array(5)].map((_, i) => {
                                                const d = currentDepth?.depths?.[i];
                                                return (
                                                    <div key={`a-${i}`} className="flex justify-between bg-black/20 px-1.5 py-0.5 rounded">
                                                        <span className={d?.SQ >= item.quantity ? "text-yellow-400 font-bold" : "text-white/60"}>{d?.SQ || '0'}</span>
                                                        <span className="text-danger">{d?.SP || '-'}</span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>

            {/* 3. CONSOLIDATED LOGS */}
            {visibleElements.logs && (
                <div className="glass-card flex-1 min-h-0 flex flex-col p-0 overflow-hidden">
                    <div className="px-3 py-2 border-b border-white/5 flex items-center justify-between bg-white/5">
                        <div className="flex items-center gap-2">
                            <Bell size={12} className="text-yellow-400" />
                            <span className="text-[10px] font-bold uppercase tracking-wider text-white/60">Consolidated Alerts</span>
                        </div>
                        <span className="text-[9px] text-white/30">{logs.length} events</span>
                    </div>
                    <div className="overflow-auto flex-1 min-h-0 w-full relative border-t border-white/5">
                        <table className="w-max min-w-full text-left whitespace-nowrap">
                            <thead className="text-base font-bold uppercase text-white/50 sticky top-0 bg-[#0f1115] z-10">
                                <tr>
                                    <th className="py-4 px-6">Time</th>
                                    <th className="py-4 px-6">Symbol</th>
                                    <th className="py-4 px-6">Side</th>
                                    <th className="py-4 px-6 text-right">Price</th>
                                    <th className="py-4 px-8 text-right">Qty</th>
                                </tr>
                            </thead>
                            <tbody className="text-xl font-medium">
                                {logs.map((log, i) => (
                                    <tr key={`${log.id}-${i}`} className="border-b border-white/5 hover:bg-white/5">
                                        <td className="py-3 px-6 text-white/40 font-mono">{log.time}</td>
                                        <td className="py-3 px-6 font-bold">
                                            <span className={log.type === 'CE' ? "text-emerald-400" : "text-purple-400"}>
                                                {log.strike} {log.type}
                                            </span>
                                        </td>
                                        <td className={cn("py-3 px-6 capitalize", log.side === 'bid' ? "text-success" : "text-danger")}>{log.side}</td>
                                        <td className="py-3 px-6 text-right font-mono text-white/80">{Number(log.price).toFixed(5)}</td>
                                        <td className="py-3 px-8 text-right font-bold text-yellow-400">{log.observedQty}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
};

export default MonitorDashboard;
