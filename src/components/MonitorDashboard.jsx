import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Settings, Bell, Layers, Database, Activity, RefreshCw } from 'lucide-react';
import { motion } from 'framer-motion';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import contractsData from '../contracts_nsefo.json';

function cn(...inputs) {
    return twMerge(clsx(inputs));
}

const MonitorDashboard = ({
    id,
    isActive,
    depthData,
    subscribe,
    addGlobalNotification,
    visibleElements
}) => {
    // Local State for this Monitor
    const [config, setConfig] = useState({
        index: 'NIFTY',
        strike: '25800',
        type: 'CE',
        expiry: '',
        side: 'bid',
        quantity: 5000,
        token: ''
    });

    const [logs, setLogs] = useState([]);
    const [monitoredTkn, setMonitoredTkn] = useState('');
    const priceLevels = React.useRef({});

    // Sync Token Logic (Compact)
    const handleSyncToken = useCallback(() => {
        const strikeVal = Number(config.strike).toFixed(5);
        let searchIndex = config.index === 'SENSEX' ? 'BSX' : config.index;

        const findMatch = (type) => {
            const matches = contractsData.filter(c =>
                c.s === searchIndex && Number(c.st).toFixed(5) === strikeVal && c.p === type
            );
            return matches.length > 0
                ? (config.expiry ? matches.find(c => c.e === config.expiry) || matches[0] : matches.find(c => c.e >= new Date().toISOString().split('T')[0]) || matches[0])
                : null;
        };

        if (config.type === 'Both') {
            const ce = findMatch('CE');
            const pe = findMatch('PE');
            if (ce && pe) {
                setConfig(prev => ({ ...prev, token: `${ce.t},${pe.t}`, expiry: ce.e }));
            }
        } else {
            const match = findMatch(config.type);
            if (match) setConfig(prev => ({ ...prev, token: match.t, expiry: match.e }));
        }
    }, [config.index, config.strike, config.type, config.expiry]);

    // Available Expiries
    const availableExpiries = useMemo(() => {
        const strikeVal = Number(config.strike).toFixed(5);
        let searchIndex = config.index === 'SENSEX' ? 'BSX' : config.index;
        const filtered = contractsData.filter(c =>
            c.s === searchIndex && Number(c.st).toFixed(5) === strikeVal &&
            (config.type === 'Both' ? (c.p === 'CE' || c.p === 'PE') : c.p === config.type)
        );
        return [...new Set(filtered.map(c => c.e))].sort();
    }, [config.index, config.strike, config.type]);

    useEffect(() => {
        if (availableExpiries.length > 0 && !availableExpiries.includes(config.expiry)) {
            const today = new Date().toISOString().split('T')[0];
            setConfig(prev => ({ ...prev, expiry: availableExpiries.find(e => e >= today) || availableExpiries[0] }));
        }
    }, [availableExpiries, config.expiry]);

    const handleSubscribe = () => {
        if (!config.token) return;
        const tokens = config.token.split(',');
        const quotes = tokens.map((t, idx) => ({
            Xchg: config.index === 'SENSEX' ? 'BSEFO' : 'NSEFO',
            Tkn: t.trim(),
            Symbol: `${config.index} ${config.strike} ${config.type === 'Both' ? (idx === 0 ? 'CE' : 'PE') : config.type}`
        }));
        subscribe(quotes);
        setMonitoredTkn(config.token);
    };

    // Monitoring Logic (Always Active)
    useEffect(() => {
        if (!monitoredTkn) return;
        const tokens = monitoredTkn.split(',').map(t => t.trim());

        tokens.forEach((tkn, idx) => {
            const depth = depthData[tkn] || depthData[Number(tkn)];
            if (!depth) return;

            const sides = config.side === 'both' ? ['bid', 'ask'] : [config.side];
            sides.forEach(side => {
                const depths = depth.depths || [];
                const qualifyingDepths = depths.filter(d => {
                    const qty = side === 'bid' ? d.BQ : d.SQ;
                    return qty >= config.quantity;
                });

                qualifyingDepths.forEach(matchingDepth => {
                    const observedQty = side === 'bid' ? matchingDepth.BQ : matchingDepth.SQ;
                    const price = side === 'bid' ? matchingDepth.BP : matchingDepth.SP;
                    const priceKey = Number(price).toFixed(5);
                    const levelKey = `${tkn}_${side}_${priceKey}`;

                    // Throttling State
                    // We store: { maxQty: number, lastAlertQty: number, lastAlertTime: timestamp }
                    const state = priceLevels.current[levelKey] || { maxQty: 0, lastAlertQty: 0, lastAlertTime: 0 };

                    const now = Date.now();
                    const timeDiff = now - state.lastAlertTime;
                    const isQtyHigher = observedQty > state.maxQty;
                    const isQtySignificant = observedQty >= config.quantity;

                    // Alert Conditions:
                    // 1. New All-Time High for this session (Critical) -> Always Alert
                    // 2. Significant Quantity (> Threshold) AND (Time > 5s OR Qty changed significantly)
                    // This creates a "Pulse" alert so user knows the order is STILL there

                    let shouldAlert = false;

                    if (isQtyHigher) {
                        // New local high -> Always alert
                        shouldAlert = true;
                        state.maxQty = observedQty;
                    } else if (isQtySignificant) {
                        // It's not a new high, but it's still a BIG order.
                        // Alert if it's been 2 seconds since last alert for this price
                        // OR if the quantity changed by more than 5% (e.g. 50k -> 55k)
                        const qtyChange = Math.abs(observedQty - state.lastAlertQty) / state.lastAlertQty;

                        if (timeDiff > 2000 || (qtyChange > 0.05 && timeDiff > 500)) {
                            shouldAlert = true;
                        }
                    }

                    if (shouldAlert) {
                        state.lastAlertQty = observedQty;
                        state.lastAlertTime = now;
                        priceLevels.current[levelKey] = state; // Update ref

                        let currentType = config.type;
                        if (config.type === 'Both') currentType = idx === 0 ? 'CE' : 'PE';

                        const details = {
                            index: config.index,
                            strike: config.strike,
                            type: currentType,
                            side,
                            observedQty,
                            price,
                            time: new Date().toLocaleTimeString()
                        };
                        const logId = `${details.strike}-${details.type}-${details.side}-${details.observedQty}-${now}`;
                        setLogs(prev => [{ ...details, id: logId }, ...prev].slice(0, 50));
                        addGlobalNotification({ ...details, id: logId });
                    }
                });
            });
        });
    }, [depthData, config, monitoredTkn]);

    // --- COMPACT UI ---
    return (
        <div className={cn("space-y-3 h-full overflow-hidden flex flex-col", isActive ? "block" : "hidden")}>

            {/* 1. CONFIGURATION (Horizontal Dense Bar) */}
            {visibleElements.config && (
                <section className="glass-card p-2 flex flex-wrap items-end gap-3 flex-shrink-0">
                    <div className="space-y-0.5">
                        <label className="text-[9px] uppercase text-white/40 block">Index</label>
                        <select className="bg-white/5 border border-white/10 rounded px-2 py-1 text-[10px] w-20"
                            value={config.index} onChange={e => setConfig({ ...config, index: e.target.value })}>
                            <option>NIFTY</option><option>BANKNIFTY</option><option>FINNIFTY</option><option>SENSEX</option>
                        </select>
                    </div>

                    <div className="space-y-0.5">
                        <label className="text-[9px] uppercase text-white/40 block">Strike</label>
                        <input type="number" className="bg-white/5 border border-white/10 rounded px-2 py-1 w-20 text-[10px]"
                            value={config.strike} onChange={e => setConfig({ ...config, strike: e.target.value })} />
                    </div>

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
                        <select className="bg-white/5 border border-white/10 rounded px-2 py-1 text-[10px] w-24"
                            value={config.expiry} onChange={e => setConfig({ ...config, expiry: e.target.value })}>
                            {availableExpiries.map(e => <option key={e} value={e}>{e}</option>)}
                        </select>
                    </div>

                    <div className="space-y-0.5">
                        <label className="text-[9px] uppercase text-white/40 block">Token</label>
                        <div className="flex gap-1">
                            <input type="text" className="bg-white/5 border border-white/10 rounded px-2 py-1 w-24 text-[10px]"
                                value={config.token} onChange={e => setConfig({ ...config, token: e.target.value })} />
                            <button onClick={handleSyncToken} className="bg-blue-500/20 text-blue-400 border border-blue-500/30 rounded px-2 py-0.5 text-[9px] hover:bg-blue-500/40">
                                <RefreshCw size={10} />
                            </button>
                        </div>
                    </div>

                    <div className="space-y-0.5">
                        <label className="text-[9px] uppercase text-white/40 block">Qty</label>
                        <input type="number" className="bg-white/5 border border-white/10 rounded px-2 py-1 w-20 text-[10px]"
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

                    <button onClick={handleSubscribe} className="bg-blue-600 hover:bg-blue-500 text-white font-bold py-1 px-4 rounded text-[10px] h-7 shadow-lg shadow-blue-500/20 ml-auto">
                        Start
                    </button>
                </section>
            )}

            {/* 2. DEPTH BLOCKS (Compact Grid) */}
            <div className="grid grid-cols-2 gap-3 flex-shrink-0">
                {monitoredTkn.split(',').filter(Boolean).map((tkn, idx) => {
                    const trimmedTkn = tkn.trim();
                    const currentDepth = depthData[trimmedTkn] || depthData[Number(trimmedTkn)];
                    const label = config.type === 'Both' ? (idx === 0 ? 'CE' : 'PE') : config.type;

                    // Controlled by 'Elements' - check specific depth type
                    if (label === 'CE' && !visibleElements.ceDepth) return null;
                    if (label === 'PE' && !visibleElements.peDepth) return null;
                    if (config.type !== 'Both' && !visibleElements.ceDepth && !visibleElements.peDepth) return null; // Fallback for single type

                    return (
                        <div key={trimmedTkn} className="glass-card p-2 border border-white/5">
                            <div className="flex items-center justify-between mb-2">
                                <span className={cn("text-xs font-bold", label.includes('CE') ? "text-emerald-400" : "text-purple-400")}>
                                    {label} <span className="text-white/40 font-mono text-[9px]">({trimmedTkn})</span>
                                </span>
                            </div>
                            <div className="grid grid-cols-2 gap-2 text-[10px]">
                                {[...Array(5)].map((_, i) => {
                                    const d = currentDepth?.depths?.[i];
                                    return (
                                        <React.Fragment key={i}>
                                            <div className="flex justify-between bg-black/20 px-1.5 py-0.5 rounded">
                                                <span className="text-success">{d?.BP || '-'}</span>
                                                <span className={d?.BQ >= config.quantity ? "text-yellow-400 font-bold" : "text-white/60"}>{d?.BQ || '0'}</span>
                                            </div>
                                            <div className="flex justify-between bg-black/20 px-1.5 py-0.5 rounded">
                                                <span className={d?.SQ >= config.quantity ? "text-yellow-400 font-bold" : "text-white/60"}>{d?.SQ || '0'}</span>
                                                <span className="text-danger">{d?.SP || '-'}</span>
                                            </div>
                                        </React.Fragment>
                                    );
                                })}
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* 3. LOGS (Fill remaining space) */}
            {visibleElements.logs && (
                <div className="glass-card flex-1 min-h-0 flex flex-col p-0 overflow-hidden">
                    <div className="px-3 py-2 border-b border-white/5 flex items-center gap-2 bg-white/5">
                        <Bell size={12} className="text-yellow-400" />
                        <span className="text-[10px] font-bold uppercase tracking-wider text-white/60">Live Alerts</span>
                    </div>
                    <div className="overflow-y-auto flex-1">
                        <table className="w-full text-left">
                            <thead className="text-[9px] uppercase text-white/30 sticky top-0 bg-[#0f1115]">
                                <tr>
                                    <th className="py-1 px-3">Time</th>
                                    <th className="py-1 px-2">Type</th>
                                    <th className="py-1 px-2">Side</th>
                                    <th className="py-1 px-2 text-right">Price</th>
                                    <th className="py-1 px-3 text-right">Qty</th>
                                </tr>
                            </thead>
                            <tbody className="text-[10px]">
                                {logs.map((log, i) => (
                                    <tr key={`${log.id}-${i}`} className="border-b border-white/5 hover:bg-white/5">
                                        <td className="py-1 px-3 text-white/40 font-mono">{log.time}</td>
                                        <td className="py-1 px-2 font-bold">{log.type}</td>
                                        <td className={cn("py-1 px-2 capitalize", log.side === 'bid' ? "text-success" : "text-danger")}>{log.side}</td>
                                        <td className="py-1 px-2 text-right font-mono text-white/80">{Number(log.price).toFixed(5)}</td>
                                        <td className="py-1 px-3 text-right font-bold text-yellow-400">{log.observedQty}</td>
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
