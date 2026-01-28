import React, { useState, useEffect, useCallback } from 'react';
import { Database, Plus, Trash2, LayoutGrid, Monitor, Eye, EyeOff, CheckSquare, Square } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useMarketData } from './hooks/useMarketData';
import MonitorDashboard from './components/MonitorDashboard';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs) {
    return twMerge(clsx(inputs));
}

const App = () => {
    // --- Global State ---
    const [debugLogs, setDebugLogs] = useState([]);

    // Monitors Management
    const [monitors, setMonitors] = useState(() => {
        const saved = localStorage.getItem('mt_monitors_list');
        return saved ? JSON.parse(saved) : [{ id: 0 }];
    });
    const [activeMonitorId, setActiveMonitorId] = useState(() => {
        const saved = localStorage.getItem('mt_active_id');
        return saved ? JSON.parse(saved) : 0;
    });
    const [isWsEnabled, setIsWsEnabled] = useState(() => {
        const saved = localStorage.getItem('mt_ws_enabled');
        return saved !== null ? JSON.parse(saved) : true;
    });

    // Visibility Settings per Monitor
    // Key: monitorId => { config, ceDepth, peDepth, logs }
    const [monitorSettings, setMonitorSettings] = useState(() => {
        const saved = localStorage.getItem('mt_monitor_settings');
        return saved ? JSON.parse(saved) : {
            0: { config: true, ceDepth: true, peDepth: true, logs: true }
        };
    });

    useEffect(() => {
        localStorage.setItem('mt_monitors_list', JSON.stringify(monitors));
    }, [monitors]);

    useEffect(() => {
        localStorage.setItem('mt_active_id', JSON.stringify(activeMonitorId));
    }, [activeMonitorId]);

    useEffect(() => {
        localStorage.setItem('mt_ws_enabled', JSON.stringify(isWsEnabled));
    }, [isWsEnabled]);

    useEffect(() => {
        localStorage.setItem('mt_monitor_settings', JSON.stringify(monitorSettings));
    }, [monitorSettings]);

    const [activeNotifications, setActiveNotifications] = useState([]);

    // --- WebSocket Centralization ---
    const addDebug = useCallback((msg) => {
        setDebugLogs(prev => [msg, ...prev].slice(0, 8));
    }, []);

    const handleRawMessage = useCallback((type, data) => {
        if (type !== 'Info') addDebug(`Server: ${type} received`);
    }, [addDebug]);

    const { status, depthData, subscribe } = useMarketData(isWsEnabled, handleRawMessage);

    // --- Global Notification Logic ---
    const addGlobalNotification = useCallback((details) => {
        setActiveNotifications(prev => {
            if (prev.find(n => n.id === details.id)) return prev;
            return [...prev, { ...details, expires: Date.now() + 5000 }];
        });
        setTimeout(() => {
            setActiveNotifications(prev => prev.filter(n => n.id !== details.id));
        }, 5000);
    }, []);

    // --- Monitor Management ---
    const handleAddMonitor = () => {
        const newId = Math.max(...monitors.map(m => m.id), -1) + 1;
        setMonitors(prev => [...prev, { id: newId }]);
        setMonitorSettings(prev => ({
            ...prev,
            [newId]: { config: true, ceDepth: true, peDepth: true, logs: true }
        }));
        setActiveMonitorId(newId);
    };

    const handleRemoveMonitor = (id) => {
        if (monitors.length <= 1) return;
        setMonitors(prev => prev.filter(m => m.id !== id));
        const newSettings = { ...monitorSettings };
        delete newSettings[id];
        setMonitorSettings(newSettings);
        if (activeMonitorId === id) setActiveMonitorId(monitors[0].id);
    };

    // Toggle Visibility
    const toggleElement = (element) => {
        setMonitorSettings(prev => ({
            ...prev,
            [activeMonitorId]: {
                ...prev[activeMonitorId],
                [element]: !prev[activeMonitorId][element]
            }
        }));
    };

    const currentSettings = monitorSettings[activeMonitorId] || { config: true, ceDepth: true, peDepth: true, logs: true };

    return (
        <div className="min-h-screen bg-[#050505] text-white flex h-screen overflow-hidden font-sans selection:bg-blue-500/30">


            {/* --- SIDEBAR --- */}
            <aside className="w-56 bg-[#0a0a0e] border-r border-white/5 flex flex-col flex-shrink-0">
                {/* Header */}
                <div className="p-4 border-b border-white/5">
                    <h1 className="text-lg font-bold bg-gradient-to-r from-blue-400 to-emerald-400 bg-clip-text text-transparent flex items-center gap-2">
                        <LayoutGrid size={18} /> MT Monitor
                    </h1>
                    <div className="mt-1 flex items-center justify-between">
                        <div className="flex items-center gap-1.5 text-[10px] text-white/40">
                            <div className={cn("w-1.5 h-1.5 rounded-full",
                                status === 'connected' ? 'bg-success animate-pulse' :
                                    status === 'connecting' ? 'bg-yellow-400 animate-pulse' : 'bg-danger')} />
                            <span>{status.toUpperCase()}</span>
                        </div>
                        <button
                            onClick={() => setIsWsEnabled(!isWsEnabled)}
                            className={cn(
                                "text-[9px] px-2 py-0.5 rounded-full border transition-all font-bold uppercase tracking-wider",
                                isWsEnabled
                                    ? "bg-red-500/10 text-red-400 border-red-500/20 hover:bg-red-500/20"
                                    : "bg-emerald-500/10 text-emerald-400 border-emerald-500/20 hover:bg-emerald-500/20"
                            )}
                        >
                            {isWsEnabled ? "Disconnect" : "Connect"}
                        </button>
                    </div>
                </div>

                {/* Section 1: Watchlist */}
                <div className="p-3 overflow-y-auto max-h-[30vh] border-b border-white/5">
                    <p className="text-[10px] uppercase text-white/20 font-bold tracking-wider mb-2 px-1">Watchlist</p>
                    <div className="space-y-1">
                        {monitors.map((m, idx) => (
                            <button
                                key={m.id}
                                onClick={() => setActiveMonitorId(m.id)}
                                className={cn(
                                    "w-full text-left px-3 py-2 rounded-lg transition-all text-xs flex items-center justify-between group",
                                    activeMonitorId === m.id
                                        ? "bg-blue-600/10 text-blue-400 border border-blue-500/20"
                                        : "text-white/50 hover:bg-white/5 hover:text-white"
                                )}
                            >
                                <span className="flex items-center gap-2">
                                    Monitor {idx + 1}
                                </span>
                                {monitors.length > 1 && (
                                    <Trash2 size={12} className="opacity-0 group-hover:opacity-100 hover:text-red-400"
                                        onClick={(e) => { e.stopPropagation(); handleRemoveMonitor(m.id); }}
                                    />
                                )}
                            </button>
                        ))}
                        <button onClick={handleAddMonitor} className="w-full py-2 mt-2 border border-dashed border-white/10 rounded-lg text-white/30 text-[10px] hover:border-white/30 hover:text-white transition-colors flex items-center justify-center gap-1">
                            <Plus size={12} /> Add Tab
                        </button>
                    </div>
                </div>

                {/* Section 2: Recent Alerts Box */}
                <div className="flex-1 min-h-0 flex flex-col border-b border-white/5 bg-black/40">
                    <div className="p-3 border-b border-white/5 flex items-center justify-between">
                        <p className="text-[10px] uppercase text-yellow-400/60 font-bold tracking-wider px-1">Recent Alerts</p>
                        <span className="text-[8px] text-white/20 font-mono tracking-tighter">LIVE</span>
                    </div>
                    <div className="flex-1 overflow-y-auto p-2 space-y-2 scrollbar-none">
                        <AnimatePresence initial={false}>
                            {activeNotifications.map((n) => (
                                <motion.div
                                    key={n.id}
                                    initial={{ x: -20, opacity: 0 }}
                                    animate={{ x: 0, opacity: 1 }}
                                    exit={{ x: -20, opacity: 0 }}
                                    className={cn(
                                        "bg-white/[0.03] backdrop-blur-md p-2 rounded border shadow-lg relative overflow-hidden",
                                        n.type === 'CE' ? "border-emerald-500/30" : "border-purple-500/30"
                                    )}
                                >
                                    {/* Accent Glow */}
                                    <div className={cn("absolute inset-0 opacity-10",
                                        n.type === 'CE' ? "bg-emerald-500" : "bg-purple-500")}
                                    />

                                    <div className="flex gap-2 relative z-10">
                                        <div className={cn("mt-1 w-1.5 h-1.5 rounded-full flex-shrink-0 animate-pulse",
                                            n.type === 'CE' ? "bg-emerald-400" : "bg-purple-400")}
                                        />
                                        <div className="flex-1 min-w-0">
                                            <div className="flex justify-between items-start mb-0.5">
                                                <h4 className={cn("font-bold text-[9px] uppercase tracking-tight",
                                                    n.type === 'CE' ? "text-emerald-400" : "text-purple-400")}>
                                                    Big Order
                                                </h4>
                                                <span className="text-[8px] text-white/30 font-mono">{n.time}</span>
                                            </div>
                                            <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[9px]">
                                                <span className="text-white/40">Sym</span>
                                                <span className={cn("text-right font-bold truncate",
                                                    n.type === 'CE' ? "text-emerald-400" : "text-purple-400")}>
                                                    {n.strike} {n.type}
                                                </span>
                                                <span className="text-white/40">Prc</span>
                                                <span className="text-right font-mono text-white/60">{Number(n.price).toFixed(2)}</span>
                                                <span className="text-white/40">Qty</span>
                                                <span className="text-right text-yellow-500 font-bold">{n.observedQty}</span>
                                            </div>
                                        </div>
                                    </div>
                                </motion.div>
                            ))}
                        </AnimatePresence>
                        {activeNotifications.length === 0 && (
                            <div className="h-full flex flex-col items-center justify-center opacity-10 py-8">
                                <Database size={24} />
                                <span className="text-[9px] mt-2">No active alerts</span>
                            </div>
                        )}
                    </div>
                </div>

                {/* Section 3: Elements (Visibility Control) */}
                <div className="p-3 bg-black/20">
                    <p className="text-[10px] uppercase text-white/20 font-bold tracking-wider mb-2 px-1">Elements</p>
                    <div className="space-y-1">
                        {[
                            { id: 'config', label: 'Configuration' },
                            { id: 'ceDepth', label: 'CE Depth' },
                            { id: 'peDepth', label: 'PE Depth' },
                            { id: 'logs', label: 'Live Logs' }
                        ].map(item => (
                            <button
                                key={item.id}
                                onClick={() => toggleElement(item.id)}
                                className="w-full flex items-center justify-between px-3 py-2 rounded-lg hover:bg-white/5 text-xs text-white/70 transition-colors"
                            >
                                <span>{item.label}</span>
                                {currentSettings[item.id] ? <Eye size={14} className="text-blue-400" /> : <EyeOff size={14} className="text-white/20" />}
                            </button>
                        ))}
                    </div>
                </div>
            </aside>

            {/* --- MAIN CONTENT --- */}
            <main className="flex-1 relative overflow-hidden bg-[#050505] p-3">
                {monitors.map(m => (
                    <MonitorDashboard
                        key={m.id}
                        id={m.id}
                        isActive={activeMonitorId === m.id}
                        depthData={depthData}
                        status={status}
                        subscribe={subscribe}
                        addGlobalNotification={addGlobalNotification}
                        visibleElements={monitorSettings[m.id]}
                        onRemove={handleRemoveMonitor}
                    />
                ))}
            </main>
        </div>
    );
};

export default App;
