import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Settings, Bell, Activity, Database, AlertTriangle, Layers } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useMarketData } from './hooks/useMarketData';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import contractsData from './contracts_nsefo.json';

function cn(...inputs) {
    return twMerge(clsx(inputs));
}

const App = () => {
    const [debugLogs, setDebugLogs] = useState([]);

    // Cache for tracking price levels to filter noise
    // Key: `${token}_${side}_${price}` -> Value: quantity
    const priceLevels = React.useRef({});

    const addDebug = useCallback((msg) => {
        setDebugLogs(prev => [msg, ...prev].slice(0, 8));
    }, []);

    const handleRawMessage = useCallback((type, data) => {
        if (type !== 'Info') {
            addDebug(`Server: ${type} received`);
        }
    }, [addDebug]);

    const { status, depthData, indexData, subscribe } = useMarketData(true, handleRawMessage);

    const [config, setConfig] = useState({
        index: 'NIFTY',
        strike: '25800',
        type: 'CE',
        expiry: '',
        side: 'bid',
        quantity: 5000,
        token: '57133'
    });

    const [logs, setLogs] = useState([]);
    const [activeNotifications, setActiveNotifications] = useState([]);
    const [foundContract, setFoundContract] = useState(null);

    const handleSyncToken = useCallback(() => {
        const strikeVal = Number(config.strike).toFixed(5);

        const findMatch = (type) => {
            // Map UI Index to Data Symbol
            let searchIndex = config.index;
            if (config.index === 'SENSEX') searchIndex = 'BSX';
            // BANKEX -> BKX if added later

            const matches = contractsData.filter(c =>
                c.s === searchIndex &&
                Number(c.st).toFixed(5) === strikeVal &&
                c.p === type
            );
            if (matches.length > 0) {
                if (config.expiry) {
                    return matches.find(c => c.e === config.expiry) || matches[0];
                } else {
                    const today = new Date().toISOString().split('T')[0];
                    return matches.find(c => c.e >= today) || matches[0];
                }
            }
            return null;
        };

        if (config.type === 'Both') {
            const ceMatch = findMatch('CE');
            const peMatch = findMatch('PE');

            if (ceMatch && peMatch) {
                setConfig(prev => ({
                    ...prev,
                    token: `${ceMatch.t},${peMatch.t}`,
                    expiry: ceMatch.e
                }));
                setFoundContract({ d: `${ceMatch.d} & PE`, t: `${ceMatch.t},${peMatch.t}` });
                addDebug(`Sync: Found Both CE & PE`);
            } else {
                addDebug(`Error: Could not find both CE & PE for ${config.index} ${config.strike}`);
            }
        } else {
            const match = findMatch(config.type);
            if (match) {
                setConfig(prev => ({
                    ...prev,
                    token: match.t,
                    expiry: match.e
                }));
                setFoundContract(match);
                addDebug(`Sync: Found ${match.d}`);
            } else {
                addDebug(`Error: No contract for ${config.index} ${config.strike} ${config.type}`);
                setFoundContract(null);
            }
        }
    }, [config, addDebug]);

    // Available expiries for the current strike
    const availableExpiries = useMemo(() => {
        const strikeVal = Number(config.strike).toFixed(5);

        let searchIndex = config.index;
        if (config.index === 'SENSEX') searchIndex = 'BSX';

        const filtered = contractsData.filter(c =>
            c.s === searchIndex &&
            Number(c.st).toFixed(5) === strikeVal &&
            (config.type === 'Both' ? (c.p === 'CE' || c.p === 'PE') : c.p === config.type)
        );
        return [...new Set(filtered.map(c => c.e))].sort();
    }, [config.index, config.strike, config.type]);

    // Update expiry when availableExpiries change if current expiry is not in the list
    useEffect(() => {
        if (availableExpiries.length > 0 && !availableExpiries.includes(config.expiry)) {
            const today = new Date().toISOString().split('T')[0];
            const nextBest = availableExpiries.find(e => e >= today) || availableExpiries[0];
            setConfig(prev => ({ ...prev, expiry: nextBest }));
        }
    }, [availableExpiries, config.expiry]);

    const [monitoredTkn, setMonitoredTkn] = useState('');

    // Remove heavy logging for stability
    // useEffect(() => {
    //     console.log("[App] monitoredTkn:", monitoredTkn);
    // }, [depthData, monitoredTkn]);

    const handleSubscribe = () => {
        if (!config.token) {
            addDebug("Error: No Token ID provided");
            return;
        }
        const tokens = config.token.split(',');
        addDebug(`Subscribing to: ${tokens.join(', ')}`);

        const quotes = tokens.map((t, idx) => {
            let symbolSuffix = config.type;
            if (config.type === 'Both') {
                symbolSuffix = idx === 0 ? 'CE' : 'PE';
            }
            return {
                Xchg: config.index === 'SENSEX' ? 'BSEFO' : 'NSEFO',
                Tkn: t.trim(),
                Symbol: `${config.index} ${config.strike} ${symbolSuffix}`
            };
        });

        subscribe(quotes);
        setMonitoredTkn(config.token);
        addDebug(`Monitoring Started for: ${config.token}`);
    };

    // Monitor Logic
    useEffect(() => {
        if (!monitoredTkn) return;
        const tokens = monitoredTkn.split(',').map(t => t.trim());

        tokens.forEach(tkn => {
            const depth = depthData[tkn] || depthData[Number(tkn)];
            if (!depth) return;

            const sides = config.side === 'both' ? ['bid', 'ask'] : [config.side];

            sides.forEach(side => {
                const depths = depth.depths || [];

                // Use filter instead of find to catch ALL qualifying levels (e.g., both 4.95 and 4.85)
                const qualifyingDepths = depths.filter(d => {
                    const qty = side === 'bid' ? d.BQ : d.SQ;
                    return qty >= config.quantity;
                });

                qualifyingDepths.forEach(matchingDepth => {
                    const observedQty = side === 'bid' ? matchingDepth.BQ : matchingDepth.SQ;
                    const price = side === 'bid' ? matchingDepth.BP : matchingDepth.SP;

                    // Smart Filtering Logic: HIGH WATER MARK Strategy
                    // Use fixed precision (5 decimals) for price key to avoid floating point mismatches
                    const priceKey = Number(price).toFixed(5);
                    const levelKey = `${tkn}_${side}_${priceKey}`;
                    const maxQty = priceLevels.current[levelKey] || 0;

                    // Only trigger if we break the previous High Water Mark for this level
                    if (observedQty > maxQty) {
                        // Update the High Water Mark
                        priceLevels.current[levelKey] = observedQty;

                        // Deduce type (CE/PE) from depth if possible, or just use config
                        // For "Both" we need to know which token this is
                        let currentType = config.type;
                        if (config.type === 'Both') {
                            // Very basic check: first token in "Both" is CE, second is PE
                            currentType = (tkn === tokens[0]) ? 'CE' : 'PE';
                        }

                        triggerNotification({
                            index: config.index,
                            strike: config.strike,
                            type: currentType,
                            side: side,
                            observedQty,
                            price,
                            time: new Date().toLocaleTimeString()
                        });
                    }
                });
            });
        });
    }, [depthData, config, monitoredTkn]);

    const triggerNotification = (details) => {
        const logId = `${details.strike}-${details.type}-${details.side}-${details.observedQty}`;
        setLogs(prev => {
            if (prev.length > 0 && prev[0].id === logId) return prev;
            return [{ ...details, id: logId }, ...prev].slice(0, 50);
        });

        if (!activeNotifications.find(n => n.id === logId)) {
            const newNotif = { ...details, id: logId, expires: Date.now() + 5000 };
            setActiveNotifications(prev => [...prev, newNotif]);

            setTimeout(() => {
                setActiveNotifications(prev => prev.filter(n => n.id !== logId));
            }, 5000); // Reduced to 5s as requested
        }
    };

    return (
        <div className="min-h-screen p-8 space-y-8 max-w-7xl mx-auto">
            {/* Header */}
            <header className="flex justify-between items-center pb-6 border-b border-white/10">
                <div>
                    <h1 className="text-3xl font-bold gradient-text">MT Data Monitor</h1>
                    <p className="text-white/40 text-sm flex items-center gap-2 mt-1">
                        <span className={cn("w-2 h-2 rounded-full", status === 'connected' ? 'bg-success animate-pulse' : 'bg-danger')} />
                        Status: <span className="capitalize">{status}</span>
                    </p>
                </div>
                <div className="flex gap-4">
                    <div className="glass px-4 py-2 rounded-xl flex items-center gap-3">
                        <Database size={18} className="text-blue-400" />
                        <div>
                            <p className="text-[10px] uppercase tracking-wider text-white/40">Feed</p>
                            <p className="text-sm font-semibold">MT Data Feed V1.1</p>
                        </div>
                    </div>
                </div>
            </header>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                {/* Left: Configuration */}
                <div className="lg:col-span-4 space-y-6">
                    <section className="glass-card">
                        <div className="flex items-center gap-2 mb-6">
                            <Settings className="text-blue-400" size={20} />
                            <h2 className="text-xl font-semibold">Configuration</h2>
                        </div>

                        <div className="space-y-4">
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="text-xs uppercase text-white/40 mb-1.5 block">Index</label>
                                    <select
                                        className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 bg-card focus:outline-none focus:ring-1 focus:ring-blue-500 text-sm font-medium"
                                        value={config.index}
                                        onChange={e => setConfig({ ...config, index: e.target.value })}
                                    >
                                        <option value="NIFTY">NIFTY</option>
                                        <option value="BANKNIFTY">BANKNIFTY</option>
                                        <option value="FINNIFTY">FINNIFTY</option>
                                        <option value="SENSEX">SENSEX (BSE)</option>
                                    </select>
                                </div>
                                <div className="space-y-1.5">
                                    <label className="text-xs uppercase text-white/40 block">Token ID</label>
                                    <div className="flex gap-2">
                                        <input
                                            type="text"
                                            value={config.token}
                                            onChange={(e) => setConfig({ ...config, token: e.target.value })}
                                            className="w-full min-w-0 bg-slate-900/50 border border-slate-700/50 rounded-lg px-2 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500/50"
                                            placeholder="Token"
                                        />
                                        <button
                                            onClick={handleSyncToken}
                                            className="px-3 py-2 bg-blue-600/20 hover:bg-blue-600/40 border border-blue-500/30 rounded-lg text-[10px] font-bold text-blue-400 transition-colors flex-shrink-0"
                                            title="Find Token"
                                        >
                                            SYNC
                                        </button>
                                    </div>
                                    {foundContract && (
                                        <div className="text-[9px] text-blue-300 truncate italic">
                                            {foundContract.d}
                                        </div>
                                    )}
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="text-xs uppercase text-white/40 mb-1.5 block">Strike Price</label>
                                    <input
                                        type="number"
                                        placeholder="25800"
                                        className="w-full bg-white/5 border border-white/10 rounded-lg px-4 py-2 focus:outline-none focus:ring-1 focus:ring-blue-500 text-sm"
                                        value={config.strike}
                                        onChange={e => setConfig({ ...config, strike: e.target.value })}
                                    />
                                </div>
                                <div>
                                    <label className="text-xs uppercase text-white/40 mb-1.5 block">Option Type</label>
                                    <div className="flex gap-2">
                                        {['CE', 'PE', 'Both'].map(t => (
                                            <button
                                                key={t}
                                                onClick={() => setConfig({ ...config, type: t })}
                                                className={cn(
                                                    "flex-1 py-1.5 rounded-lg border transition-all text-[10px] font-medium",
                                                    config.type === t ? "bg-blue-500/20 border-blue-500 text-blue-400" : "bg-white/5 border-white/10 text-white/60"
                                                )}
                                            >
                                                {t}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>

                            <div>
                                <label className="text-xs uppercase text-white/40 mb-1.5 block">Expiry Date</label>
                                <select
                                    className="w-full bg-white/5 border border-white/10 rounded-lg px-4 py-2 bg-card focus:outline-none focus:ring-1 focus:ring-blue-500 text-sm appearance-none"
                                    value={config.expiry}
                                    onChange={e => setConfig({ ...config, expiry: e.target.value })}
                                >
                                    {availableExpiries.map(e => (
                                        <option key={e} value={e} className="bg-slate-900">{e}</option>
                                    ))}
                                    {availableExpiries.length === 0 && (
                                        <option value="">
                                            {config.index === 'SENSEX' ? 'SENSEX (BSE) not in NSE data' : 'No Match for Strike/Type'}
                                        </option>
                                    )}
                                </select>
                            </div>

                            <div>
                                <label className="text-xs uppercase text-white/40 mb-1.5 block">Trigger Quantity</label>
                                <input
                                    type="number"
                                    placeholder="5000"
                                    className="w-full bg-white/5 border border-white/10 rounded-lg px-4 py-2 focus:outline-none focus:ring-1 focus:ring-blue-500 text-sm"
                                    value={config.quantity}
                                    onChange={e => setConfig({ ...config, quantity: parseInt(e.target.value) || 0 })}
                                />
                            </div>

                            <div>
                                <label className="text-xs uppercase text-white/40 mb-1.5 block">Side</label>
                                <div className="flex gap-2">
                                    {['bid', 'ask', 'both'].map(s => (
                                        <button
                                            key={s}
                                            onClick={() => setConfig({ ...config, side: s })}
                                            className={cn(
                                                "flex-1 py-1.5 rounded-lg border transition-all text-[10px] font-medium capitalize",
                                                config.side === s ? "bg-blue-500/20 border-blue-500 text-blue-400" : "bg-white/5 border-white/10 text-white/60"
                                            )}
                                        >
                                            {s}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <button
                                onClick={handleSubscribe}
                                className="w-full bg-blue-600 hover:bg-blue-500 text-white font-bold py-3 rounded-xl mt-4 transition-all shadow-lg shadow-blue-500/25 flex items-center justify-center gap-2"
                            >
                                <Activity size={18} />
                                Start Monitoring
                            </button>

                            {/* Debug Logs */}
                            <div className="mt-4 p-3 bg-black/40 rounded-lg border border-white/5">
                                <p className="text-[10px] uppercase text-white/30 mb-2">Live Feed Activity</p>
                                <div className="space-y-1">
                                    {debugLogs.map((log, i) => (
                                        <div key={i} className="text-[10px] font-mono text-white/60">{`> ${log}`}</div>
                                    ))}
                                </div>
                            </div>
                            <div className="mt-2 text-[9px] text-white/40 font-mono space-y-1 border-t border-white/5 pt-2">
                                <p>Depth Tracked: {Object.keys(depthData || {}).join(', ') || 'None'}</p>
                                <p>Index Tracked: {Object.keys(indexData || {}).join(', ') || 'None'}</p>
                            </div>
                        </div>
                    </section>
                </div>

                {/* Right: Live Data & Logs */}
                <div className="lg:col-span-8 space-y-6">
                    {/* Depth Display */}
                    <div className="space-y-6">
                        {monitoredTkn.split(',').map((tkn, idx) => {
                            const trimmedTkn = tkn.trim();
                            const currentDepth = depthData[trimmedTkn] || depthData[Number(trimmedTkn)];

                            let label = config.type;
                            if (config.type === 'Both') {
                                label = idx === 0 ? 'CALL (CE)' : 'PUT (PE)';
                            }

                            return (
                                <div key={trimmedTkn} className="glass-card">
                                    <div className="flex items-center justify-between mb-4">
                                        <div className="flex items-center gap-2">
                                            <Layers className={cn(idx === 0 ? "text-emerald-400" : "text-purple-400")} size={18} />
                                            <h2 className="text-lg font-semibold">{label} Depth</h2>
                                        </div>
                                        <div className="text-[10px] text-white/40 font-mono">
                                            Tkn: {trimmedTkn} | {config.index} {config.strike}
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 gap-6">
                                        {/* Bids */}
                                        <div className="space-y-2">
                                            <h3 className="text-success text-[10px] font-bold uppercase tracking-wider border-l-2 border-success pl-2">Bids</h3>
                                            <div className="space-y-1">
                                                {[...Array(5)].map((_, i) => {
                                                    const d = currentDepth?.depths?.[i];
                                                    return (
                                                        <div key={i} className="flex justify-between items-center bg-white/5 px-3 py-1.5 rounded border border-white/5">
                                                            <span className="font-mono text-success text-xs">{d?.BP || '---'}</span>
                                                            <span className={cn("font-bold text-xs", (d?.BQ && d?.BQ >= config.quantity) ? "text-yellow-400 animate-pulse" : "text-white/60")}>
                                                                {d?.BQ || '0'}
                                                            </span>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                        {/* Ask */}
                                        <div className="space-y-2">
                                            <h3 className="text-danger text-[10px] font-bold uppercase tracking-wider border-r-2 border-danger pr-2 text-right">Asks</h3>
                                            <div className="space-y-1">
                                                {[...Array(5)].map((_, i) => {
                                                    const d = currentDepth?.depths?.[i];
                                                    return (
                                                        <div key={i} className="flex justify-between items-center bg-white/5 px-3 py-1.5 rounded border border-white/5">
                                                            <span className={cn("font-bold text-xs", (d?.SQ && d?.SQ >= config.quantity) ? "text-yellow-400 animate-pulse" : "text-white/60")}>
                                                                {d?.SQ || '0'}
                                                            </span>
                                                            <span className="font-mono text-danger text-xs">{d?.SP || '---'}</span>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    {/* Logs Table */}
                    <div className="glass-card">
                        <div className="flex items-center gap-2 mb-6">
                            <Bell className="text-yellow-400" size={20} />
                            <h2 className="text-xl font-semibold">Observed Quantity Logs</h2>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-left">
                                <thead className="text-[10px] uppercase tracking-wider text-white/40 border-b border-white/10">
                                    <tr>
                                        <th className="pb-3 px-2">Index</th>
                                        <th className="pb-3 px-2">Strike</th>
                                        <th className="pb-3 px-2">Type</th>
                                        <th className="pb-3 px-2">Side</th>
                                        <th className="pb-3 px-2 text-right">Qty</th>
                                        <th className="pb-3 px-2 text-right">Price</th>
                                        <th className="pb-3 px-2 text-right">Time</th>
                                    </tr>
                                </thead>
                                <tbody className="text-xs">
                                    {logs.map((log, i) => (
                                        <motion.tr
                                            initial={{ opacity: 0, y: -10 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            key={`${log.id}-${i}`}
                                            className="border-b border-white/5 hover:bg-white/5 transition-colors"
                                        >
                                            <td className="py-3 px-2">{log.index}</td>
                                            <td className="py-3 px-2 font-mono">{log.strike}</td>
                                            <td className="py-3 px-2">{log.type}</td>
                                            <td className="py-3 px-2 font-semibold capitalize">
                                                <span className={cn("px-2 py-0.5 rounded-full text-[9px]", log.side === 'bid' ? 'bg-success/20 text-success' : 'bg-danger/20 text-danger')}>
                                                    {log.side}
                                                </span>
                                            </td>
                                            <td className="py-3 px-2 text-right font-bold text-yellow-400">{log.observedQty}</td>
                                            <td className="py-3 px-2 text-right font-mono">{Number(log.price).toFixed(5)}</td>
                                            <td className="py-3 px-2 text-right text-white/40">{log.time}</td>
                                        </motion.tr>
                                    ))}
                                    {logs.length === 0 && (
                                        <tr>
                                            <td colSpan={7} className="py-8 text-center text-white/20 italic">No alerts triggered yet...</td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>

            {/* Notifications Container - Top Right & Campact */}
            <div className="fixed top-4 right-4 space-y-2 w-80 z-50">
                <AnimatePresence>
                    {activeNotifications.map((n) => (
                        <motion.div
                            key={n.id}
                            initial={{ x: 100, opacity: 0, scale: 0.9 }}
                            animate={{ x: 0, opacity: 1, scale: 1 }}
                            exit={{ x: 100, opacity: 0, scale: 0.9 }}
                            className="glass p-3 rounded-xl border border-yellow-400/30 shadow-[0_0_30px_-10px_rgba(234,179,8,0.3)] relative overflow-hidden"
                        >
                            <div className="flex items-start gap-3">
                                <div className="bg-yellow-400/20 p-2 rounded-lg">
                                    <AlertTriangle className="text-yellow-400" size={18} />
                                </div>
                                <div className="flex-1 min-w-0">
                                    <h4 className="font-bold text-yellow-400 text-sm leading-tight">Big Order Detected!</h4>
                                    <div className="text-xs mt-1 grid grid-cols-2 gap-x-2 gap-y-0.5">
                                        <span className="text-white/40 uppercase text-[9px]">Symbol</span>
                                        <span className="font-bold text-right truncate">{n.index} {n.strike} {n.type}</span>

                                        <span className="text-white/40 uppercase text-[9px]">Price</span>
                                        <span className="font-mono font-bold text-right text-white">{Number(n.price).toFixed(5)}</span>

                                        <span className="text-white/40 uppercase text-[9px]">Side</span>
                                        <span className={cn("font-bold text-right capitalize", n.side === 'bid' ? 'text-success' : 'text-danger')}>{n.side}</span>

                                        <span className="text-white/40 uppercase text-[9px]">Qty</span>
                                        <span className="font-bold text-right text-yellow-400">{n.observedQty}</span>
                                    </div>
                                </div>
                            </div>
                            <motion.div
                                initial={{ width: "100%" }}
                                animate={{ width: "0%" }}
                                transition={{ duration: 5, ease: "linear" }}
                                className="absolute bottom-0 left-0 h-0.5 bg-yellow-400/50"
                            />
                        </motion.div>
                    ))}
                </AnimatePresence>
            </div>
        </div>
    );
};

export default App;
