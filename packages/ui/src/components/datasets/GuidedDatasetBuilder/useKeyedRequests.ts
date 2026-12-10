import { useCallback, useEffect, useReducer, useRef } from 'react';

export type RequestState<T> =
    | { status: 'loading'; data?: undefined; error?: undefined }
    | { status: 'success'; data: T; error?: undefined }
    | { status: 'error'; data?: undefined; error: unknown };

export type KeyedRequest<T> = { key: string; load: () => Promise<T> };

const LOADING = { status: 'loading' } as const;

/**
 * Loads each request once per key and keeps the result while the component is mounted, so moving
 * between steps does not repeat analytics queries. A failed request is tried again after `retry`.
 */
export const useKeyedRequests = () => {
    const entries = useRef(new Map<string, RequestState<unknown>>());
    const started = useRef(new Set<string>());
    const mounted = useRef(true);
    const [, rerender] = useReducer((count: number) => count + 1, 0);
    const pending = useRef(new Map<string, () => Promise<unknown>>());

    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);

    // Requests are collected while rendering and started afterwards.
    useEffect(() => {
        pending.current.forEach((load, key) => {
            if (started.current.has(key)) return;
            started.current.add(key);
            load().then(
                (data) => {
                    entries.current.set(key, { status: 'success', data });
                    if (mounted.current) rerender();
                },
                (error: unknown) => {
                    entries.current.set(key, { status: 'error', error });
                    if (mounted.current) rerender();
                },
            );
        });
        pending.current.clear();
    });

    const read = useCallback(<T>(request: KeyedRequest<T> | undefined): RequestState<T> | undefined => {
        if (!request) return undefined;
        const entry = entries.current.get(request.key);
        if (entry) return entry as RequestState<T>;
        if (!started.current.has(request.key)) pending.current.set(request.key, request.load);
        return LOADING;
    }, []);

    const retry = useCallback((key: string) => {
        entries.current.delete(key);
        started.current.delete(key);
        rerender();
    }, []);

    return { read, retry };
};
