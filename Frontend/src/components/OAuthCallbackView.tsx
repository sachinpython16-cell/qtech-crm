import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';

const API_BASE_URL =
  (import.meta.env.VITE_API_URL as string) || '/api/v1';

export const OAuthCallbackView: React.FC = () => {
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [message, setMessage] = useState<string>('Completing mailbox authorization...');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const state = params.get('state');
    const error = params.get('error');
    const errorDescription = params.get('error_description');

    const finishPopup = (payload: {
      success: boolean;
      provider?: string;
      email?: string;
      message?: string;
    }) => {
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(
            {
              type: 'RELATEFLOW_OAUTH_RESULT',
              ...payload,
            },
            window.location.origin
          );
        }
      } catch {
        // Ignore cross-window errors
      }
      setTimeout(() => {
        window.close();
      }, 1200);
    };

    const runExchange = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/mail-settings/oauth/exchange`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code,
            state,
            error,
            error_description: errorDescription,
          }),
        });
        const data = await res.json();
        if (data.success) {
          setStatus('success');
          setMessage(data.message || 'Mailbox authorized successfully!');
          finishPopup({
            success: true,
            provider: data.provider,
            email: data.email,
            message: data.message,
          });
        } else {
          setStatus('error');
          setMessage(data.message || 'OAuth authorization failed.');
          finishPopup({
            success: false,
            provider: data.provider,
            message: data.message,
          });
        }
      } catch (err: any) {
        const errMsg = err?.message || 'Unable to reach backend server for token exchange.';
        setStatus('error');
        setMessage(errMsg);
        finishPopup({ success: false, message: errMsg });
      }
    };

    runExchange();
  }, []);

  return (
    <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-lg max-w-md w-full p-8 text-center space-y-4">
        {status === 'loading' && (
          <Loader2 className="w-10 h-10 text-[#088395] animate-spin mx-auto" />
        )}
        {status === 'success' && (
          <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
        )}
        {status === 'error' && (
          <AlertCircle className="w-10 h-10 text-red-600 mx-auto" />
        )}

        <h2 className="text-base font-bold text-slate-900">
          {status === 'loading'
            ? 'Authorizing Mailbox...'
            : status === 'success'
            ? 'Mail Account Connected'
            : 'Authorization Failed'}
        </h2>
        <p className="text-xs text-slate-600 leading-relaxed">{message}</p>
        <p className="text-[11px] text-slate-400">
          This window will close automatically...
        </p>
      </div>
    </div>
  );
};
