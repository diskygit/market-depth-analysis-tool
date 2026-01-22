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

    // Keep ref updated
    useEffect(() => {
        onMessageRef.current = onMessage;
    }, [onMessage]);

    const connect = useCallback(() => {
        if (ws.current) {
            ws.current.onclose = null; // Prevent trigger during manual close
            ws.current.close();
        }

        console.log('Connecting to:', WS_URL);
        setStatus('connecting'); // Keep this to show 'connecting' state
        ws.current = new WebSocket(WS_URL);

        ws.current.onopen = () => {
            console.log('WS Connected');
            setStatus('connected');
            ws.current.send(JSON.stringify({
                Type: "Login",
                Data: LOGIN_DATA
            }));
        };

        ws.current.onmessage = (event) => {
            try {
                const msg = JSON.parse(event.data);
                const { Type, Data } = msg;

                if (Type === 'Login') {
                    if (Data.Error === null) {
                        console.log('Login Success:', Data);
                        if (hbInterval.current) clearInterval(hbInterval.current);
                        hbInterval.current = setInterval(() => {
                            if (ws.current?.readyState === WebSocket.OPEN) {
                                ws.current.send(JSON.stringify({
                                    Type: "Info",
                                    Data: { InfoType: "HB", InfoMsg: "Heartbeat" }
                                }));
                            }
                        }, 25000);
                    } else {
                        console.error('Login Failed:', Data.Error);
                    }
                }

                if (onMessageRef.current) onMessageRef.current(Type, Data);

                // Unified switcher for data types
                if (Type === 'Depth' || Type === 'DepthData') {
                    setDepthData(prev => ({
                        ...prev,
                        [Data.Tkn || Data.Token]: Data
                    }));
                } else if (Type === 'IndexData') {
                    const idxObj = Array.isArray(Data) ? Data[0] : Data;
                    if (idxObj) {
                        setIndexData(prev => ({
                            ...prev,
                            [idxObj.Symbol]: idxObj
                        }));
                    }
                }
            } catch (err) {
                console.error('WS Message Error:', err);
            }
        };

        ws.current.onclose = (event) => {
            console.warn(`[useMarketData] WS Closed | Code: ${event.code}`);
            setStatus('disconnected');
            if (hbInterval.current) clearInterval(hbInterval.current);

            // Clear any existing reconnect timer
            if (reconnectTimeout.current) clearTimeout(reconnectTimeout.current);

            if (enabled) {
                console.log('Reconnecting in 5s...');
                reconnectTimeout.current = setTimeout(() => {
                    connect();
                }, 5000);
            }
        };

        ws.current.onerror = (err) => {
            console.error('WS Connection Error');
            setStatus('error');
        };
    }, [enabled]);

    const subscribe = useCallback((quotes, feedType = 2) => {
        if (ws.current?.readyState === WebSocket.OPEN) {
            console.log('Subscribing to:', quotes);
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

    useEffect(() => {
        if (enabled) {
            connect();
        } else {
            if (ws.current) {
                ws.current.onclose = null;
                ws.current.close();
                ws.current = null;
            }
            setStatus('disconnected');
            if (hbInterval.current) clearInterval(hbInterval.current);
            if (reconnectTimeout.current) clearTimeout(reconnectTimeout.current);
        }

        return () => {
            if (ws.current) {
                ws.current.onclose = null;
                ws.current.close();
            }
            if (hbInterval.current) clearInterval(hbInterval.current);
            if (reconnectTimeout.current) clearTimeout(reconnectTimeout.current);
        };
    }, [enabled, connect]);

    return { status, depthData, indexData, subscribe };
};
