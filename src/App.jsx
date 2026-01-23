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
    const [monitors, setMonitors] = useState([{ id: 0 }]);
    const [activeMonitorId, setActiveMonitorId] = useState(0);

    // Visibility Settings per Monitor
    // Key: monitorId => { config, ceDepth, peDepth, logs }
    const [monitorSettings, setMonitorSettings] = useState({
        0: { config: true, ceDepth: true, peDepth: true, logs: true }
    });

    const [activeNotifications, setActiveNotifications] = useState([]);

    // --- WebSocket Centralization ---
    const addDebug = useCallback((msg) => {
        setDebugLogs(prev => [msg, ...prev].slice(0, 8));
    }, []);

    const handleRawMessage = useCallback((type, data) => {
        if (type !== 'Info') addDebug(`Server: ${type} received`);
    }, [addDebug]);

    const { status, depthData, subscribe } = useMarketData(true, handleRawMessage);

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
            {/* --- Global Notifications --- */}
            <div className="fixed top-4 right-4 space-y-2 w-80 z-[9999] pointer-events-none">
                <AnimatePresence>
                    {activeNotifications.map((n) => (
                        <motion.div
                            key={n.id}
                            initial={{ x: 100, opacity: 0 }}
                            animate={{ x: 0, opacity: 1 }}
                            exit={{ x: 100, opacity: 0 }}
                            className="bg-[#0f1115]/90 backdrop-blur-md p-3 rounded-lg border border-yellow-400/30 shadow-lg pointer-events-auto"
                        >
                            <div className="flex gap-3">
                                <div className="mt-1 w-2 h-2 rounded-full bg-yellow-400 animate-ping" />
                                <div className="flex-1 text-xs">
                                    <h4 className="font-bold text-yellow-400 mb-1">Big Order Detected!</h4>
                                    <div className="grid grid-cols-2 gap-1 text-[10px]">
                                        <span className="text-white/40">Sym</span> <span className="text-right font-bold">{n.index} {n.strike}</span>
                                        <span className="text-white/40">Prc</span> <span className="text-right font-mono">{Number(n.price).toFixed(5)}</span>
                                        <span className="text-white/40">Qty</span> <span className="text-right text-yellow-400 font-bold">{n.observedQty}</span>
                                    </div>
                                </div>
                            </div>
                        </motion.div>
                    ))}
                </AnimatePresence>
            </div>

            {/* --- SIDEBAR --- */}
            <aside className="w-56 bg-[#0a0a0e] border-r border-white/5 flex flex-col flex-shrink-0">
                {/* Header */}
                <div className="p-4 border-b border-white/5">
                    <h1 className="text-lg font-bold bg-gradient-to-r from-blue-400 to-emerald-400 bg-clip-text text-transparent flex items-center gap-2">
                        <LayoutGrid size={18} /> MT Monitor
                    </h1>
                    <div className="mt-1 flex items-center gap-1.5 text-[10px] text-white/40">
                        <div className={cn("w-1.5 h-1.5 rounded-full", status === 'connected' ? 'bg-success animate-pulse' : 'bg-danger')} />
                        <span>{status.toUpperCase()}</span>
                    </div>
                </div>

                {/* Section 1: Watchlist */}
                <div className="p-3 overflow-y-auto flex-1 border-b border-white/5">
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

                {/* Section 2: Elements (Visibility Control) */}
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
