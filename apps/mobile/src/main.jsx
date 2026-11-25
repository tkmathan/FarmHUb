import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Sprout } from 'lucide-react';
import './styles.css';

const messages = {
  checking: 'Checking connection…',
  connected: 'Backend connected',
  failed: 'Backend unavailable',
};

function App() {
  const [status, setStatus] = useState('checking');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timeout = setTimeout(() => controller.abort(), 5000);

    async function checkConnection() {
      try {
        const response = await fetch('/api/v1/health', {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error('Health request failed');
        }

        const health = await response.json();
        if (active) {
          setStatus(health?.service === 'farmdesk-backend' && health.status === 'ok'
            ? 'connected'
            : 'failed');
        }
      } catch {
        if (active) {
          setStatus('failed');
        }
      } finally {
        clearTimeout(timeout);
      }
    }

    checkConnection();
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [attempt]);

  return (
    <main className="grid min-h-dvh place-items-center bg-stone-100 p-5 font-sans text-stone-950">
      <section className="w-full max-w-md rounded-3xl border border-stone-200 bg-white p-7 shadow-sm sm:p-10">
        <div className="mb-6 grid size-14 place-items-center rounded-2xl bg-stone-100">
          <Sprout size={30} aria-hidden="true" />
        </div>
        <h1 className="text-4xl font-semibold tracking-tight">FarmDesk</h1>
        <p className="mt-2 text-lg text-stone-700">Mobile Farm Operations</p>

        <div className="mt-8 border-t border-stone-200 pt-5">
          <p role="status" className="font-medium">{messages[status]}</p>
          {status === 'failed' && (
            <button
              type="button"
              className="mt-4 min-h-12 w-full rounded-xl bg-stone-900 px-4 font-medium text-white hover:bg-stone-700 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-stone-900"
              onClick={() => {
                setStatus('checking');
                setAttempt((previous) => previous + 1);
              }}
            >
              Retry connection
            </button>
          )}
        </div>
      </section>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
