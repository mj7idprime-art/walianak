import { useCallback, useEffect, useRef, useState } from 'react';

interface UseDeviceSocketOptions {
  role: 'parent' | 'child';
  childId: string | null;
  enabled: boolean;
  joinMetadata?: Record<string, unknown>;
  onMessage: (msg: Record<string, unknown>) => void;
}

export function useDeviceSocket({
  role,
  childId,
  enabled,
  joinMetadata,
  onMessage,
}: UseDeviceSocketOptions) {
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const onMessageRef = useRef(onMessage);
  const joinMetaRef = useRef(joinMetadata);
  const queueRef = useRef<string[]>([]);

  useEffect(() => {
    onMessageRef.current = onMessage;
  }, [onMessage]);

  useEffect(() => {
    joinMetaRef.current = joinMetadata;
  }, [joinMetadata]);

  useEffect(() => {
    if (!enabled || !childId) {
      setConnected(false);
      return;
    }

    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (cancelled) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) {
          ws.close();
          return;
        }
        setConnected(true);
        ws.send(
          JSON.stringify({
            type: 'join',
            role,
            childId,
            ...(joinMetaRef.current || {}),
          })
        );
        while (queueRef.current.length > 0 && ws.readyState === WebSocket.OPEN) {
          const payload = queueRef.current.shift();
          if (payload) ws.send(payload);
        }
      };

      ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(String(event.data)) as Record<string, unknown>;
          onMessageRef.current(parsed);
        } catch {
          // Ignore invalid JSON frames
        }
      };

      ws.onclose = () => {
        if (cancelled) return;
        setConnected(false);
        reconnectTimer = setTimeout(connect, 2000);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      setConnected(false);
    };
  }, [role, childId, enabled]);

  const sendMessage = useCallback((data: Record<string, unknown>) => {
    const raw = JSON.stringify(data);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(raw);
    } else {
      if (queueRef.current.length < 30) {
        queueRef.current.push(raw);
      }
    }
  }, []);

  return { connected, sendMessage };
}
