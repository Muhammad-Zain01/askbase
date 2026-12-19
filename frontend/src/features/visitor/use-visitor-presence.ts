import {useCallback, useEffect, useRef, useState} from 'react';
import {reportVisitorPresence, type VisitorAddress} from '@/lib/api/visitor';

const HEARTBEAT_MS = 20_000;

export function useEmbeddedChatOpen(embedded: boolean): boolean {
  const [opened, setOpened] = useState(true);

  useEffect(() => {
    if (!embedded || window.parent === window) return;
    const receive = (event: MessageEvent) => {
      if (event.source === window.parent && event.data?.type === 'askbase:widget-visibility'
        && typeof event.data.opened === 'boolean') {
        setOpened(event.data.opened);
      }
    };
    window.addEventListener('message', receive);
    window.parent.postMessage('askbase:widget-ready', '*');
    return () => window.removeEventListener('message', receive);
  }, [embedded]);

  return !embedded || opened;
}

export function useVisitorPresence(channel: VisitorAddress, exchangeId: string | undefined, opened: boolean) {
  const latest = useRef({exchangeId, opened});
  const parked = useRef(false);
  const revision = useRef(0);

  const report = useCallback((present: boolean) => {
    const id = latest.current.exchangeId;
    if (id) {
      revision.current = Math.max(revision.current + 1, Date.now() * 1000);
      void reportVisitorPresence(channel, id, present, revision.current).catch(() => {
        // Presence expires automatically if the tab cannot reach the server.
      });
    }
  }, [channel]);

  useEffect(() => {
    latest.current = {exchangeId, opened};
    report(opened && !parked.current);
  }, [exchangeId, opened, report]);

  useEffect(() => {
    const leave = () => {
      parked.current = true;
      report(false);
    };
    const resume = () => {
      parked.current = false;
      if (latest.current.opened) report(true);
    };
    const timer = window.setInterval(() => {
      if (!parked.current && latest.current.opened) report(true);
    }, HEARTBEAT_MS);

    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', resume);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('pageshow', resume);
      report(false);
    };
  }, [report]);
}
