import { organizationRequest } from './auth-api.js';
import { useEffect, useRef, useState } from 'react';

// Guard both completion and rendering. GETs from an obsolete context may
// finish after a switch, but cannot populate the next farm.
export function useFarmResource(path, revision) {
  const [state, setState] = useState({});
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    const result = {path, revision};
    organizationRequest(path, 'GET', undefined, {signal: controller.signal}).then(
      (data) => { if (!controller.signal.aborted) setState({...result, data}); },
      (error) => {
        if (controller.signal.aborted) return;
        setState({...result, error: error instanceof TypeError
          ? new Error('Could not connect. Check your connection and try again.') : error});
      },
    );
    return () => controller.abort();
  }, [path, revision]);
  return state.path === path && state.revision === revision ? state : {};
}

export function useRetryableFarmResource(path, onSignedOut) {
  const [revision, setRevision] = useState(0);
  const result = useFarmResource(path, revision);
  useEffect(() => {
    if (result.error?.code === 'SIGN_IN_REQUIRED') onSignedOut();
  }, [result.error, onSignedOut]);
  return {...result, retry: () => setRevision((value) => value + 1)};
}

export function useConfirmedFarmAction(onSignedOut) {
  const lock = useRef(false);
  const [pending,setPending] = useState(false);
  const [error,setError] = useState(null);
  async function run(message,path,revision,onChanged) {
    if (lock.current || !window.confirm(message)) return;
    lock.current = true;
    setPending(true);
    setError(null);
    try {
      await organizationRequest(path,'POST',{confirmed:true,revision});
      onChanged();
    } catch (failure) {
      if (failure.code === 'SIGN_IN_REQUIRED') onSignedOut();
      setError(failure);
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  return {pending,error,run};
}
