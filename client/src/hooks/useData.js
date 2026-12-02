import { useEffect, useState, useCallback } from 'react';
import { get, message } from '../services/api';

export function useData(url, { keepPrevious = false } = {}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(Boolean(url));
  const [fetching, setFetching] = useState(false);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion(v => v + 1), []);

  useEffect(() => {
    if (!url) {
      setData(null);
      setError('');
      setLoading(false);
      setFetching(false);
      return;
    }
    const controller = new AbortController();
    let active = true;
    setFetching(true);
    if (!keepPrevious) {
      setLoading(true);
      setData(null);
    }
    setError('');

    get(url, { signal: controller.signal })
      .then(d => {
        if (!active) return;
        setData(d);
        setLoading(false);
        setFetching(false);
      })
      .catch(e => {
        if (!active || e?.name === 'CanceledError' || e?.code === 'ERR_CANCELED') return;
        setError(message(e));
        setLoading(false);
        setFetching(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [url, version, keepPrevious]);

  return { data, error, loading, fetching, reload };
}

export function useDebounce(value, delay = 150) {
  const [result, setResult] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setResult(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return result;
}
