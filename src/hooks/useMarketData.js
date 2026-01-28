import { useState, useEffect, useCallback, useRef } from 'react';

const WS_URL = 'ws://115.242.15.134:19101';
const LOGIN_DATA = {
    LoginId: "TEST",
    Password: "TESTME"
};

export const useMarketData = (enabled = true, onMessage = null) => {
    const [status, setStatus] = useState('disconnected');
    const [depthData, setDepthData] = useState({});
    const [indexData, setIndexData] = useState({});

    const ws = useRef(null);
    const hbInterval = useRef(null);
    const reconnectTimeout = useRef(null);
    const onMessageRef = useRef(onMessage);
    const enabledRef = useRef(enabled);

    // Keep refs updated
    useEffect(() => {
        onMessageRef.current = onMessage;
        enabledRef.current = enabled;
    }, [onMessage, enabled]);

    const connect = useCallback(() => {
        if (ws.current) {
            ws.current.onclose = null;
            ws.current.close();
        }

        console.log('Connecting to:', WS_URL);
        setStatus('connecting');
        ws.current = new WebSocket(WS_URL);

        ws.current.onopen = () => {
            console.log('WS Connected');
            setStatus('connected');
            ws.current.send(JSON.stringify({
                Type: "Login",
                Data: LOGIN_DATA
            }));

            // Re-subscribe to everything on reconnection
            if (activeSubscriptions.current.size > 0) {
                const quotes = Array.from(activeSubscriptions.current.values());
                console.log('Resending subscriptions after reconnect:', quotes);
                ws.current.send(JSON.stringify({
                    Type: "TokenRequest",
                    Data: { SubType: true, FeedType: 2, quotes: quotes }
                }));
            }
        };

        ws.current.onmessage = (event) => {
            try {
                const msg = JSON.parse(event.data);
                const { Type, Data } = msg;

                // 1. Handle Login
                if (Type === 'Login') {
                    if (Data.Error === null) {
                        console.log('Login Success');
                        if (hbInterval.current) clearInterval(hbInterval.current);
                        hbInterval.current = setInterval(() => {
                            if (ws.current?.readyState === WebSocket.OPEN) {
                                ws.current.send(JSON.stringify({
                                    Type: "Info",
                                    Data: { InfoType: "HB", InfoMsg: "Heartbeat" }
                                }));
                            }
                        }, 5000); // Aggressive 5s Heartbeat to prevent server timeouts
                    } else {
                        console.error('Login Failed:', Data.Error);
                    }
                }

                // 2. Track Heartbeat / Liveness
                if ((Type === 'Depth' || Type === 'DepthData') && Data) {
                    const token = Data.Tkn || Data.Token;
                    if (token) {
                        lastPacketTimes.current.set(String(token), Date.now());

                        setDepthData(prev => ({
                            ...prev,
                            [token]: Data
                        }));
                    }
                } else if (Type === 'IndexData' && Data) {
                    const idxObj = Array.isArray(Data) ? Data[0] : Data;
                    if (idxObj) {
                        setIndexData(prev => ({
                            ...prev,
                            [idxObj.Symbol]: idxObj
                        }));
                    }
                }

                // 3. User callback
                if (onMessageRef.current) onMessageRef.current(Type, Data);

            } catch (err) {
                console.error('WS Message Error:', err);
            }
        };

        ws.current.onclose = (event) => {
            console.warn(`WS Closed: ${event.code} - ${event.reason}`);
            setStatus('disconnected');
            if (hbInterval.current) clearInterval(hbInterval.current);
            if (reconnectTimeout.current) clearTimeout(reconnectTimeout.current);

            if (enabledRef.current) {
                console.log('Reconnecting in 2s...');
                reconnectTimeout.current = setTimeout(connect, 2000);
            }
        };

        ws.current.onerror = () => setStatus('error');

    }, []); // Only create connect once

    // Watchdog State
    const activeSubscriptions = useRef(new Map()); // Map<TokenID, QuoteObject>
    const lastPacketTimes = useRef(new Map());     // Map<TokenID, Timestamp>
    const watchdogInterval = useRef(null);

    // Watchdog Interval
    useEffect(() => {
        if (!enabled) return;

        watchdogInterval.current = setInterval(() => {
            if (ws.current?.readyState !== WebSocket.OPEN) return;
            if (activeSubscriptions.current.size === 0) return;

            const now = Date.now();
            const staleQuotes = [];

            activeSubscriptions.current.forEach((quote, tkn) => {
                const lastTime = lastPacketTimes.current.get(String(tkn)) || 0;
                if (now - lastTime > 20000) {
                    staleQuotes.push(quote);
                    lastPacketTimes.current.set(String(tkn), now);
                }
            });

            if (staleQuotes.length > 0) {
                console.warn('[Watchdog] Resubscribing to stale tokens:', staleQuotes.length);
                ws.current.send(JSON.stringify({
                    Type: "TokenRequest",
                    Data: {
                        SubType: true,
                        FeedType: 2,
                        quotes: staleQuotes
                    }
                }));
            }
        }, 5000);

        return () => clearInterval(watchdogInterval.current);
    }, [enabled]);

    // Subscribe Function
    const subscribe = useCallback((quotes, feedType = 2) => {
        if (ws.current?.readyState === WebSocket.OPEN) {
            console.log('Subscribing to:', quotes);

            quotes.forEach(q => {
                const tknStr = String(q.Tkn);
                activeSubscriptions.current.set(tknStr, q);
                lastPacketTimes.current.set(tknStr, Date.now());
            });

            ws.current.send(JSON.stringify({
                Type: "TokenRequest",
                Data: {
                    SubType: true,
                    FeedType: feedType,
                    quotes: quotes
                }
            }));
        } else {
            console.warn('Cannot subscribe: WS not open');
        }
    }, []);

    // Init Effect
    useEffect(() => {
        if (enabled) {
            connect();
        } else {
            if (ws.current) {
                ws.current.close();
                ws.current = null;
            }
            if (reconnectTimeout.current) {
                clearTimeout(reconnectTimeout.current);
                reconnectTimeout.current = null;
            }
            setStatus('disconnected');
        }
        return () => {
            if (ws.current) ws.current.close();
            if (hbInterval.current) clearInterval(hbInterval.current);
            if (watchdogInterval.current) clearInterval(watchdogInterval.current);
            if (reconnectTimeout.current) clearTimeout(reconnectTimeout.current);
        };
    }, [enabled, connect]);

    return { status, depthData, indexData, subscribe };
};
